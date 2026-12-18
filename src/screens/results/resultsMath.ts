import { type HitWindows, hitWindowsForOd } from "@/beatmap/difficultyFormulas";
import { clamp01 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { adjustDifficulty, type ModAcronym, type ModSettingsMap, sanitizeMods } from "@/gameplay/mods";
import { goldGrade, isSsGrade, RANK_CUTOFFS } from "@/gameplay/scoring/grades";
import type { Grade } from "@/storage/ScoreStore";

/** Pure helpers for the results screen (kept separate so they're testable). */

/** The exponent of a quintic ease. */
const QUINT_EXPONENT = 5;
/** ms: the timing histogram's range is rounded up to a multiple of this. */
const HISTOGRAM_RANGE_STEP = 5;
/** The rank-band gap's angle, and a full turn, in degrees. */
const GRADE_GAP_DEGREES = 2;
const DEGREES_PER_TURN = 360;

/** Strong ease-out (lazer's accuracy circle uses OutPow10). */
export const easeOutPow = (t: number, p: number): number => 1 - (1 - clamp01(t)) ** p;
export const easeOutQuint = (t: number): number => 1 - (1 - clamp01(t)) ** QUINT_EXPONENT;

/** Stable hit windows for the difficulty's OD after EZ/HR or Difficulty Adjust (`settings`). */
export function hitWindowsFor(
    od: number,
    mods: readonly ModAcronym[],
    settings: ModSettingsMap | undefined
): HitWindows {
    const adj = adjustDifficulty({ cs: 5, ar: 5, od, hp: 5 }, sanitizeMods(mods, settings));
    return hitWindowsForOd(adj.od);
}

export interface ErrorStats {
    mean: number;
    early: number;
    late: number;
}

export function errorStats(errors: readonly number[]): ErrorStats {
    let sum = 0,
        early = 0,
        late = 0;
    for (const e of errors) {
        sum += e;
        if (e < 0) early++;
        else if (e > 0) late++;
    }
    return { mean: errors.length ? sum / errors.length : 0, early, late };
}

/**
 * Histogram of hit errors centred on 0: an odd number of bins so the
 * middle bin is exactly "on time". Range covers the meh window (or the
 * largest error when it exceeds that).
 */
export function timingHistogram(
    errors: readonly number[],
    range: number,
    bins = 51
): { counts: number[]; binWidth: number; range: number } {
    // A non-finite error can't land in a bin (and would stretch the range to Infinity).
    const finiteErrors = errors.filter(Number.isFinite);
    let r = Math.max(1, range);
    for (const e of finiteErrors) if (Math.abs(e) > r) r = Math.abs(e);
    r = Math.ceil(r / HISTOGRAM_RANGE_STEP) * HISTOGRAM_RANGE_STEP;
    const binWidth = (2 * r) / bins;
    const counts = new Array<number>(bins).fill(0);
    for (const e of finiteErrors) {
        const i = Math.min(bins - 1, Math.max(0, Math.floor((e + r) / binWidth)));
        counts[i] = elementAt(counts, i) + 1;
    }
    return { counts, binWidth, range: r };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(ms: number): string {
    const d = new Date(ms);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function formatSigned(ms: number, digits = 1): string {
    const v = ms.toFixed(digits);
    return ms >= 0 ? `+${v}` : v;
}

/** SS is drawn as a 1% region so it stays visible (lazer's VIRTUAL_SS_PERCENTAGE). */
export const VIRTUAL_SS = 0.01;
/** Gap, in accuracy units, between the coloured rank bands (2°). */
export const GRADE_SPACING = GRADE_GAP_DEGREES / DEGREES_PER_TURN;

/** The rank band (in gauge units) a grade letter belongs to. */
export function gradeBand(grade: Grade): [number, number] {
    switch (goldGrade(grade)) {
        case "X":
            return [1 - VIRTUAL_SS, 1];
        case "S":
            return [RANK_CUTOFFS.S, 1 - VIRTUAL_SS];
        case "A":
            return [RANK_CUTOFFS.A, RANK_CUTOFFS.S];
        case "B":
            return [RANK_CUTOFFS.B, RANK_CUTOFFS.A];
        case "C":
            return [RANK_CUTOFFS.C, RANK_CUTOFFS.B];
        default:
            return [0, RANK_CUTOFFS.C];
    }
}

/**
 * Where the accuracy gauge comes to rest. Like lazer's AccuracyCircle it
 * never lands inside a gap between bands or in the virtual SS slice
 * unless the play is an SS, and since our grades follow stable's
 * hit-ratio rules (a 96% play with a miss is an A), the gauge is kept
 * inside the achieved grade's band so it points at the letter shown.
 */
export function gaugeTarget(accuracy: number, grade: Grade, passed: boolean): number {
    const acc = Number.isFinite(accuracy) ? clamp01(accuracy) : 0;
    if (passed && isSsGrade(grade)) return 1;
    const half = GRADE_SPACING / 2;
    if (!passed) return Math.min(acc, 1 - VIRTUAL_SS - half);
    const [lo, hi] = gradeBand(grade);
    return Math.max(lo === 0 ? 0 : lo + half, Math.min(hi - half, acc));
}
