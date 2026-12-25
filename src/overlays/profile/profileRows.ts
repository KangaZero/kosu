/**
 * What View profile shows, as plain data (osu-web's profile page, offline):
 * the stats list, the play history's months, and the rows of Best
 * performance, Most played and Recent plays. Pure, so it is tested without Pixi.
 */
import { formatAccuracy, formatNumber, formatPerformance, formatTimeAgo } from "@/core/format";
import { MILLISECONDS_PER_DAY, PERCENT_PER_UNIT } from "@/core/units";
import type { MonthlyPlays, MostPlayed, UserStatisticsSnapshot, WeightedScore } from "@/gameplay/userStatistics";
import { strings } from "@/localisation";
import type { PlayEntry } from "@/storage/PlayLog";
import type { Grade } from "@/storage/ScoreStore";

/** One line of the stats list: a label and its value. */
export interface StatRow {
    label: string;
    value: string;
}

/** Decimal places of the profile's accuracy (osu-web shows 97.31%). */
const PROFILE_ACCURACY_DECIMALS = 2;

/** Local accuracy as the profile shows it (a 0–100 percentage): "97.31%". */
export function formatProfileAccuracy(percent: number): string {
    return `${percent.toFixed(PROFILE_ACCURACY_DECIMALS)}%`;
}

/** osu-web's profile stats list, in its order. */
export function statRowsOf(statistics: UserStatisticsSnapshot): StatRow[] {
    const labels = strings().profile.view.stats;
    return [
        { label: labels.rankedScore, value: formatNumber(statistics.rankedScore) },
        { label: labels.accuracy, value: formatProfileAccuracy(statistics.performance.accuracy) },
        { label: labels.playCount, value: formatNumber(statistics.playCount) },
        { label: labels.totalScore, value: formatNumber(statistics.totalScore) },
        { label: labels.totalHits, value: formatNumber(statistics.totalHits) },
        { label: labels.hitsPerPlay, value: formatNumber(statistics.hitsPerPlay) },
        { label: labels.maximumCombo, value: formatNumber(statistics.maximumCombo) },
    ];
}

const MONTHS_PER_YEAR = 12;
const MONTH_DIGITS = 2;

/** "YYYY-MM" as a running month count (year × 12 + month − 1), so months step by one. */
function monthIndexOf(month: string): number {
    const [year = 0, monthNumber = 1] = month.split("-").map(Number);
    return year * MONTHS_PER_YEAR + monthNumber - 1;
}

function monthOfIndex(index: number): string {
    const year = Math.floor(index / MONTHS_PER_YEAR);
    return `${year}-${String((index % MONTHS_PER_YEAR) + 1).padStart(MONTH_DIGITS, "0")}`;
}

/**
 * The play history's points: every month from the first with plays to the
 * last, empty months at 0 (osu-web's chart). It walks month indexes, not
 * strings, so the loop always ends.
 */
export function historyMonths(monthly: readonly MonthlyPlays[]): MonthlyPlays[] {
    const first = monthly[0];
    const last = monthly.at(-1);
    if (!first || !last) return [];
    const counts = new Map(monthly.map((entry) => [monthIndexOf(entry.month), entry.count]));
    const months: MonthlyPlays[] = [];
    for (let index = monthIndexOf(first.month); index <= monthIndexOf(last.month); index++)
        months.push({ month: monthOfIndex(index), count: counts.get(index) ?? 0 });
    return months;
}

/** One row of a profile list: an optional grade badge, two lines of text and a value on the right. */
export interface ProfileListRow {
    grade: Grade | null;
    title: string;
    subtitle: string;
    value: string;
}

function beatmapTitle(title: string, version: string): string {
    return `${title} [${version}]`;
}

/** Best performance: each map's best score by pp, with its weight (osu-web: "weighted 95%"). */
export function bestPerformanceRows(best: readonly WeightedScore[]): ProfileListRow[] {
    const text = strings().profile.view;
    return best.map(({ score, weight }) => ({
        grade: score.grade,
        title: beatmapTitle(score.title, score.version),
        subtitle: [
            score.artist,
            formatAccuracy(score.accuracy),
            ...(score.mods.length ? [score.mods.join("")] : []),
        ].join(" · "),
        value: text.weighted(formatPerformance(score.pp), Math.round(weight * PERCENT_PER_UNIT)),
    }));
}

/** Most played beatmaps, with their counted plays. */
export function mostPlayedRows(maps: readonly MostPlayed[]): ProfileListRow[] {
    const text = strings().profile.view;
    return maps.map((map) => ({
        grade: null,
        title: beatmapTitle(map.title, map.version),
        subtitle: map.artist,
        value: text.playCount(map.count),
    }));
}

/** osu-web's "Recent plays (24h)". */
export const RECENT_WINDOW_MS = MILLISECONDS_PER_DAY;

/**
 * Recent plays (24h), newest first: each attempt's grade (F for a fail or
 * quit; none on entries logged before grades were kept), its accuracy and pp,
 * or how it ended, and how long ago.
 */
export function recentPlayRows(plays: readonly PlayEntry[], now: number): ProfileListRow[] {
    const outcomes = strings().profile.view.outcomes;
    return plays
        .filter((play) => now - play.date < RECENT_WINDOW_MS)
        .map((play) => {
            const result =
                play.outcome === "passed"
                    ? [formatAccuracy(play.accuracy), ...(play.pp !== undefined ? [formatPerformance(play.pp)] : [])]
                    : [outcomes[play.outcome]];
            return {
                grade: play.grade ?? (play.outcome === "passed" ? null : "F"),
                title: beatmapTitle(play.title, play.version),
                subtitle: [play.artist, ...result].join(" · "),
                value: formatTimeAgo(now - play.date),
            };
        });
}
