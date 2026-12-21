import type { AudioEngine } from "@/audio/AudioEngine";
import { MusicTrack } from "@/audio/MusicTrack";
import type { PreviewPlayer } from "@/audio/PreviewPlayer";
import { mimeForFile } from "@/beatmap/archive";
import { buildControlPointTimeline, DEFAULT_BEAT_LENGTH } from "@/beatmap/controlPoints";
import type { BeatmapLibrary, LibrarySet } from "@/beatmap/Library";
import type { ControlPointTimeline } from "@/beatmap/types";
import { Bindable } from "@/core/Bindable";
import { LatestRequest } from "@/core/LatestRequest";
import { Signal } from "@/core/Signal";
import { lastIndexAtOrBefore } from "@/core/search";
import { elementAt } from "@/core/typeHelpers";
import { coverUrl, type OnlineSet, previewUrl } from "@/online/providers";

/** Fades (ms): stopping a track or preview, pausing for gameplay, and a replaced track fading out. */
const STOP_FADE_MS = 300;
const PAUSE_FADE_MS = 200;
const REPLACE_FADE_MS = 250;
/** Playing from the preview point fades in as fast as the replaced track fades out: an even crossfade. */
const PREVIEW_FADE_IN_MS = REPLACE_FADE_MS;
/** The song streamed while decoding crossfades into the decoded track over this long (ms). */
const HANDOVER_FADE_MS = 100;
/** Without a preview time, the preview point is this far into the song (fraction of its length). */
const FALLBACK_PREVIEW_POSITION = 0.4;
/** Previous restarts the song instead once it has played this long (ms), like osu!. */
const RESTART_THRESHOLD_MS = 4000;
/** Sets remembered for previous / next. */
const MAX_HISTORY = 100;

export type NowPlaying =
    | { kind: "library"; set: LibrarySet; title: string; artist: string }
    | { kind: "online"; sid: number; title: string; artist: string; cover: string };

/** A song playing straight from its file while it decodes (`streamWhileDecoding`). */
interface DecodingStream {
    /** Stop the stream. Returns how far it had played (ms), or null when it never started. */
    finish(): number | null;
}

export interface BeatState {
    /** ms per beat, or 0 when unknown (previews). */
    beatLength: number;
    /** 0..1 progress through the current beat. */
    phase: number;
    /** Index of the current beat. */
    beatIndex: number;
    kiai: boolean;
}

/**
 * Menu music, osu!-style: plays full songs from the library (random
 * order, with history for "previous"), falls back to online preview clips
 * when the library is empty, and lends its decoded track to gameplay so a
 * song is never decoded twice.
 */
export class MusicController {
    readonly current = new Bindable<NowPlaying | null>(null);
    readonly trackChanged = new Signal<[NowPlaying | null]>();
    readonly playingState = new Bindable(false);

    private track: MusicTrack | null = null;
    private trackSetKey: string | null = null;
    private timeline: ControlPointTimeline | null = null;
    private history: string[] = [];
    private historyPos = -1;
    /** The song being loaded; a newer load, a pause or lending the track supersedes it. */
    private readonly trackRequest = new LatestRequest();
    private lent = false;
    /** In song select the selected song loops from its preview point. */
    loopFromPreview = false;
    /**
     * Play a new song straight from its file while it decodes, so a switch is
     * heard within a few frames. The stream plays at rate 1: song select turns
     * this off while rate mods are on, and those switches wait for the decode.
     */
    streamWhileDecoding = true;
    enabled = true;
    /**
     * Whether music carries on after a beatmap-listing preview ends. False
     * when the preview interrupted paused music (it stays paused).
     */
    resumeAfterPreview = true;

    constructor(
        private readonly engine: AudioEngine,
        private readonly preview: PreviewPlayer,
        private readonly library: BeatmapLibrary
    ) {
        preview.ended.add(() => {
            if (this.current.value?.kind !== "online") return;
            // A listing preview started while the music was paused leaves it paused.
            if (this.enabled && !this.loopFromPreview && this.resumeAfterPreview) void this.next();
            else this.playingState.value = false;
        });
        library.changed.add(() => {
            // The playing song's set was deleted: move on, like lazer.
            const now = this.current.value;
            if (now?.kind !== "library" || this.lent || library.get(now.set.key)) return;
            // Song select moves its selection to a neighbour and plays that.
            if (this.loopFromPreview && library.sets.length > 0) return;
            if (this.enabled) {
                void this.next();
            } else {
                this.trackRequest.cancel();
                this.stopTrack(STOP_FADE_MS);
                this.timeline = null;
                this.setNow(null);
                this.playingState.value = false;
            }
        });
    }

    get isPlaying(): boolean {
        if (this.track && !this.lent) return this.track.isPlaying;
        return this.preview.playing;
    }

    /** Current position in ms (library tracks only). */
    get position(): number {
        return this.track && !this.lent ? this.track.currentTime : this.preview.currentTime;
    }

    get duration(): number {
        return this.track && !this.lent ? this.track.duration : this.preview.duration;
    }

    get currentTrack(): MusicTrack | null {
        return this.lent ? null : this.track;
    }

    /**
     * Play a library set. `fromPreview` starts at the map's preview point.
     * With `streamWhileDecoding` on, the song is heard from its file while
     * the full decode runs.
     */
    async playSet(
        set: LibrarySet,
        options: { fromPreview?: boolean; restart?: boolean; fadeInMs?: number } = {}
    ): Promise<void> {
        this.resumeAfterPreview = true;
        const now = this.current.value;
        if (
            !options.restart &&
            now?.kind === "library" &&
            now.set.key === set.key &&
            this.track &&
            this.trackSetKey === set.key &&
            !this.lent
        ) {
            if (!this.track.isPlaying) this.track.play();
            this.playingState.value = true;
            return;
        }
        const signal = this.trackRequest.start();
        this.preview.stop(STOP_FADE_MS);
        this.pushHistory(set.key);
        this.setNow({ kind: "library", set, title: set.title, artist: set.artist });
        let stream: DecodingStream | null = null;
        try {
            const archive = await this.library.openArchive(set.key);
            const file = archive.findAudio(set.audioFile);
            if (!file) throw new Error("no audio file");
            // A copy in a buffer of its own, which Blob and decodeAudioData take.
            const bytes = (await archive.readBytes(file)).slice();
            if (signal.aborted) return;
            const fadeInMs = options.fadeInMs ?? (options.fromPreview ? PREVIEW_FADE_IN_MS : 0);
            // The fallback preview point needs the song's length, known only once it's decoded.
            const streamFromMs = options.fromPreview ? (set.previewTime > 0 ? set.previewTime : null) : 0;
            if (this.streamWhileDecoding && streamFromMs !== null)
                stream = this.startDecodingStream(bytes, file, streamFromMs, fadeInMs, signal);
            const track = await MusicTrack.decode(this.engine, bytes.buffer, file);
            if (signal.aborted) {
                track.dispose();
                return;
            }
            const streamedMs = stream?.finish() ?? null;
            this.replaceTrack(track, set.key);
            this.loadTimeline(set, signal);
            if (streamedMs !== null) {
                track.playFrom(streamedMs, HANDOVER_FADE_MS);
            } else {
                const start = options.fromPreview
                    ? Math.max(0, set.previewTime > 0 ? set.previewTime : track.duration * FALLBACK_PREVIEW_POSITION)
                    : 0;
                track.playFrom(start, fadeInMs);
            }
            this.playingState.value = true;
        } catch (error) {
            stream?.finish();
            console.warn("music: failed to play set", set.key, error);
            if (!signal.aborted) this.playingState.value = false;
        }
    }

    /** Play an online preview clip (beatmap listing, empty-library menu). */
    async playOnline(set: Pick<OnlineSet, "sid" | "title" | "artist">): Promise<void> {
        const signal = this.trackRequest.start();
        this.stopTrack(STOP_FADE_MS);
        this.timeline = null;
        this.setNow({ kind: "online", sid: set.sid, title: set.title, artist: set.artist, cover: coverUrl(set.sid) });
        try {
            await this.preview.play(previewUrl(set.sid), { fadeInMs: 300 });
            this.playingState.value = true;
        } catch {
            // Superseded (a newer request owns the state) or blocked.
            if (!signal.aborted) this.playingState.value = false;
        }
    }

    stopPreview(): void {
        this.preview.stop(STOP_FADE_MS);
        if (this.current.value?.kind === "online") this.playingState.value = false;
    }

    async next(): Promise<void> {
        if (this.historyPos < this.history.length - 1) {
            this.historyPos++;
            const set = this.library.get(elementAt(this.history, this.historyPos));
            if (set) return this.playSet(set, { restart: true });
        }
        return this.playRandom();
    }

    async prev(): Promise<void> {
        // Like osu!: restart if we're a few seconds in, else go back.
        if (this.track && !this.lent && this.track.currentTime > RESTART_THRESHOLD_MS) {
            this.track.playFrom(0);
            return;
        }
        if (this.historyPos > 0) {
            this.historyPos--;
            const set = this.library.get(elementAt(this.history, this.historyPos));
            if (set) {
                this.historyPos--; // playSet pushes it back
                return this.playSet(set, { restart: true });
            }
        }
        if (this.track && !this.lent) this.track.playFrom(0);
    }

    async playRandom(): Promise<void> {
        const sets = this.library.sets;
        if (sets.length > 0) {
            const currentKey = this.current.value?.kind === "library" ? this.current.value.set.key : null;
            let pick = elementAt(sets, Math.floor(Math.random() * sets.length));
            if (sets.length > 1 && pick.key === currentKey)
                pick = elementAt(sets, (sets.indexOf(pick) + 1) % sets.length);
            return this.playSet(pick, { restart: true });
        }
        // Empty library: stay silent (the first-launch download starts music).
    }

    togglePause(): void {
        this.resumeAfterPreview = true;
        if (this.track && !this.lent) {
            if (this.track.isPlaying) this.track.pause();
            else this.track.play();
            this.playingState.value = this.track.isPlaying;
            return;
        }
        if (this.current.value?.kind === "online") {
            if (this.preview.playing) this.stopPreview();
            else void this.playOnline(this.current.value);
        }
    }

    seek(ms: number): void {
        if (this.track && !this.lent) this.track.seek(ms);
    }

    /** Pause, and drop any song still loading so it can't start later (gameplay is taking over). */
    pause(): void {
        this.trackRequest.cancel();
        if (this.track && !this.lent && this.track.isPlaying) this.track.pause();
        this.preview.stop(PAUSE_FADE_MS);
        this.playingState.value = false;
    }

    /**
     * Hand the decoded track for `setKey` to gameplay. Returns null when a
     * different (or no) track is loaded. Call `reclaim` afterwards.
     */
    lend(setKey: string): MusicTrack | null {
        // A song still loading (quick re-selection) must not start over gameplay.
        this.trackRequest.cancel();
        if (!this.track || this.trackSetKey !== setKey) return null;
        this.lent = true;
        this.track.ended.clear();
        this.track.loop = false;
        return this.track;
    }

    /** Take the track back after gameplay (or accept the one it decoded). */
    reclaim(track: MusicTrack | null, setKey: string | null): void {
        this.lent = false;
        if (track && setKey) {
            if (track !== this.track) this.replaceTrack(track, setKey);
            else this.attachEnded(track);
            track.setRate(1, true).catch(() => {});
        }
    }

    /** Beat phase for visual sync (logo pulse, kiai flashes). */
    beat(): BeatState {
        const t = this.track;
        if (!t || this.lent || !this.timeline || !t.isPlaying)
            return { beatLength: 0, phase: 0, beatIndex: 0, kiai: false };
        const time = t.currentTime;
        const cp = this.timeline.at(time);
        const uninheritedStart = findTimingStart(this.timeline, time);
        const since = time - uninheritedStart;
        const beatLength = cp.beatLength > 0 ? cp.beatLength : DEFAULT_BEAT_LENGTH;
        const idx = Math.floor(since / beatLength);
        return { beatLength, phase: (since - idx * beatLength) / beatLength, beatIndex: idx, kiai: cp.kiai };
    }

    /**
     * Plays the song's file from `startMs` through the preview player, so a
     * switch is heard within a few frames instead of after the whole song is
     * decoded. The old track fades out once the stream has started; a newer
     * request (another song, a pause, gameplay borrowing the track) stops it.
     */
    private startDecodingStream(
        bytes: Uint8Array<ArrayBuffer>,
        file: string,
        startMs: number,
        fadeInMs: number,
        signal: AbortSignal
    ): DecodingStream {
        let finished = false;
        const stopStream = (): void => this.preview.stop(STOP_FADE_MS);
        signal.addEventListener("abort", stopStream, { once: true });
        const song = new Blob([bytes], { type: mimeForFile(file) });
        this.preview.play(song, { startMs, fadeInMs }).then(
            () => {
                if (finished) return;
                this.stopTrack(REPLACE_FADE_MS);
                this.playingState.value = true;
            },
            // Superseded, or the browser can't stream it: the decoded track starts instead.
            () => undefined
        );
        return {
            finish: () => {
                finished = true;
                signal.removeEventListener("abort", stopStream);
                const playedMs = this.preview.playing ? this.preview.currentTime : null;
                this.preview.stop(playedMs === null ? 0 : HANDOVER_FADE_MS);
                return playedMs;
            },
        };
    }

    private loadTimeline(set: LibrarySet, signal: AbortSignal): void {
        const diff = set.difficulties[set.difficulties.length - 1];
        if (!diff) return;
        this.library
            .loadBeatmap(set.key, diff.file)
            .then((data) => {
                if (signal.aborted) return;
                this.timeline = buildControlPointTimeline(data.timingPoints, data.general.sampleSet);
            })
            .catch(() => (this.timeline = null));
    }

    private setNow(n: NowPlaying | null): void {
        this.current.value = n;
        this.trackChanged.emit(n);
    }

    private pushHistory(key: string): void {
        if (this.history[this.historyPos] === key) return;
        this.history.splice(this.historyPos + 1);
        this.history.push(key);
        if (this.history.length > MAX_HISTORY) this.history.shift();
        this.historyPos = this.history.length - 1;
    }

    private replaceTrack(track: MusicTrack, key: string): void {
        if (this.track && this.track !== track && !this.lent) {
            const old = this.track;
            old.fadeTo(0, REPLACE_FADE_MS).then(() => old.dispose());
        }
        this.track = track;
        this.trackSetKey = key;
        this.lent = false;
        this.attachEnded(track);
    }

    private attachEnded(track: MusicTrack): void {
        track.ended.clear();
        track.ended.add(() => {
            if (track !== this.track || this.lent) return;
            if (this.loopFromPreview && this.current.value?.kind === "library") {
                const set = this.current.value.set;
                track.playFrom(Math.max(0, set.previewTime), PREVIEW_FADE_IN_MS);
            } else if (this.enabled) {
                void this.next();
            } else {
                this.playingState.value = false;
            }
        });
    }

    private stopTrack(fadeMs: number): void {
        if (!this.track || this.lent) return;
        const old = this.track;
        this.track = null;
        this.trackSetKey = null;
        old.fadeTo(0, fadeMs).then(() => old.dispose());
    }

    dispose(): void {
        this.stopTrack(0);
        this.preview.stop(0);
    }
}

function findTimingStart(timeline: ControlPointTimeline, time: number): number {
    // Start of the governing tempo section: walk back while beat length is
    // unchanged (inherited points keep the parent's beat length).
    const points = timeline.points;
    let index = Math.max(0, lastIndexAtOrBefore(points, time));
    const beatLength = points[index]?.beatLength;
    while (index > 0 && elementAt(points, index - 1).beatLength === beatLength) index--;
    return points[index]?.time ?? 0;
}
