import { DecodingStream } from "@/app/DecodingStream";
import type { AudioEngine } from "@/audio/AudioEngine";
import { MusicTrack } from "@/audio/MusicTrack";
import { keepsPitch, type MusicRate, NORMAL_MUSIC_RATE, sameMusicRate } from "@/audio/musicRate";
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
/** Without a preview time (or with one past the end), the preview point is this far into the song (fraction of its length). */
const FALLBACK_PREVIEW_POSITION = 0.4;
/** An online preview clip fades in over this long (ms). */
const ONLINE_PREVIEW_FADE_IN_MS = 300;
/** Previous restarts the song instead once it has played this long (ms), like osu!. */
const RESTART_THRESHOLD_MS = 4000;
/** Sets remembered for previous / next. */
const MAX_HISTORY = 100;

export type NowPlaying =
    | { kind: "library"; set: LibrarySet; title: string; artist: string }
    | { kind: "online"; sid: number; title: string; artist: string; cover: string };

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
    /** The song playing from its file while its track decodes; it stands in for the track meanwhile. */
    private stream: DecodingStream | null = null;
    private trackSetKey: string | null = null;
    private timeline: ControlPointTimeline | null = null;
    private history: string[] = [];
    private historyPos = -1;
    /** The song being loaded; a newer load, a pause or lending the track supersedes it. */
    private readonly trackRequest = new LatestRequest();
    private lent = false;
    /** Speed and pitch for every song (song select previews rate mods). */
    private musicRate: MusicRate = NORMAL_MUSIC_RATE;
    /** In song select the selected song loops from its preview point. */
    loopFromPreview = false;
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
        const stream = this.liveStream;
        if (stream) return stream.playing;
        if (this.track && !this.lent) return this.track.isPlaying;
        return this.preview.playing;
    }

    /** Current position in ms. */
    get position(): number {
        const stream = this.liveStream;
        if (stream) return stream.positionMs;
        return this.track && !this.lent ? this.track.currentTime : this.preview.currentTime;
    }

    get duration(): number {
        const stream = this.liveStream;
        if (stream) return stream.durationMs;
        return this.track && !this.lent ? this.track.duration : this.preview.duration;
    }

    get currentTrack(): MusicTrack | null {
        return this.lent ? null : this.track;
    }

    /** The current song can pause and seek: its decoded track, or its file streaming while that decodes. */
    get seekable(): boolean {
        return this.liveStream !== null || this.currentTrack !== null;
    }

    /**
     * Play a library set. `fromPreview` starts at the map's preview point.
     * The song is heard straight from its file while the full decode runs,
     * unless the stream can't play the rate (a custom-speed Nightcore's pitch)
     * or the preview point needs the song's length.
     */
    async playSet(
        set: LibrarySet,
        options: { fromPreview?: boolean; restart?: boolean; fadeInMs?: number } = {}
    ): Promise<void> {
        this.resumeAfterPreview = true;
        const now = this.current.value;
        const continuesCurrentSet = !options.restart && now?.kind === "library" && now.set.key === set.key;
        const standingIn = this.liveStream;
        if (continuesCurrentSet && standingIn) {
            // Still streaming this song while it decodes: carry on rather than read it again.
            standingIn.resume();
            this.playingState.value = true;
            return;
        }
        if (continuesCurrentSet && this.track && this.trackSetKey === set.key && !this.lent) {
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
            const streamFromMs = options.fromPreview ? ownPreviewPointMs(set.previewTime) : 0;
            if (streamFromMs !== null && this.preview.canPlayAt(this.musicRate)) {
                stream = this.startDecodingStream(bytes, file, streamFromMs, fadeInMs, signal);
                // Beat sync follows the stream, so it needs this song's timing points now.
                this.timeline = null;
                this.loadTimeline(set, signal);
            }
            const track = await MusicTrack.decode(this.engine, bytes.buffer, file);
            if (signal.aborted) {
                track.dispose();
                return;
            }
            // Before it starts, so it never plays a moment at the wrong rate (DT/HT prepare the
            // time-stretch worklet here, while the stream carries on).
            const appliedRate = this.musicRate;
            await this.applyRate(track, appliedRate);
            if (signal.aborted) {
                track.dispose();
                return;
            }
            const handover = stream?.end(HANDOVER_FADE_MS) ?? null;
            this.dropStream(stream);
            this.replaceTrack(track, set.key);
            if (!stream) this.loadTimeline(set, signal);
            // Where the stream got to. Past the end (it started from a PreviewTime beyond it), it carries nothing over.
            const streamedMs = handover !== null && handover.positionMs < track.duration ? handover.positionMs : null;
            const start = streamedMs ?? (options.fromPreview ? previewPointMs(set.previewTime, track.duration) : 0);
            if (handover && !handover.playing) {
                // Paused while it streamed: the track waits there, paused.
                track.seek(start);
                this.playingState.value = false;
                return;
            }
            if (handover?.audible) track.playFrom(start, HANDOVER_FADE_MS, handover.outputLagMs);
            else track.playFrom(start, fadeInMs);
            this.playingState.value = true;
            // The rate changed while it was being applied.
            if (!sameMusicRate(appliedRate, this.musicRate)) this.applyRateLater(track);
        } catch (error) {
            stream?.end(STOP_FADE_MS);
            this.dropStream(stream);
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
            await this.preview.play(previewUrl(set.sid), { fadeInMs: ONLINE_PREVIEW_FADE_IN_MS });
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
        const stream = this.liveStream;
        const playedMs = stream ? stream.positionMs : this.track && !this.lent ? this.track.currentTime : 0;
        if (playedMs > RESTART_THRESHOLD_MS) {
            this.restartCurrent();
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
        this.restartCurrent();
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
        const stream = this.liveStream;
        if (stream) {
            if (stream.playing) {
                stream.pause(PAUSE_FADE_MS);
                // Paused before the stream was heard: the old song is still fading out.
                this.stopTrack(PAUSE_FADE_MS);
            } else {
                stream.resume();
            }
            this.playingState.value = stream.playing;
            return;
        }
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

    seek(positionMs: number): void {
        const stream = this.liveStream;
        if (stream) stream.seek(positionMs);
        else if (this.track && !this.lent) this.track.seek(positionMs);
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
        // Gameplay doesn't stream: free the live time-stretch until the track comes back.
        this.preview.prepareRate(NORMAL_MUSIC_RATE);
        this.lent = true;
        this.track.ended.clear();
        this.track.loop = false;
        return this.track;
    }

    /** Take the track back after gameplay (or accept the one it decoded), at the music's rate. */
    reclaim(track: MusicTrack | null, setKey: string | null): void {
        this.lent = false;
        if (track && setKey) {
            if (track !== this.track) this.replaceTrack(track, setKey);
            else this.attachEnded(track);
            this.applyRateLater(track);
            this.preview.prepareRate(this.musicRate);
        }
    }

    /**
     * Play music at `musicRate` (song select previews rate mods, like lazer): the current song, the song
     * streaming while it decodes, and every later one. Song select sets it back to normal when it's left.
     */
    setRate(musicRate: MusicRate): void {
        if (sameMusicRate(musicRate, this.musicRate)) return;
        this.musicRate = musicRate;
        this.preview.prepareRate(musicRate);
        // A rate the stream can't play waits for the decode, which gets it.
        const stream = this.liveStream;
        if (stream && this.preview.canPlayAt(musicRate)) stream.setRate(musicRate);
        const track = this.currentTrack;
        if (track) this.applyRateLater(track);
    }

    /** Beat phase for visual sync (logo pulse, kiai flashes). */
    beat(): BeatState {
        const time = this.beatTime();
        if (time === null || !this.timeline) return { beatLength: 0, phase: 0, beatIndex: 0, kiai: false };
        const controlPoint = this.timeline.at(time);
        const uninheritedStart = findTimingStart(this.timeline, time);
        const since = time - uninheritedStart;
        const beatLength = controlPoint.beatLength > 0 ? controlPoint.beatLength : DEFAULT_BEAT_LENGTH;
        const beatIndex = Math.floor(since / beatLength);
        return {
            beatLength,
            phase: (since - beatIndex * beatLength) / beatLength,
            beatIndex,
            kiai: controlPoint.kiai,
        };
    }

    /**
     * Plays the song's file from `startMs` through the preview player, so a
     * switch is heard within a few frames instead of after the whole song is
     * decoded. The old track fades out once the stream is heard; a newer
     * request (another song, a pause, gameplay borrowing the track) ends it.
     */
    private startDecodingStream(
        bytes: Uint8Array<ArrayBuffer>,
        file: string,
        startMs: number,
        fadeInMs: number,
        signal: AbortSignal
    ): DecodingStream {
        const song = new Blob([bytes], { type: mimeForFile(file) });
        const stream = new DecodingStream(this.preview, song, this.musicRate, startMs, fadeInMs);
        stream.audible.add(() => {
            this.stopTrack(REPLACE_FADE_MS);
            this.playingState.value = true;
        });
        signal.addEventListener("abort", () => stream.end(STOP_FADE_MS), { once: true });
        this.stream = stream;
        return stream;
    }

    private applyRate(track: MusicTrack, musicRate: MusicRate): Promise<void> {
        return track.setRate(musicRate.rate, keepsPitch(musicRate), musicRate.pitch);
    }

    /** Apply the current rate without waiting (the track pauses and resumes itself around it). */
    private applyRateLater(track: MusicTrack): void {
        this.applyRate(track, this.musicRate).catch((error: unknown) => {
            console.warn("music: rate change failed", error);
        });
    }

    /** Song time to sync beats to: the stream's while it stands in, else the playing track's; null when silent. */
    private beatTime(): number | null {
        const stream = this.liveStream;
        if (stream) return stream.playing ? stream.positionMs : null;
        const track = this.track;
        return track && !this.lent && track.isPlaying ? track.currentTime : null;
    }

    /** The stream, while it stands in for a track still decoding. */
    private get liveStream(): DecodingStream | null {
        return this.stream?.active ? this.stream : null;
    }

    /** Forget `stream` (if it's still the current one), so its controls route to the track again. */
    private dropStream(stream: DecodingStream | null): void {
        if (stream !== null && this.stream === stream) this.stream = null;
    }

    /** Back to the start of the song: the stream's while it stands in, else the track's. */
    private restartCurrent(): void {
        const stream = this.liveStream;
        if (stream) stream.seek(0);
        else if (this.track && !this.lent) this.track.playFrom(0);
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

    private setNow(nowPlaying: NowPlaying | null): void {
        this.current.value = nowPlaying;
        this.trackChanged.emit(nowPlaying);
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
                track.playFrom(previewPointMs(set.previewTime, track.duration), PREVIEW_FADE_IN_MS);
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

/**
 * Where a song's preview starts (ms): the map's PreviewTime, or 40 % in when it has none or it lies past
 * the end (lazer's WorkingBeatmap.PrepareTrackForPreview).
 */
export function previewPointMs(previewTimeMs: number, durationMs: number): number {
    const own = ownPreviewPointMs(previewTimeMs);
    return own !== null && own <= durationMs ? own : durationMs * FALLBACK_PREVIEW_POSITION;
}

/** The map's own preview point (ms), or null when it has none (PreviewTime is -1 when unset). */
function ownPreviewPointMs(previewTimeMs: number): number | null {
    return previewTimeMs >= 0 ? previewTimeMs : null;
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
