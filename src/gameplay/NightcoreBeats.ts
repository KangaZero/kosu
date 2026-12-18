import type { TimingPoint } from "@/beatmap/types";
import { lastIndexAtOrBefore } from "@/core/search";
import { elementAt } from "@/core/typeHelpers";

/**
 * The Nightcore mod's beat (lazer's ModNightcore.NightcoreBeatContainer,
 * itself osu!stable's NightcoreBeat): a kick, clap and hi-hat pattern on
 * the beatmap's timing, with a cymbal ("finish") every four bars.
 *
 * Beats are half-beats of the red line in effect (BeatSyncedContainer with
 * Divisor 2, doubled while shorter than 50 ms), counted from that line
 * (one fewer when it omits its first bar line); nothing plays before a
 * line's first beat. In 4/4, kicks fall on beats 1 and 3, claps on 2 and
 * 4, hats on the offbeats; in 3/4, a kick on 1, a clap on the second
 * half of 2, hats elsewhere. Hats only play when the slider tick rate is
 * a multiple of 2 (other tick rates imply no regular offbeat). The finish
 * plays at the start of every 4-bar segment, except a line's very first
 * beat when it omits its first bar line. Other meters only get the finish.
 */
export type NightcoreSample = "nightcore-kick" | "nightcore-clap" | "nightcore-hat" | "nightcore-finish";

/** BeatSyncedContainer.MinimumBeatLength. */
const MIN_BEAT_LENGTH = 50;
/** lazer's bars_per_segment. */
const BARS_PER_SEGMENT = 4;
/** Half-beats (Divisor). */
const DIVISOR = 2;
/** The meters (beats per bar) with a kick / clap / hat pattern: 3/4 and 4/4. */
const TRIPLE_METER = 3;
const QUADRUPLE_METER = 4;
/** Half-beats before the pattern repeats: a whole 3/4 bar, two beats of 4/4. */
const TRIPLE_PATTERN_LENGTH = 6;
const QUADRUPLE_PATTERN_LENGTH = 4;
/** The clap's half-beat within the pattern: the second half of beat 2 in 3/4, beat 2 in 4/4. */
const TRIPLE_CLAP_STEP = 3;
const QUADRUPLE_CLAP_STEP = 2;
/** How close a tick rate must be to a multiple of 2 to play hats. */
const TICK_RATE_TOLERANCE = 1e-6;

export interface NightcoreBeat {
    /** Index of the red line in effect (among the uninherited points). */
    line: number;
    /** Half-beat index from that line (negative before it). */
    index: number;
    /** ms since that half-beat. */
    since: number;
}

/** The red lines (uninherited, positive beat length) in time order. */
export function redLines(points: readonly TimingPoint[]): TimingPoint[] {
    return points.filter((p) => p.uninherited && p.beatLength > 0).sort((a, b) => a.time - b.time);
}

/** The half-beat at `time` (lazer's BeatSyncedContainer.Update), or null without red lines. */
export function nightcoreBeatAt(lines: readonly TimingPoint[], time: number): NightcoreBeat | null {
    if (!lines.length) return null;
    // TimingPointAt: the last line at or before `time`, else the first.
    const lineIndex = Math.max(0, lastIndexAtOrBefore(lines, time));
    const tp = elementAt(lines, lineIndex);
    let beatLength = tp.beatLength / DIVISOR;
    while (beatLength < MIN_BEAT_LENGTH) beatLength *= 2;
    let index = Math.trunc((time - tp.time) / beatLength) - (tp.omitFirstBarLine ? 1 : 0);
    if (time < tp.time) index--;
    let until = (tp.time - time) % beatLength;
    if (until <= 0) until += beatLength;
    return { line: lineIndex, index, since: beatLength - until };
}

/** The samples for half-beat `index` of a line (lazer's playBeatFor); none before the line's first beat. */
export function nightcoreSamples(
    index: number,
    meter: number,
    omitFirstBarLine: boolean,
    playHats: boolean
): NightcoreSample[] {
    if (index < 0) return [];
    const out: NightcoreSample[] = [];
    const segment = meter * DIVISOR * BARS_PER_SEGMENT;
    const inSegment = index % segment;
    if (inSegment === 0 && (index > 0 || !omitFirstBarLine)) out.push("nightcore-finish");
    const step =
        meter === TRIPLE_METER
            ? inSegment % TRIPLE_PATTERN_LENGTH
            : meter === QUADRUPLE_METER
              ? inSegment % QUADRUPLE_PATTERN_LENGTH
              : -1;
    if (step < 0) return out;
    if (step === 0) out.push("nightcore-kick");
    else if (step === (meter === TRIPLE_METER ? TRIPLE_CLAP_STEP : QUADRUPLE_CLAP_STEP)) out.push("nightcore-clap");
    else if (playHats) out.push("nightcore-hat");
    return out;
}

/** stable / lazer: hats only for slider tick rates that are multiples of 2. */
export const nightcorePlaysHats = (tickRate: number): boolean => Math.abs(tickRate % 2) < TICK_RATE_TOLERANCE;

/**
 * lazer's BeatSyncedContainer.MISTIMED_ALLOWANCE (16 ms at lazer's
 * update rate): a beat this late stays silent. Here it's widened to the
 * frame that crossed it (a slow frame still plays its beat), up to
 * MAX_FRAME; a longer jump is a seek.
 */
const LATE_ALLOWANCE = 16;
const MAX_FRAME = 250;

/**
 * Plays the beat as song time advances: call `update` every frame while
 * the song runs (not while paused) and it fires each new half-beat once,
 * with the beat's own time so the caller can start it exactly there
 * (update may run ahead of the clock for look-ahead scheduling).
 */
export class NightcoreBeats {
    private readonly lines: TimingPoint[];
    private lastLine = -1;
    private lastIndex = Number.NaN;
    private lastTime = Number.NaN;

    constructor(
        points: readonly TimingPoint[],
        private readonly playHats: boolean,
        private readonly play: (sample: NightcoreSample, time: number) => void
    ) {
        this.lines = redLines(points);
    }

    update(time: number): void {
        const frame = time - this.lastTime;
        this.lastTime = time;
        const beat = nightcoreBeatAt(this.lines, time);
        if (!beat || (beat.line === this.lastLine && beat.index === this.lastIndex)) return;
        this.lastLine = beat.line;
        this.lastIndex = beat.index;
        const allowance = frame >= 0 && frame <= MAX_FRAME ? Math.max(LATE_ALLOWANCE, frame) : LATE_ALLOWANCE;
        if (beat.since > allowance) return;
        const tp = elementAt(this.lines, beat.line);
        for (const s of nightcoreSamples(beat.index, tp.meter, tp.omitFirstBarLine, this.playHats))
            this.play(s, time - beat.since);
    }

    /** Forget the last beat (after a seek or pause). */
    reset(): void {
        this.lastLine = -1;
        this.lastIndex = Number.NaN;
        this.lastTime = Number.NaN;
    }
}
