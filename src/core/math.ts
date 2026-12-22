/** 2^32: one past the largest unsigned 32-bit integer. */
export const UINT32_RANGE = 4294967296;
/** Exponential damping: the fraction of the distance still left after each half-life. */
const REMAINING_PER_HALF_LIFE = 0.5;
/** mulberry32's per-call increment to its 32-bit state. */
const MULBERRY32_INCREMENT = 0x6d2b79f5;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const invLerp = (a: number, b: number, v: number): number => (b === a ? 0 : (v - a) / (b - a));
/** `value` rounded to the nearest 1/`stepsPerUnit`: a redraw guard compares these to skip changes too small to see. */
export const snapToStep = (value: number, stepsPerUnit: number): number =>
    Math.round(value * stepsPerUnit) / stepsPerUnit;

/**
 * Frame-rate independent exponential approach: moves `current` toward
 * `target`, covering half the distance every `halfLife` ms.
 */
export function damp(current: number, target: number, halfLife: number, dt: number): number {
    if (halfLife <= 0) return target;
    return target + (current - target) * REMAINING_PER_HALF_LIFE ** (dt / halfLife);
}

/** Deterministic PRNG (mulberry32) for reproducible visuals. */
export function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + MULBERRY32_INCREMENT) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / UINT32_RANGE;
    };
}

export interface Vec2 {
    x: number;
    y: number;
}

export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Distance from a whole number to the midpoint between it and the next. */
const HALF = 0.5;

/**
 * Round to the nearest integer, a tie going to the even neighbour: C#'s
 * default `Math.Round` (MidpointRounding.ToEven), for values ported from
 * lazer. JavaScript's `Math.round` sends every tie up instead.
 */
export function roundHalfToEven(value: number): number {
    const floor = Math.floor(value);
    const fraction = value - floor;
    if (fraction !== HALF) return Math.round(value);
    return floor % 2 === 0 ? floor : floor + 1;
}
