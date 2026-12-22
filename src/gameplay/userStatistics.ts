/**
 * A local user's profile statistics, ported from lazer's server processors
 * (ppy/osu-queue-score-statistics: osu.Server.Queues.ScoreStatisticsProcessor/
 * Processors/* and Helpers/PlayValidityHelper, read 2026-12-08) and the
 * total-performance aggregate (UserTotalPerformanceAggregateHelper).
 *
 * The one offline change everywhere: lazer counts some stats on ranked,
 * approved or loved beatmaps only. kosu doesn't know a local map's status,
 * so every map counts ("local pp", "local ranked score").
 *
 * Inputs are the play log (every attempt) and the saved scores (passed
 * plays, with pp). Pure: the app layer recomputes them when either changes.
 */
import { roundHalfToEven } from "@/core/math";
import { isOneOf } from "@/core/typeHelpers";
import { MILLISECONDS_PER_SECOND, PERCENT_PER_UNIT } from "@/core/units";
import { AUTOMATION_MODS, type ModAcronym, type ModSettingsMap, RATE_MODS } from "@/gameplay/mods";
import type { PlayEntry } from "@/storage/PlayLog";
import type { Grade, ScoreRecord } from "@/storage/ScoreStore";
import type { UserId } from "@/storage/users";

// ── Classic score (lazer Scoring/Legacy/ScoreInfoExtensions.convertStandardisedToClassic, osu! ruleset) ──

/** ScoreProcessor.MAX_SCORE: the standardised score of a perfect play. */
const MAX_STANDARDISED_SCORE = 1_000_000;
/** convertStandardisedToClassic's osu! constants: objectCount² × 32.57 + 100,000. */
const CLASSIC_PER_OBJECT_SQUARED = 32.57;
const CLASSIC_BASE = 100_000;

/**
 * The classic display score for a standardised score. `objectCount` is
 * lazer's count of basic judgements, which in osu! is one per circle,
 * slider and spinner: the beatmap's hit-object count. Rounded like C#'s
 * Math.Round (ties to even).
 */
export function classicScore(standardised: number, objectCount: number): number {
    return roundHalfToEven(
        ((objectCount ** 2 * CLASSIC_PER_OBJECT_SQUARED + CLASSIC_BASE) * standardised) / MAX_STANDARDISED_SCORE
    );
}

/** A passed score's classic score: every object was judged, so its hit counts sum to the object count. */
function classicOfScore(score: ScoreRecord): number {
    return classicScore(score.score, score.count300 + score.count100 + score.count50 + score.countMiss);
}

// ── Which attempts count as plays (PlayCountProcessor, PlayValidityHelper.IsValidForPlayTracking) ──

/** A failed attempt shorter than this doesn't count. */
const MIN_FAILED_PLAY_SECONDS = 8;
const MIN_FAILED_PLAY_MS = MIN_FAILED_PLAY_SECONDS * MILLISECONDS_PER_SECOND;
/** An attempt scoring under this (standardised) doesn't count. */
const MIN_PLAY_SCORE = 5_000;
/** An attempt must judge at least this share of the map's objects, or this many, whichever is fewer. */
const MIN_JUDGED_FRACTION = 0.1;
const MIN_JUDGED_OBJECTS = 20;
/** Anti-spam: an attempt doesn't count when this many plays already counted in the window before it ended. */
const SPAM_PLAY_LIMIT = 12;
const SPAM_WINDOW_SECONDS = 120;
const SPAM_WINDOW_MS = SPAM_WINDOW_SECONDS * MILLISECONDS_PER_SECOND;

/** PlayValidityHelper's per-attempt rules: long, scored and judged enough. */
export function isValidForPlayTracking(play: PlayEntry): boolean {
    if (play.outcome === "failed" && play.playTimeMs < MIN_FAILED_PLAY_MS) return false;
    if (play.score < MIN_PLAY_SCORE) return false;
    const judgedNeeded = Math.min(play.totalObjects * MIN_JUDGED_FRACTION, MIN_JUDGED_OBJECTS);
    return play.judgedObjects >= judgedNeeded;
}

/**
 * The attempts that count as plays, oldest first: valid ones (see
 * {@link isValidForPlayTracking}), minus any ending after
 * {@link SPAM_PLAY_LIMIT} counted plays in the {@link SPAM_WINDOW_MS} before it.
 */
export function countedPlays(plays: readonly PlayEntry[]): PlayEntry[] {
    const counted: PlayEntry[] = [];
    for (const play of [...plays].sort((first, second) => first.date - second.date)) {
        if (!isValidForPlayTracking(play)) continue;
        const recent = counted.filter((earlier) => play.date - earlier.date < SPAM_WINDOW_MS).length;
        if (recent >= SPAM_PLAY_LIMIT) continue;
        counted.push(play);
    }
    return counted;
}

// ── Totals over every attempt (TotalScoreProcessor, HitStatisticsProcessor) ──

/** TotalScoreProcessor: the classic score of every attempt, failed included (every map treated as ranked). */
export function totalScore(plays: readonly PlayEntry[]): number {
    return plays.reduce((sum, play) => sum + classicScore(play.score, play.totalObjects), 0);
}

/** HitStatisticsProcessor: 300s, 100s and 50s of every attempt; misses aren't hits. */
export function totalHits(plays: readonly PlayEntry[]): number {
    return plays.reduce((sum, play) => sum + play.count300 + play.count100 + play.count50, 0);
}

/** osu-web's "hits per play": total hits ÷ play count, rounded (72,484,223 ÷ 246,487 = 294). */
export function hitsPerPlay(hits: number, playCount: number): number {
    return playCount > 0 ? Math.round(hits / playCount) : 0;
}

/** kosu's play time: the sum of every attempt's playing time (ms). See PlayTimer. */
export function totalPlayTimeMs(plays: readonly PlayEntry[]): number {
    return plays.reduce((sum, play) => sum + play.playTimeMs, 0);
}

// ── Best passed scores (MaxComboProcessor, RankedScoreProcessor, UserRankCountProcessor) ──

function isAutomated(mods: readonly ModAcronym[]): boolean {
    return mods.some((acronym) => isOneOf(AUTOMATION_MODS, acronym));
}

/** Each beatmap's best passed score (highest score; the earlier one on a tie). */
export function bestScorePerMap(scores: readonly ScoreRecord[]): ScoreRecord[] {
    const best = new Map<string, ScoreRecord>();
    for (const score of scores) {
        if (!score.passed) continue;
        const current = best.get(score.beatmapKey);
        if (!current || score.score > current.score || (score.score === current.score && score.date < current.date))
            best.set(score.beatmapKey, score);
    }
    return [...best.values()];
}

/** MaxComboProcessor: the highest combo of a passed score without an Automation mod. */
export function maximumCombo(scores: readonly ScoreRecord[]): number {
    return scores.reduce(
        (max, score) => (score.passed && !isAutomated(score.mods) ? Math.max(max, score.maxCombo) : max),
        0
    );
}

/** RankedScoreProcessor: the classic score of each map's best passed score, summed. */
export function rankedScore(scores: readonly ScoreRecord[]): number {
    return bestScorePerMap(scores).reduce((sum, score) => sum + classicOfScore(score), 0);
}

/** The grades lazer's profile counts (SS silver, SS, S silver, S, A). */
export type CountedGrade = Extract<Grade, "XH" | "X" | "SH" | "S" | "A">;
/** The counted grades in the profile's order. */
export const COUNTED_GRADES: readonly CountedGrade[] = ["XH", "X", "SH", "S", "A"];

/** UserRankCountProcessor: the grade of each map's best passed score without an Automation mod. */
export function gradeCounts(scores: readonly ScoreRecord[]): Record<CountedGrade, number> {
    const counts: Record<CountedGrade, number> = { XH: 0, X: 0, SH: 0, S: 0, A: 0 };
    const eligible = scores.filter((score) => !isAutomated(score.mods));
    for (const score of bestScorePerMap(eligible)) {
        if (isOneOf(COUNTED_GRADES, score.grade)) counts[score.grade]++;
    }
    return counts;
}

// ── Total performance (UserTotalPerformanceAggregateHelper) ──

/** The pp weight of the i-th best score: 0.95ⁱ. */
const PP_WEIGHT_DECAY = 0.95;
/** The bonus pp for many scores: (417 − ⅓) × (1 − 0.995ⁿ), written as lazer writes it. */
const PP_BONUS_WHOLE = 417;
const PP_BONUS_THIRDS = 3;
const PP_BONUS_CAP = PP_BONUS_WHOLE - 1 / PP_BONUS_THIRDS;
const PP_BONUS_DECAY = 0.995;
/** At most this many scores count. */
const PP_MAX_SCORES = 1_000;
/** Accuracy normalisation: Σ weights tends to 20 (= 1 ÷ (1 − 0.95)). */
const ACCURACY_WEIGHT_TOTAL = 20;

/**
 * Whether a score's mods allow pp: no Automation mod, and no rate mod at a
 * customised speed (lazer only ranks the default DT / HT / NC / DC rate).
 */
export function isRankedForPerformance(mods: readonly ModAcronym[], settings: ModSettingsMap | undefined): boolean {
    if (isAutomated(mods)) return false;
    return !RATE_MODS.some((acronym) => mods.includes(acronym) && settings?.[acronym]?.speedChange !== undefined);
}

export interface TotalPerformance {
    /** Local pp. */
    pp: number;
    /** 0..100 */
    accuracy: number;
}

/** A saved score that has pp. */
export type ScoreWithPerformance = ScoreRecord & { pp: number };

/** One of the scores the total pp is made of, with its weight (0.95ⁱ). */
export interface WeightedScore {
    score: ScoreWithPerformance;
    /** 1 for the best, then × 0.95 per place. */
    weight: number;
}

export interface PerformanceRanking {
    /** Each beatmap's best, highest pp first, weighted (osu-web's "Best performance"). */
    best: WeightedScore[];
    /** n in the bonus: the ranked scores counted before keeping each map's best (at most 1000). */
    rankedCount: number;
}

function isRankedScoreWithPerformance(score: ScoreRecord): score is ScoreWithPerformance {
    return score.passed && score.pp !== undefined && isRankedForPerformance(score.mods, score.modSettings);
}

/**
 * lazer's ranking behind total pp: passed scores with pp and ranked mods,
 * highest pp first, at most 1000; then each beatmap's best, weighted 0.95ⁱ.
 */
export function performanceRanking(scores: readonly ScoreRecord[]): PerformanceRanking {
    const ranked = scores
        .filter(isRankedScoreWithPerformance)
        .sort((first, second) => second.pp - first.pp)
        .slice(0, PP_MAX_SCORES);
    const seen = new Set<string>();
    const bestPerMap = ranked.filter((score) => !seen.has(score.beatmapKey) && seen.add(score.beatmapKey));
    return {
        best: bestPerMap.map((score, index) => ({ score, weight: PP_WEIGHT_DECAY ** index })),
        rankedCount: ranked.length,
    };
}

/**
 * lazer's total pp and accuracy from {@link performanceRanking}:
 * pp = Σ ppᵢ·0.95ⁱ + (417 − ⅓)(1 − 0.995ⁿ); accuracy = Σ accᵢ·0.95ⁱ·100 ÷
 * (20(1 − 0.95ᵐ)) over m maps, clamped to 0..100.
 */
export function totalPerformance(ranking: PerformanceRanking): TotalPerformance {
    let weightedPerformance = 0;
    let weightedAccuracy = 0;
    for (const { score, weight } of ranking.best) {
        weightedPerformance += score.pp * weight;
        weightedAccuracy += score.accuracy * weight;
    }
    weightedPerformance += PP_BONUS_CAP * (1 - PP_BONUS_DECAY ** ranking.rankedCount);
    const maps = ranking.best.length;
    const accuracy =
        maps > 0 ? (weightedAccuracy * PERCENT_PER_UNIT) / (ACCURACY_WEIGHT_TOTAL * (1 - PP_WEIGHT_DECAY ** maps)) : 0;
    return { pp: weightedPerformance, accuracy: Math.min(PERCENT_PER_UNIT, Math.max(0, accuracy)) };
}

/** Passed scores saved before kosu stored pp: left out of local pp (no recalculation), and the profile says how many. */
export function scoresWithoutPerformance(scores: readonly ScoreRecord[]): number {
    return scores.filter((score) => score.passed && score.pp === undefined).length;
}

// ── Play history and most played (monthly_playcounts, osu_user_beatmap_playcount) ──

export interface MonthlyPlays {
    /** "YYYY-MM", local time. */
    month: string;
    count: number;
}

const MONTH_DIGITS = 2;

/** Counted plays per month (local time), oldest first; months without plays are left out. */
export function monthlyPlayCounts(counted: readonly PlayEntry[]): MonthlyPlays[] {
    const months = new Map<string, number>();
    for (const play of counted) {
        const date = new Date(play.date);
        const month = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(MONTH_DIGITS, "0")}`;
        months.set(month, (months.get(month) ?? 0) + 1);
    }
    return [...months]
        .map(([month, count]) => ({ month, count }))
        .sort((first, second) => first.month.localeCompare(second.month));
}

export interface MostPlayed {
    beatmapKey: string;
    title: string;
    artist: string;
    version: string;
    count: number;
}

/** Counted plays per beatmap, most first (the most recent name of each). */
export function mostPlayed(counted: readonly PlayEntry[]): MostPlayed[] {
    const maps = new Map<string, MostPlayed>();
    for (const play of counted) {
        const entry = maps.get(play.beatmapKey);
        maps.set(play.beatmapKey, {
            beatmapKey: play.beatmapKey,
            title: play.title,
            artist: play.artist,
            version: play.version,
            count: (entry?.count ?? 0) + 1,
        });
    }
    return [...maps.values()].sort((first, second) => second.count - first.count);
}

/** The latest attempts (failed and quit included), newest first. */
export function recentPlays(plays: readonly PlayEntry[], limit: number): PlayEntry[] {
    return [...plays].sort((first, second) => second.date - first.date).slice(0, limit);
}

// ── One user's statistics, as the profile shows them ──

/** How many recent attempts a snapshot keeps: osu-web's cap on one page of recent scores (`limit` ≤ 100). */
export const RECENT_PLAY_LIMIT = 100;

export interface UserStatisticsSnapshot {
    userId: UserId;
    playCount: number;
    totalScore: number;
    rankedScore: number;
    totalHits: number;
    hitsPerPlay: number;
    maximumCombo: number;
    /** Local pp and weighted accuracy (0..100). */
    performance: TotalPerformance;
    /** The scores local pp is made of, best first (osu-web's "Best performance"). */
    bestPerformance: WeightedScore[];
    /** Passed scores without pp, which local pp leaves out. */
    scoresWithoutPerformance: number;
    grades: Record<CountedGrade, number>;
    playTimeMs: number;
    monthlyPlayCounts: MonthlyPlays[];
    mostPlayed: MostPlayed[];
    recentPlays: PlayEntry[];
}

/** Every statistic for one user, from their play log entries and saved scores. */
export function userStatisticsOf(
    userId: UserId,
    plays: readonly PlayEntry[],
    scores: readonly ScoreRecord[]
): UserStatisticsSnapshot {
    const counted = countedPlays(plays);
    const hits = totalHits(plays);
    const ranking = performanceRanking(scores);
    return {
        userId,
        playCount: counted.length,
        totalScore: totalScore(plays),
        rankedScore: rankedScore(scores),
        totalHits: hits,
        hitsPerPlay: hitsPerPlay(hits, counted.length),
        maximumCombo: maximumCombo(scores),
        performance: totalPerformance(ranking),
        bestPerformance: ranking.best,
        scoresWithoutPerformance: scoresWithoutPerformance(scores),
        grades: gradeCounts(scores),
        playTimeMs: totalPlayTimeMs(plays),
        monthlyPlayCounts: monthlyPlayCounts(counted),
        mostPlayed: mostPlayed(counted),
        recentPlays: recentPlays(plays, RECENT_PLAY_LIMIT),
    };
}
