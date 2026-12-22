/**
 * Time spent actually playing, in ms. Deliberately not lazer's
 * PlayTimeProcessor (min(beatmap length ÷ rate, ended_at − started_at)),
 * which counts paused time: kosu counts only while the player is in
 * gameplay and not paused (pause menu, resume countdown and auto-pause
 * excluded), so play time means time spent playing.
 *
 * Read from a monotonic clock on state changes, never summed frame times,
 * so a slow frame or a hidden tab can't inflate it. Breaks count (the
 * player is still in the song); a skipped intro never runs, since real
 * time simply jumps ahead; rate mods count real time, not song time.
 */

/** Where an attempt's timer is. */
export type PlayTimerState = "idle" | "running" | "paused" | "stopped";

export class PlayTimer {
    private stateValue: PlayTimerState = "idle";
    /** Time banked by finished running spans. */
    private bankedMs = 0;
    /** When the current running span began (meaningful only while running). */
    private spanStart = 0;

    /** @param now monotonic milliseconds; tests pass a fake. */
    constructor(private readonly now: () => number = () => performance.now()) {}

    get state(): PlayTimerState {
        return this.stateValue;
    }

    /** Playing time so far, including the running span. */
    get elapsedMs(): number {
        return this.stateValue === "running" ? this.bankedMs + (this.now() - this.spanStart) : this.bankedMs;
    }

    /** Gameplay starts (the player screen enters "playing"). Only the first call counts. */
    start(): void {
        if (this.stateValue !== "idle") return;
        this.spanStart = this.now();
        this.stateValue = "running";
    }

    /** The pause menu opened (Esc, the pause button, or the automatic pause on blur or a hidden tab). */
    pause(): void {
        if (this.stateValue !== "running") return;
        this.bankedMs += this.now() - this.spanStart;
        this.stateValue = "paused";
    }

    /** Play really resumed: after the resume countdown, not when it began. */
    resume(): void {
        if (this.stateValue !== "paused") return;
        this.spanStart = this.now();
        this.stateValue = "running";
    }

    /**
     * The attempt ended: song finished, fail (at the fail itself, not when
     * its animation ends), quit or retry. Returns the attempt's playing
     * time; later calls return the same value.
     */
    stop(): number {
        if (this.stateValue === "running") this.bankedMs += this.now() - this.spanStart;
        this.stateValue = "stopped";
        return this.bankedMs;
    }
}
