import type { UserStatisticsSnapshot } from "@/gameplay/userStatistics";

/** A change of local pp worth showing: whole points, as the toast displays them. */
export interface PerformanceUpdate {
    before: number;
    after: number;
}

/**
 * What a statistics change did to the player's local pp, or null when there
 * is nothing to show: no snapshot on either side, a user switch (the two
 * snapshots belong to different users), or no change in whole points.
 */
export function performanceUpdateOf(
    after: UserStatisticsSnapshot | null,
    before: UserStatisticsSnapshot | null
): PerformanceUpdate | null {
    if (!after || !before || after.userId !== before.userId) return null;
    const previous = Math.round(before.performance.pp);
    const next = Math.round(after.performance.pp);
    return previous === next ? null : { before: previous, after: next };
}

/** The signed change as the toast writes it: "+12", "-3". */
export function formatPerformanceDelta(update: PerformanceUpdate): string {
    const delta = update.after - update.before;
    return delta > 0 ? `+${delta}` : String(delta);
}
