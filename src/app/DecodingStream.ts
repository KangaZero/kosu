import type { MusicRate } from "@/audio/musicRate";
import type { PreviewPlayer } from "@/audio/PreviewPlayer";
import { Signal } from "@/core/Signal";

/** Where a stream was when it ended, for the decoded track to carry on from. */
export interface StreamHandover {
    positionMs: number;
    /** The listener wants it playing (not paused). */
    playing: boolean;
    /** It was being heard, so the decoded track should crossfade in rather than fade from silence. */
    audible: boolean;
    /** Its sound lags by this much (real-time ms, the live time-stretch's latency): its fade-out is heard that late. */
    outputLagMs: number;
}

/**
 * A library song played straight from its file through the preview player
 * while MusicController decodes it. Until the decode lands it stands in for
 * the track: it pauses, resumes, seeks and changes rate, and reports where it
 * is. Resuming restarts the element at the paused position (one element
 * start, a few tens of ms).
 */
export class DecodingStream {
    /**
     * Emitted each time the stream starts being heard (the first start, and after a resume): once it
     * plays, and its output lag later.
     */
    readonly audible = new Signal<[]>();

    private wantsPlaying = true;
    /** The position while the element isn't playing it: the start, a paused spot or a seek target. */
    private restingPositionMs: number;
    private knownDurationMs = Number.NaN;
    /** Set when it ends: where it was, returned again by any later `end`. */
    private handover: StreamHandover | null = null;

    /** The file; dropped when the stream ends, so an ended stream holds no copy of the song. */
    private song: Blob | null;

    constructor(
        private readonly preview: PreviewPlayer,
        song: Blob,
        private musicRate: MusicRate,
        startMs: number,
        fadeInMs: number
    ) {
        this.song = song;
        this.restingPositionMs = startMs;
        this.start(startMs, fadeInMs);
    }

    /** Not ended: the controller routes playback controls here. */
    get active(): boolean {
        return this.handover === null;
    }

    get playing(): boolean {
        return this.wantsPlaying;
    }

    get positionMs(): number {
        return this.wantsPlaying && this.preview.playing ? this.preview.currentTime : this.restingPositionMs;
    }

    /** The song's length (ms) once the element has read it; NaN before. */
    get durationMs(): number {
        const live = this.preview.duration;
        return Number.isFinite(live) ? live : this.knownDurationMs;
    }

    pause(fadeOutMs: number): void {
        if (!this.active || !this.wantsPlaying) return;
        this.restingPositionMs = this.positionMs;
        this.knownDurationMs = this.durationMs;
        this.wantsPlaying = false;
        this.preview.stop(fadeOutMs);
    }

    resume(): void {
        if (!this.active || this.wantsPlaying) return;
        this.wantsPlaying = true;
        this.start(this.restingPositionMs, 0);
    }

    seek(positionMs: number): void {
        if (!this.active) return;
        this.restingPositionMs = positionMs;
        if (!this.wantsPlaying) return;
        // Still starting: start over from the new spot instead.
        if (this.preview.playing) this.preview.seek(positionMs);
        else this.start(positionMs, 0);
    }

    /** Play at `musicRate` (one the preview player can play) from now on. */
    setRate(musicRate: MusicRate): void {
        this.musicRate = musicRate;
        if (this.active && this.wantsPlaying) this.preview.setRate(musicRate);
    }

    /**
     * Stop for good and say where it was. Ending again returns the same
     * handover and leaves the preview player alone (it may be playing
     * something else by then).
     */
    end(fadeOutMs: number): StreamHandover {
        if (this.handover) return this.handover;
        const audible = this.wantsPlaying && this.preview.playing;
        const handover: StreamHandover = {
            positionMs: this.positionMs,
            playing: this.wantsPlaying,
            audible,
            outputLagMs: audible ? this.preview.outputLagMs : 0,
        };
        this.handover = handover;
        this.song = null;
        if (handover.playing) this.preview.stop(audible ? fadeOutMs : 0);
        return handover;
    }

    private start(fromMs: number, fadeInMs: number): void {
        if (this.song === null) return;
        this.preview.play(this.song, { startMs: fromMs, fadeInMs, musicRate: this.musicRate }).then(
            () => {
                if (!this.active || !this.wantsPlaying) return;
                // The rate may have changed while the element was starting.
                this.preview.setRate(this.musicRate);
                const lagMs = this.preview.outputLagMs;
                if (lagMs <= 0) {
                    this.audible.emit();
                    return;
                }
                setTimeout(() => {
                    if (this.active && this.wantsPlaying) this.audible.emit();
                }, lagMs);
            },
            // Superseded (paused, sought, ended), or the browser can't play it: the decoded track takes over.
            () => undefined
        );
    }
}
