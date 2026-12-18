/**
 * Easing functions mapping t in [0, 1] to progress. Names follow
 * osu-framework's Easing enum so animation values can be ported 1:1.
 */
export type EasingFn = (t: number) => number;

const c1 = 1.70158;
const c3 = c1 + 1;

/** The InOut curves switch from their "in" half to their "out" half at this t. */
const IN_OUT_MIDPOINT = 0.5;
/** Polynomial curve exponents. */
const CUBIC_POWER = 3;
const QUARTIC_POWER = 4;
const QUINTIC_POWER = 5;
/** InOut polynomial scales: 2^(power − 1), so the "in" half reaches 0.5 at the midpoint. */
const IN_OUT_CUBIC_SCALE = 2 ** (CUBIC_POWER - 1);
const IN_OUT_QUINTIC_SCALE = 2 ** (QUINTIC_POWER - 1);
/** InOutExpo's exponent slope per unit of t: each half squeezes OutExpo's slope of 10 into half the time. */
const IN_OUT_EXPO_SLOPE = 20;

/** Elastic oscillation period, in t. */
const ELASTIC_PERIOD = 0.3;
/** The elastic sine is shifted by a quarter of its period. */
const QUARTERS_PER_PERIOD = 4;
const ELASTIC_CONST = (2 * Math.PI) / ELASTIC_PERIOD;
const ELASTIC_CONST2 = ELASTIC_PERIOD / QUARTERS_PER_PERIOD;
/** OutElasticHalf / OutElasticQuarter run the oscillation at this fraction of OutElastic's speed. */
const ELASTIC_HALF_RATE = 0.5;
const ELASTIC_QUARTER_RATE = 0.25;
/** 2^−11: the decay at t = 1 (2^−10) times the sine there (½), which OutElastic subtracts to land on 1. */
const ELASTIC_OFFSET_FULL = 2 ** -10 / 2;
const ELASTIC_OFFSET_HALF = 2 ** -10 * Math.sin((ELASTIC_HALF_RATE - ELASTIC_CONST2) * ELASTIC_CONST);
const ELASTIC_OFFSET_QUARTER = 2 ** -10 * Math.sin((ELASTIC_QUARTER_RATE - ELASTIC_CONST2) * ELASTIC_CONST);

/**
 * OutBounce's rebounds after the first fall, in units of 1 / d1 of t: where each arc ends, where it is
 * centred, and its top (the progress at that centre).
 */
const FIRST_BOUNCE_END = 2;
const FIRST_BOUNCE_CENTRE = 1.5;
const FIRST_BOUNCE_TOP = 0.75;
const SECOND_BOUNCE_END = 2.5;
const SECOND_BOUNCE_CENTRE = 2.25;
const SECOND_BOUNCE_TOP = 0.9375;
const THIRD_BOUNCE_CENTRE = 2.625;
const THIRD_BOUNCE_TOP = 0.984375;

export const Easing = {
    None: (t: number) => t,
    Out: (t: number) => t * (2 - t),
    In: (t: number) => t * t,
    InQuad: (t: number) => t * t,
    OutQuad: (t: number) => t * (2 - t),
    InOutQuad: (t: number) => (t < IN_OUT_MIDPOINT ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
    InCubic: (t: number) => t * t * t,
    OutCubic: (t: number) => 1 - (1 - t) ** CUBIC_POWER,
    InOutCubic: (t: number) =>
        t < IN_OUT_MIDPOINT ? IN_OUT_CUBIC_SCALE * t * t * t : 1 - (-2 * t + 2) ** CUBIC_POWER / 2,
    InQuart: (t: number) => t * t * t * t,
    OutQuart: (t: number) => 1 - (1 - t) ** QUARTIC_POWER,
    InQuint: (t: number) => t * t * t * t * t,
    OutQuint: (t: number) => 1 - (1 - t) ** QUINTIC_POWER,
    InOutQuint: (t: number) =>
        t < IN_OUT_MIDPOINT ? IN_OUT_QUINTIC_SCALE * t * t * t * t * t : 1 - (-2 * t + 2) ** QUINTIC_POWER / 2,
    InSine: (t: number) => 1 - Math.cos((t * Math.PI) / 2),
    OutSine: (t: number) => Math.sin((t * Math.PI) / 2),
    InOutSine: (t: number) => -(Math.cos(Math.PI * t) - 1) / 2,
    InExpo: (t: number) => (t === 0 ? 0 : 2 ** (10 * t - 10)),
    OutExpo: (t: number) => (t === 1 ? 1 : 1 - 2 ** (-10 * t)),
    InOutExpo: (t: number) =>
        t === 0
            ? 0
            : t === 1
              ? 1
              : t < IN_OUT_MIDPOINT
                ? 2 ** (IN_OUT_EXPO_SLOPE * t - 10) / 2
                : (2 - 2 ** (-IN_OUT_EXPO_SLOPE * t + 10)) / 2,
    OutCirc: (t: number) => Math.sqrt(1 - (t - 1) ** 2),
    InBack: (t: number) => c3 * t * t * t - c1 * t * t,
    OutBack: (t: number) => 1 + c3 * (t - 1) ** CUBIC_POWER + c1 * (t - 1) ** 2,
    // osu-framework's elastic curves, including the offsets that land them on 1.
    OutElastic: (t: number) =>
        2 ** (-10 * t) * Math.sin((t - ELASTIC_CONST2) * ELASTIC_CONST) + 1 - ELASTIC_OFFSET_FULL * t,
    OutElasticHalf: (t: number) =>
        2 ** (-10 * t) * Math.sin((ELASTIC_HALF_RATE * t - ELASTIC_CONST2) * ELASTIC_CONST) +
        1 -
        ELASTIC_OFFSET_HALF * t,
    OutElasticQuarter: (t: number) =>
        2 ** (-10 * t) * Math.sin((ELASTIC_QUARTER_RATE * t - ELASTIC_CONST2) * ELASTIC_CONST) +
        1 -
        ELASTIC_OFFSET_QUARTER * t,
    OutBounce: (t: number) => {
        const n1 = 7.5625,
            d1 = 2.75;
        const arc = (u: number, top: number): number => n1 * u * u + top;
        if (t < 1 / d1) return n1 * t * t;
        if (t < FIRST_BOUNCE_END / d1) return arc(t - FIRST_BOUNCE_CENTRE / d1, FIRST_BOUNCE_TOP);
        if (t < SECOND_BOUNCE_END / d1) return arc(t - SECOND_BOUNCE_CENTRE / d1, SECOND_BOUNCE_TOP);
        return arc(t - THIRD_BOUNCE_CENTRE / d1, THIRD_BOUNCE_TOP);
    },
} satisfies Record<string, EasingFn>;

export type EasingName = keyof typeof Easing;
