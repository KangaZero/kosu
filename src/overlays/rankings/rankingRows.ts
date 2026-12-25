/**
 * What Local rankings shows, as plain data (lazer's RankingsOverlay
 * performance table, over this browser's users): each user's statistics
 * sorted by the picked column, then the table's text. Pure, so it is tested
 * without Pixi.
 */
import type { RankedUser } from "@/app/UserStatistics";
import { formatNumber, formatPlayTime } from "@/core/format";
import { type Labelled, labelledValues } from "@/core/labelled";
import type { UserStatisticsSnapshot } from "@/gameplay/userStatistics";
import { strings } from "@/localisation";
import { formatProfileAccuracy } from "@/overlays/profile/profileRows";
import type { UserId } from "@/storage/users";

/** What the table is sorted by (the plan's four tabs; lazer's performance table sorts by pp). */
export type RankingSort = "performance" | "rankedScore" | "accuracy" | "playTime";

/** The sort tabs in their order (plan PR 4 mock). */
const RANKING_SORTS = ["performance", "rankedScore", "accuracy", "playTime"] as const satisfies readonly RankingSort[];

/** The sort tabs with their captions in the active language. */
export function rankingSorts(): Labelled<RankingSort>[] {
    return labelledValues(RANKING_SORTS, strings().listing.rankings.sorts);
}

/** One table row as text, in the mock's column order. */
export interface RankingRow {
    id: UserId;
    rank: string;
    name: string;
    /** Whole pp with separators, under the "pp" heading (the mock's "4,812"). */
    performance: string;
    accuracy: string;
    playCount: string;
    playTime: string;
    /** SS and silver SS together, S and silver S together (lazer's UserBasedTable: XH + X, SH + S; A alone). */
    gradeSS: string;
    gradeS: string;
    gradeA: string;
    isCurrent: boolean;
}

/** Shown for a user with no pp scores, whose accuracy has nothing to average (the mock's en dash). */
export const NO_ACCURACY = "\u2013";

/** Whether a user has any score local pp and accuracy are made of. */
function hasRankedScores(statistics: UserStatisticsSnapshot): boolean {
    return statistics.bestPerformance.length > 0;
}

/**
 * The sort key, highest first. A user without pp scores has accuracy 0
 * (totalPerformance over no maps), so they sort last on accuracy too.
 */
function sortValue({ statistics }: RankedUser, sort: RankingSort): number {
    switch (sort) {
        case "performance":
            return statistics.performance.pp;
        case "rankedScore":
            return statistics.rankedScore;
        case "accuracy":
            return statistics.performance.accuracy;
        case "playTime":
            return statistics.playTimeMs;
    }
}

/**
 * The users, best first by `sort`. Ties go to the higher pp, then by name,
 * so the order never depends on storage order.
 */
export function rankUsers(users: readonly RankedUser[], sort: RankingSort): RankedUser[] {
    return [...users].sort(
        (first, second) =>
            sortValue(second, sort) - sortValue(first, sort) ||
            second.statistics.performance.pp - first.statistics.performance.pp ||
            first.name.localeCompare(second.name)
    );
}

/** The table's rows for `users` sorted by `sort`, the current user's marked. */
export function rankingRows(users: readonly RankedUser[], sort: RankingSort, currentId: UserId | null): RankingRow[] {
    return rankUsers(users, sort).map(({ id, name, statistics }, index) => {
        const { grades } = statistics;
        return {
            id,
            rank: String(index + 1),
            name,
            performance: formatNumber(statistics.performance.pp),
            accuracy: hasRankedScores(statistics)
                ? formatProfileAccuracy(statistics.performance.accuracy)
                : NO_ACCURACY,
            playCount: formatNumber(statistics.playCount),
            playTime: formatPlayTime(statistics.playTimeMs),
            gradeSS: formatNumber(grades.XH + grades.X),
            gradeS: formatNumber(grades.SH + grades.S),
            gradeA: formatNumber(grades.A),
            isCurrent: id === currentId,
        };
    });
}
