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
 *
 * Rate mods: the element resamples, so the pitch follows the speed (NC/DC).
 * Any other pitch goes through the live time-stretch worklet, which
 * transposes the resampled clip back (DT/HT keep the pitch; a custom-speed
 * NC keeps NC's), the same Signalsmith Stretch the decoded track plays
 * through. Its output lags the element by the worklet's latency, which
 * `currentTime` takes off. Until the worklet is ready, or where there is
 * none, the browser's own time-stretch keeps the pitch instead (DT/HT only).
 */

import type { AudioEngine } from "@/audio/AudioEngine";
import { rampParam } from "@/audio/base";
import { keepsPitch, type MusicRate, NORMAL_MUSIC_RATE, pitchFollowsRate, semitonesBetween } from "@/audio/musicRate";
import {
    loadStretchModule,
    releaseStretchNode,
    STRETCH_TIMEOUT_MS,
    type StretchFactory,
    type StretchNode,
    withTimeout,
} from "@/audio/stretch";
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
/** The live time-stretch worklet's output channels (songs are stereo; a mono clip feeds both). */
const STRETCH_OUTPUT_CHANNELS = 2;

/** The live time-stretch worklet, while the music's rate needs one. */
interface LiveStretch {
    readonly node: StretchNode;
    /** How far its output lags its input (s of real time). */
    readonly latencySeconds: number;
}

interface Clip {
    el: HTMLAudioElement;
    url: string;
    /** `url` is an object URL made for this clip, revoked when it is disposed. */
    ownsUrl: boolean;
    source: MediaElementAudioSourceNode | null;
    gain: GainNode | null;
    musicRate: MusicRate;
    /** Its gain feeds the live time-stretch worklet (else the music bus). */
    throughStretch: boolean;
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
    /** The time-stretch worklet module; overridable for tests (MusicTrack.loadStretch loads the same one). */
    static loadStretch: () => Promise<StretchFactory> = loadStretchModule;

    readonly ended = new Signal<[]>();
    /** Factory for media elements; overridable for tests. */
    createElement: () => HTMLAudioElement = () => new (globalThis as unknown as { Audio: AudioCtor }).Audio();

    private readonly engine: AudioEngine;
    private current: Clip | null = null;
    /** The clip being started; a newer play, stop or dispose aborts it. */
    private readonly playRequest = new LatestRequest();
    private liveStretch: LiveStretch | null = null;
    /** Creating the live stretch; releasing it (or disposing) aborts that. */
    private readonly liveStretchRequest = new LatestRequest();
    private liveStretchPending = false;

    constructor(engine: AudioEngine) {
        this.engine = engine;
    }

    get playing(): boolean {
        const c = this.current;
        return !!c && !c.el.paused && !c.el.ended;
    }

    /** The position heard in the current clip (ms; 0 when idle). */
    get currentTime(): number {
        const clip = this.current;
        if (!clip) return 0;
        const elementMs = (clip.el.currentTime || 0) * MILLISECONDS_PER_SECOND;
        // The element is that far ahead of what comes out, at its own speed.
        return Math.max(0, elementMs - this.outputLagMs * clip.el.playbackRate);
    }

    /** How far the current clip's sound lags its element (real-time ms): the live stretch's latency, else 0. */
    get outputLagMs(): number {
        const stretch = this.liveStretch;
        return this.current?.throughStretch && stretch ? stretch.latencySeconds * MILLISECONDS_PER_SECOND : 0;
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
     * Whether a clip can play at `musicRate`: resampled (the pitch follows the speed), through the live
     * stretch once it is ready (any pitch), or time-stretched by the browser (the pitch kept).
     */
    canPlayAt(musicRate: MusicRate): boolean {
        return pitchFollowsRate(musicRate) || this.liveStretch !== null || keepsPitch(musicRate);
    }

    /**
     * Get ready to stream at `musicRate`: a pitch the speed doesn't give needs the live stretch, created
     * in the background; any other rate frees it (it processes even when silent).
     */
    prepareRate(musicRate: MusicRate): void {
        if (!pitchFollowsRate(musicRate)) {
            if (!this.liveStretch && !this.liveStretchPending) void this.createLiveStretch();
            return;
        }
        this.releaseLiveStretch();
    }

    /** Play the current clip at `musicRate`, one `canPlayAt` accepts (a no-op when idle). */
    setRate(musicRate: MusicRate): void {
        const clip = this.current;
        if (!clip) return;
        clip.musicRate = musicRate;
        this.applyRate(clip);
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
        this.releaseLiveStretch();
        this.ended.clear();
    }

    private async createLiveStretch(): Promise<void> {
        // No AudioWorklet (an insecure context, tests): the browser's time-stretch stays.
        if (typeof AudioWorkletNode === "undefined") return;
        const signal = this.liveStretchRequest.start();
        this.liveStretchPending = true;
        let node: StretchNode | null = null;
        try {
            const factory = await withTimeout(
                PreviewPlayer.loadStretch(),
                STRETCH_TIMEOUT_MS,
                "Live time-stretch module load"
            );
            node = await withTimeout(
                factory(this.engine.context, {
                    numberOfInputs: 1,
                    numberOfOutputs: 1,
                    outputChannelCount: [STRETCH_OUTPUT_CHANNELS],
                }),
                STRETCH_TIMEOUT_MS,
                "Live time-stretch initialisation",
                releaseStretchNode
            );
            const latencySeconds = await withTimeout(node.latency(), STRETCH_TIMEOUT_MS, "Live time-stretch latency");
            if (signal.aborted) {
                releaseStretchNode(node);
                return;
            }
            node.connect(this.engine.musicBus);
            this.liveStretch = { node, latencySeconds };
        } catch (error) {
            releaseStretchNode(node);
            console.warn("preview: live time-stretch unavailable; the browser's own keeps the pitch", error);
        } finally {
            if (!signal.aborted) this.liveStretchPending = false;
        }
    }

    private releaseLiveStretch(): void {
        this.liveStretchRequest.cancel();
        this.liveStretchPending = false;
        const stretch = this.liveStretch;
        if (!stretch) return;
        this.liveStretch = null;
        // The current clip moves to the bus first, so it keeps playing.
        if (this.current?.throughStretch) this.applyRate(this.current);
        releaseStretchNode(stretch.node);
    }

    /**
     * Play `clip` at its rate: the element's speed and pitch mode, and where its gain goes. Both element
     * rates are set: loading a source resets `playbackRate` to `defaultPlaybackRate` (the HTML media
     * element load algorithm).
     */
    private applyRate(clip: Clip): void {
        const { musicRate, el: element } = clip;
        const stretch = this.liveStretch;
        const throughStretch = clip.gain !== null && stretch !== null && !pitchFollowsRate(musicRate);
        element.defaultPlaybackRate = musicRate.rate;
        element.playbackRate = musicRate.rate;
        // Resampled, unless the browser has to time-stretch it to keep the pitch (no live stretch yet).
        element.preservesPitch = !throughStretch && !pitchFollowsRate(musicRate);
        if (!clip.gain) return;
        clip.gain.disconnect();
        if (throughStretch && stretch) {
            // The element resamples to musicRate.rate; the stretch takes that pitch to the one wanted.
            void stretch.node.schedule({ active: true, semitones: semitonesBetween(musicRate.rate, musicRate.pitch) });
            clip.gain.connect(stretch.node);
        } else {
            clip.gain.connect(this.engine.musicBus);
        }
        clip.throughStretch = throughStretch;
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
        const clip: Clip = {
            el,
            url,
            ownsUrl,
            source: null,
            gain: null,
            musicRate,
            throughStretch: false,
            fadeTimer: null,
            level: 0,
            disposed: false,
        };
        el.preload = "auto";
        if (routed) {
            el.crossOrigin = "anonymous";
            try {
                const ctx = this.engine.context as AudioContext;
                clip.source = ctx.createMediaElementSource(el);
                clip.gain = ctx.createGain();
                clip.gain.gain.value = 0;
                clip.source.connect(clip.gain);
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
            this.applyRate(clip);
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
