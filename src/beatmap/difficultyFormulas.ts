/**
 * osu!'s difficulty-setting formulas in one place: AR → approach timings,
 * OD → hit windows, both ways back (for mod-adjusted display and star
 * ratings), and Hidden's early fade-out. Names follow lazer's
 * IBeatmapDifficultyInfo, OsuHitObject, OsuHitWindows and OsuModHidden.
 */
import { clamp01 } from "@/core/math";

/** The difficulty value every range is pivoted on. */
const MID_DIFFICULTY = 5;
/** lazer's OsuHitObject.PREEMPT_MAX / _MID / _MIN: approach time in ms at AR 0, 5 and 10. */
const PREEMPT_MAX = 1800;
const PREEMPT_MID = 1200;
const PREEMPT_MIN = 450;
/** Preempt ms per AR step below and above AR 5 (120 and 150). */
const PREEMPT_PER_AR_BELOW_MID = (PREEMPT_MAX - PREEMPT_MID) / MID_DIFFICULTY;
const PREEMPT_PER_AR_ABOVE_MID = (PREEMPT_MID - PREEMPT_MIN) / MID_DIFFICULTY;
/** lazer's OsuHitObject: the full fade-in length, shortened only when the approach is faster than AR 10. */
const BASE_FADE_IN = 400;
/** Stable's hit windows (half-widths, ms): the value at OD 0 and how much each OD point removes. */
const GREAT_WINDOW_AT_OD_ZERO = 80;
const GREAT_WINDOW_PER_OD = 6;
const OK_WINDOW_AT_OD_ZERO = 140;
const OK_WINDOW_PER_OD = 8;
const MEH_WINDOW_AT_OD_ZERO = 200;
const MEH_WINDOW_PER_OD = 10;
/** lazer's OsuModHidden.FADE_OUT_DURATION_MULTIPLIER: the fade-out takes 30% of the approach. */
const HIDDEN_FADE_OUT_SHARE = 0.3;

/** osu!-style difficulty interpolation: `min` at 0, `mid` at 5, `max` at 10, linear in between. */
export function difficultyRange(difficulty: number, min: number, mid: number, max: number): number {
    if (difficulty > MID_DIFFICULTY) return mid + ((max - mid) * (difficulty - MID_DIFFICULTY)) / MID_DIFFICULTY;
    if (difficulty < MID_DIFFICULTY) return mid - ((mid - min) * (MID_DIFFICULTY - difficulty)) / MID_DIFFICULTY;
    return mid;
}

/** Approach (preempt) time in ms for an AR. */
export function preemptForAr(approachRate: number): number {
    return difficultyRange(approachRate, PREEMPT_MAX, PREEMPT_MID, PREEMPT_MIN);
}

/** The AR whose approach takes `preempt` ms (the inverse of preemptForAr; lazer's star-rating form). */
export function arForPreempt(preempt: number): number {
    return preempt > PREEMPT_MID
        ? (PREEMPT_MAX - preempt) / PREEMPT_PER_AR_BELOW_MID
        : (PREEMPT_MID - preempt) / PREEMPT_PER_AR_ABOVE_MID + MID_DIFFICULTY;
}

/** How long an object takes to fade in, for an approach of `preempt` ms. */
export function fadeInForPreempt(preempt: number): number {
    return BASE_FADE_IN * Math.min(1, preempt / PREEMPT_MIN);
}

/** Hit windows: the largest timing error (ms, early or late) that still earns each judgement. */
export interface HitWindows {
    readonly great: number;
    readonly ok: number;
    readonly meh: number;
}

/** Stable's hit windows for an OD. */
export function hitWindowsForOd(overallDifficulty: number): HitWindows {
    return {
        great: GREAT_WINDOW_AT_OD_ZERO - GREAT_WINDOW_PER_OD * overallDifficulty,
        ok: OK_WINDOW_AT_OD_ZERO - OK_WINDOW_PER_OD * overallDifficulty,
        meh: MEH_WINDOW_AT_OD_ZERO - MEH_WINDOW_PER_OD * overallDifficulty,
    };
}

/** The OD whose great window is `greatWindow` ms (the inverse of hitWindowsForOd's `great`). */
export function odForGreatWindow(greatWindow: number): number {
    return (GREAT_WINDOW_AT_OD_ZERO - greatWindow) / GREAT_WINDOW_PER_OD;
}

/**
 * Hidden's fade-out (1 → 0) for an object hit at `objectTime`: it starts once
 * the fade-in ends and lasts 30% of the approach.
 */
export function hiddenFadeOut(time: number, objectTime: number, preempt: number, fadeIn: number): number {
    const fadeOutStart = objectTime - preempt + fadeIn;
    return 1 - clamp01((time - fadeOutStart) / (preempt * HIDDEN_FADE_OUT_SHARE));
}
