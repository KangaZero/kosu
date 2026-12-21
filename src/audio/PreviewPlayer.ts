/**
 * Online preview clips (beatmap listing, menu music fallback), and a library
 * song streamed from its file while the full decode runs (MusicController).
 *
 * Clips stream through an HTMLAudioElement that is never attached to the
 * document. With CORS (sayobot sends `Access-Control-Allow-Origin: *`) the
 * element is routed through a MediaElementAudioSourceNode into the music
 * bus, so volume settings and the menu visualiser apply. Without CORS the
 * crossOrigin load fails; we then retry unrouted and drive element.volume
 * ourselves (no visualiser data for that clip).
 */

import type { AudioEngine } from "@/audio/AudioEngine";
import { rampParam } from "@/audio/base";
import { keepsPitch, type MusicRate, NORMAL_MUSIC_RATE, pitchFollowsRate } from "@/audio/musicRate";
import { LatestRequest } from "@/core/LatestRequest";
import { clamp01 } from "@/core/math";
import { Signal } from "@/core/Signal";
import { MILLISECONDS_PER_SECOND } from "@/core/units";

/** Preview fades (ms): the default fade in, and the outgoing clip's fade when another starts. */
const DEFAULT_FADE_IN_MS = 200;
const SWITCH_FADE_OUT_MS = 250;
/** Step (ms) of the unrouted fallback's element-volume fade. */
const FALLBACK_FADE_STEP_MS = 16;
/** A fading-out clip is disposed this long after its fade should have ended (ms), whatever happened. */
const DISPOSE_GRACE_MS = 30;

interface Clip {
    el: HTMLAudioElement;
    url: string;
    /** `url` is an object URL made for this clip, revoked when it is disposed. */
    ownsUrl: boolean;
    source: MediaElementAudioSourceNode | null;
    gain: GainNode | null;
    /** Unrouted fallback: element volume animation. */
    fadeTimer: ReturnType<typeof setInterval> | null;
    level: number;
    disposed: boolean;
}

export interface PreviewPlayOptions {
    fadeInMs?: number;
    /** Clip volume (0..1) on top of the music/master buses. */
    volume?: number;
    /** Start this far into the clip (ms). */
    startMs?: number;
    /** Speed and pitch, one `canPlayAt` accepts (a library song streamed under rate mods); normal when left out. */
    musicRate?: MusicRate;
}

type AudioCtor = new () => HTMLAudioElement;

export class PreviewPlayer {
    readonly ended = new Signal<[]>();
    /** Factory for media elements; overridable for tests. */
    createElement: () => HTMLAudioElement = () => new (globalThis as unknown as { Audio: AudioCtor }).Audio();

    private readonly engine: AudioEngine;
    private current: Clip | null = null;
    /** The clip being started; a newer play, stop or dispose aborts it. */
    private readonly playRequest = new LatestRequest();

    constructor(engine: AudioEngine) {
        this.engine = engine;
    }

    get playing(): boolean {
        const c = this.current;
        return !!c && !c.el.paused && !c.el.ended;
    }

    /** Current clip time in ms (0 when idle). */
    get currentTime(): number {
        return this.current ? (this.current.el.currentTime || 0) * MILLISECONDS_PER_SECOND : 0;
    }

    /** Clip duration in ms; NaN until the metadata is known. */
    get duration(): number {
        const d = this.current?.el.duration;
        return d !== undefined && Number.isFinite(d) ? d * MILLISECONDS_PER_SECOND : NaN;
    }

    get url(): string | null {
        return this.current?.url ?? null;
    }

    /**
     * Play `source` (a URL, or a file's bytes), fading out whatever was
     * playing. Resolves once playback has started; rejects when the clip
     * cannot play (network, autoplay policy) or was superseded by a newer call.
     */
    async play(source: string | Blob, options: PreviewPlayOptions): Promise<void> {
        const signal = this.playRequest.start();
        const fadeInMs = options.fadeInMs ?? DEFAULT_FADE_IN_MS;
        const volume = clamp01(options.volume ?? 1);
        const startMs = options.startMs ?? 0;
        const musicRate = options.musicRate ?? NORMAL_MUSIC_RATE;
        if (this.current) {
            const old = this.current;
            this.current = null;
            this.fadeOutAndDispose(old, SWITCH_FADE_OUT_MS);
        }
        let clip: Clip;
        try {
            clip = await this.startClip(source, true, signal, startMs, musicRate);
        } catch (routedError) {
            if (signal.aborted) throw new Error("preview superseded");
            // Likely a CORS failure on the routed attempt: retry unrouted.
            clip = await this.startClip(source, false, signal, startMs, musicRate).catch((retryError) => {
                throw retryError instanceof Error ? retryError : new Error(String(routedError));
            });
        }
        if (signal.aborted) {
            this.disposeClip(clip);
            throw new Error("preview superseded");
        }
        this.current = clip;
        this.fadeClip(clip, volume, fadeInMs);
    }

    /**
     * Whether a clip can play at `musicRate`: the element resamples (the pitch follows the speed) or
     * time-stretches (the pitch is kept). Any other pitch needs the decoded track.
     */
    canPlayAt(musicRate: MusicRate): boolean {
        return pitchFollowsRate(musicRate) || keepsPitch(musicRate);
    }

    /** Play the current clip at `musicRate`, one `canPlayAt` accepts (a no-op when idle). */
    setRate(musicRate: MusicRate): void {
        if (this.current) applyMusicRate(this.current.el, musicRate);
    }

    /** Move the playing clip to `positionMs` (a no-op when idle). */
    seek(positionMs: number): void {
        if (this.current) this.current.el.currentTime = positionMs / MILLISECONDS_PER_SECOND;
    }

    stop(fadeOutMs: number): void {
        this.playRequest.cancel();
        const c = this.current;
        this.current = null;
        if (c) this.fadeOutAndDispose(c, fadeOutMs);
    }

    dispose(): void {
        this.playRequest.cancel();
        if (this.current) this.disposeClip(this.current);
        this.current = null;
        this.ended.clear();
    }

    private startClip(
        source: string | Blob,
        routed: boolean,
        signal: AbortSignal,
        startMs: number,
        musicRate: MusicRate
    ): Promise<Clip> {
        const el = this.createElement();
        const ownsUrl = typeof source !== "string";
        const url = typeof source === "string" ? source : URL.createObjectURL(source);
        const clip: Clip = { el, url, ownsUrl, source: null, gain: null, fadeTimer: null, level: 0, disposed: false };
        el.preload = "auto";
        if (routed) {
            el.crossOrigin = "anonymous";
            try {
                const ctx = this.engine.context as AudioContext;
                clip.source = ctx.createMediaElementSource(el);
                clip.gain = ctx.createGain();
                clip.gain.gain.value = 0;
                clip.source.connect(clip.gain);
                clip.gain.connect(this.engine.musicBus);
            } catch {
                clip.source = null;
                clip.gain = null;
            }
        }
        if (!clip.gain) el.volume = 0;
        el.addEventListener("ended", () => {
            if (this.current === clip) {
                this.current = null;
                this.disposeClip(clip);
                this.ended.emit();
            }
        });

        return new Promise<Clip>((resolve, reject) => {
            const onError = (): void => {
                cleanupListeners();
                this.disposeClip(clip);
                reject(new Error(`preview failed to load: ${url}`));
            };
            // Superseded while loading: stop the download now, not when it finishes.
            const onAbort = (): void => {
                cleanupListeners();
                this.disposeClip(clip);
                reject(new Error("preview superseded"));
            };
            const cleanupListeners = (): void => {
                el.removeEventListener("error", onError);
                signal.removeEventListener("abort", onAbort);
            };
            el.addEventListener("error", onError);
            signal.addEventListener("abort", onAbort, { once: true });
            el.src = url;
            applyMusicRate(el, musicRate);
            // Before metadata this sets the default playback start position, which play() seeks to.
            if (startMs > 0) el.currentTime = startMs / MILLISECONDS_PER_SECOND;
            let p: Promise<void> | undefined;
            try {
                p = el.play();
            } catch (e) {
                cleanupListeners();
                this.disposeClip(clip);
                reject(e instanceof Error ? e : new Error("preview play failed"));
                return;
            }
            Promise.resolve(p).then(
                () => {
                    cleanupListeners();
                    if (signal.aborted) {
                        this.disposeClip(clip);
                        reject(new Error("preview superseded"));
                        return;
                    }
                    resolve(clip);
                },
                (err) => {
                    cleanupListeners();
                    this.disposeClip(clip);
                    reject(err instanceof Error ? err : new Error("preview play failed"));
                }
            );
        });
    }

    /** Effective element volume for unrouted clips (buses don't apply to them). */
    private busLevel(): number {
        const v = this.engine.getVolumes();
        return v.master * v.music;
    }

    private fadeClip(clip: Clip, target: number, ms: number): void {
        if (clip.disposed) return;
        if (clip.gain) {
            rampParam(
                clip.gain.gain,
                target,
                this.engine.context.currentTime,
                Math.max(0, ms) / MILLISECONDS_PER_SECOND
            );
            clip.level = target;
            return;
        }
        if (clip.fadeTimer) clearInterval(clip.fadeTimer);
        const from = clip.level;
        const start = Date.now();
        const apply = (level: number): void => {
            clip.level = level;
            try {
                clip.el.volume = clamp01(level * this.busLevel());
            } catch {
                /* ignore */
            }
        };
        if (ms <= 0) {
            apply(target);
            return;
        }
        clip.fadeTimer = setInterval(() => {
            const t = Math.min(1, (Date.now() - start) / ms);
            apply(from + (target - from) * t);
            if (t >= 1 && clip.fadeTimer) {
                clearInterval(clip.fadeTimer);
                clip.fadeTimer = null;
            }
        }, FALLBACK_FADE_STEP_MS);
    }

    private fadeOutAndDispose(clip: Clip, ms: number): void {
        this.fadeClip(clip, 0, ms);
        // Hard deadline: never leave a preview playing.
        setTimeout(() => this.disposeClip(clip), Math.max(0, ms) + DISPOSE_GRACE_MS);
    }

    private disposeClip(clip: Clip): void {
        if (clip.disposed) return;
        clip.disposed = true;
        if (clip.fadeTimer) clearInterval(clip.fadeTimer);
        clip.fadeTimer = null;
        const el = clip.el;
        try {
            el.pause();
        } catch {
            /* ignore */
        }
        try {
            el.removeAttribute("src");
            el.load();
        } catch {
            /* ignore */
        }
        try {
            clip.source?.disconnect();
        } catch {
            /* ignore */
        }
        try {
            clip.gain?.disconnect();
        } catch {
            /* ignore */
        }
        if (clip.ownsUrl) URL.revokeObjectURL(clip.url);
    }
}

/**
 * Play `element` at `musicRate`. Both rates are set: loading a source resets `playbackRate` to
 * `defaultPlaybackRate` (the HTML media element load algorithm).
 */
function applyMusicRate(element: HTMLAudioElement, musicRate: MusicRate): void {
    element.defaultPlaybackRate = musicRate.rate;
    element.playbackRate = musicRate.rate;
    // A plain resample makes the pitch follow the speed; otherwise the browser time-stretches to keep it.
    element.preservesPitch = !pitchFollowsRate(musicRate);
}
