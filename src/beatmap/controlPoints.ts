/**
 * Effective timing state over the song.
 *
 * .osu timing rows come in two flavours: uninherited ("red") points set
 * tempo and meter and reset slider velocity to 1x; inherited ("green")
 * points change slider velocity. Both carry sample settings and kiai.
 * This folds them into one flat, time-ordered list of ControlPoints so
 * every lookup is a single binary search.
 */
import type { ControlPoint, ControlPointTimeline, SampleSet, TimingPoint } from "@/beatmap/types";
import { clamp } from "@/core/math";
import { lastIndexAtOrBefore } from "@/core/search";
import { elementAt } from "@/core/typeHelpers";

/** The beat length (ms) assumed before or without a timing point: 120 BPM. */
export const DEFAULT_BEAT_LENGTH = 500;
/** Beats per bar assumed when a red line gives no meter, or before the first red line. */
export const DEFAULT_METER = 4;
/**
 * Inherited (green) timing rows store their slider velocity as this ÷ SV in the beat length
 * column, so this value itself means 1×.
 */
export const INHERITED_BEAT_LENGTH_SCALE = -100;

class Timeline implements ControlPointTimeline {
    constructor(readonly points: readonly ControlPoint[]) {}

    at(time: number): ControlPoint {
        // Before the first point, the first one applies.
        return elementAt(this.points, Math.max(0, lastIndexAtOrBefore(this.points, time)));
    }
}

/** Slider velocity multiplier range (lazer's DifficultyControlPoint.SliderVelocityBindable). */
const MIN_SLIDER_VELOCITY = 0.1;
const MAX_SLIDER_VELOCITY = 10;

export function sliderVelocityOf(beatLength: number): number {
    if (!Number.isFinite(beatLength) || beatLength >= 0) return 1;
    const sv = INHERITED_BEAT_LENGTH_SCALE / beatLength;
    return clamp(sv, MIN_SLIDER_VELOCITY, MAX_SLIDER_VELOCITY);
}

export function buildControlPointTimeline(
    points: readonly TimingPoint[],
    defaultSampleSet: SampleSet
): ControlPointTimeline {
    const fallbackSet: SampleSet = defaultSampleSet || 1;
    if (points.length === 0) {
        return new Timeline([
            {
                time: 0,
                beatLength: DEFAULT_BEAT_LENGTH,
                sliderVelocity: 1,
                meter: 4,
                sampleSet: fallbackSet,
                sampleIndex: 0,
                volume: 100,
                kiai: false,
            },
        ]);
    }

    // Stable sort by time; at equal times the red line applies first so a
    // green line on the same tick can override its (reset) velocity.
    const sorted = points
        .map((p, i) => ({ p, i }))
        .sort((a, b) => a.p.time - b.p.time || Number(b.p.uninherited) - Number(a.p.uninherited) || a.i - b.i)
        .map((e) => e.p);

    // Before the first red line, use its tempo (lazer's TimingPointAt).
    const firstRed = sorted.find((p) => p.uninherited);
    let beatLength = firstRed ? firstRed.beatLength : DEFAULT_BEAT_LENGTH;
    let meter = firstRed ? firstRed.meter : DEFAULT_METER;
    let sliderVelocity = 1;
    let generateTicks = true;
    let rawBeatLength = firstRed?.rawBeatLength;

    const out: ControlPoint[] = [];
    for (const p of sorted) {
        if (p.uninherited) {
            beatLength = p.beatLength;
            meter = p.meter;
            sliderVelocity = 1;
            generateTicks = true;
            rawBeatLength = p.rawBeatLength;
        } else {
            sliderVelocity = sliderVelocityOf(p.beatLength);
            generateTicks = p.generateTicks ?? true;
        }
        const cp: ControlPoint = {
            time: p.time,
            beatLength,
            sliderVelocity,
            meter,
            sampleSet: p.sampleSet || fallbackSet,
            sampleIndex: p.sampleIndex,
            volume: p.volume,
            kiai: p.kiai,
            ...(generateTicks ? {} : { generateTicks: false }),
            ...(rawBeatLength !== undefined ? { rawBeatLength } : {}),
        };
        // Points sharing a timestamp collapse into the last one.
        if (out.length > 0 && elementAt(out, out.length - 1).time === p.time) out[out.length - 1] = cp;
        else out.push(cp);
    }
    return new Timeline(out);
}
