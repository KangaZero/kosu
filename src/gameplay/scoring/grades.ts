/**
 * Grades: lazer's accuracy bands, stable's hit-ratio rules, and the
 * silver (Hidden / Flashlight) variants of SS and S.
 */
import type { Grade } from "@/storage/ScoreStore";

/** Accuracy cut-offs of lazer's rank bands (D < 70% < C < 80% < B < 90% < A < 95% < S < 100% = SS). */
export const RANK_CUTOFFS = { D: 0, C: 0.7, B: 0.8, A: 0.9, S: 0.95, X: 1 } as const;

type PassingGrade = "X" | "S" | "A" | "B" | "C";
/** lazer's bands from the top: the first whose cut-off the accuracy reaches wins. */
const LAZER_BANDS: readonly (readonly [grade: PassingGrade, cutoff: number])[] = [
    ["X", RANK_CUTOFFS.X],
    ["S", RANK_CUTOFFS.S],
    ["A", RANK_CUTOFFS.A],
    ["B", RANK_CUTOFFS.B],
    ["C", RANK_CUTOFFS.C],
];

/**
 * Stable's share of 300s each grade needs (strictly above). A grade also
 * passes with misses when the 300s reach the next grade up's share.
 */
const STABLE_300_SHARE = { S: 0.9, A: 0.8, B: 0.7, C: 0.6 } as const;
/** Stable's S also needs fewer than 1% 50s. */
const STABLE_S_MAX_50_SHARE = 0.01;

/** SS or S in its silver variant when `silver` (HD / FL: lazer's ModHidden.AdjustRank). */
export function withSilver(grade: "X" | "S", silver: boolean): Grade {
    if (!silver) return grade;
    return grade === "X" ? "XH" : "SH";
}

/** The gold grade a silver one is a variant of (XH → X, SH → S); other grades as they are. */
export function goldGrade(grade: Grade): Grade {
    if (grade === "XH") return "X";
    if (grade === "SH") return "S";
    return grade;
}

export const isSilverGrade = (grade: Grade): boolean => grade !== goldGrade(grade);
/** SS, gold or silver. */
export const isSsGrade = (grade: Grade): boolean => goldGrade(grade) === "X";
/** S or SS, gold or silver. */
export const isSOrBetter = (grade: Grade): boolean => isSsGrade(grade) || goldGrade(grade) === "S";

/**
 * lazer's rank (ScoreProcessor.RankFromScore + OsuScoreProcessor): SS at
 * 100%, S from 95%, A from 90%, B from 80%, C from 70%, else D; an S or
 * SS with any miss is an A.
 */
export function lazerGrade(accuracy: number, misses: number, silver: boolean): Grade {
    const band = LAZER_BANDS.find(([, cutoff]) => accuracy >= cutoff)?.[0] ?? "D";
    if (band !== "X" && band !== "S") return band;
    return misses > 0 ? "A" : withSilver(band, silver);
}

export interface StableGradeCounts {
    count300: number;
    count50: number;
    countMiss: number;
    judged: number;
}

/** osu!stable's rank from the share of 300s and 50s, and whether anything missed. */
export function stableGrade(counts: StableGradeCounts, silver: boolean): Grade {
    if (counts.judged === 0) return withSilver("X", silver);
    const share300 = counts.count300 / counts.judged;
    const share50 = counts.count50 / counts.judged;
    const noMiss = counts.countMiss === 0;
    if (share300 === 1) return withSilver("X", silver);
    if (share300 > STABLE_300_SHARE.S && share50 < STABLE_S_MAX_50_SHARE && noMiss) return withSilver("S", silver);
    if ((share300 > STABLE_300_SHARE.A && noMiss) || share300 > STABLE_300_SHARE.S) return "A";
    if ((share300 > STABLE_300_SHARE.B && noMiss) || share300 > STABLE_300_SHARE.A) return "B";
    if (share300 > STABLE_300_SHARE.C) return "C";
    return "D";
}
