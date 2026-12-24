import { Bindable } from "@/core/Bindable";
import { LatestRequest } from "@/core/LatestRequest";
import { type UserStatisticsSnapshot, userStatisticsOf } from "@/gameplay/userStatistics";
import type { PlayLog } from "@/storage/PlayLog";
import type { ScoreStore } from "@/storage/ScoreStore";
import type { UserId, UserRecord } from "@/storage/users";

/** What the statistics are computed from: the current user, their attempts and their saved scores. */
export interface StatisticsSources {
    readonly user: Bindable<UserRecord | null>;
    readonly plays: Pick<PlayLog, "changed" | "forUser">;
    readonly scores: Pick<ScoreStore, "changed" | "removed" | "cleared" | "forUser">;
}

/** One local user with their statistics (a Local rankings row before it is sorted and formatted). */
export interface RankedUser {
    id: UserId;
    name: string;
    statistics: UserStatisticsSnapshot;
}

/**
 * Every listed user's statistics, from the same pure functions as the
 * profile, once per user (plan PR 4: ranking is running them for each user).
 */
export async function rankedUsersOf(
    users: readonly UserRecord[],
    sources: Pick<StatisticsSources, "plays" | "scores">
): Promise<RankedUser[]> {
    return Promise.all(
        users.map(async (user) => ({
            id: user.id,
            name: user.name,
            statistics: userStatisticsOf(
                user.id,
                sources.plays.forUser(user.id),
                await sources.scores.forUser(user.id)
            ),
        }))
    );
}

/**
 * The current user's statistics, kept up to date: recomputed when the user
 * switches, an attempt is logged, or a score is saved or deleted. The
 * stand-in for lazer's UserStatisticsWatcher, without a server to ask.
 *
 * `current.changed` gives (after, before): a consumer showing what one play
 * changed (the statistics toast) checks both have the same `userId`, since a
 * user switch also changes them.
 */
export class UserStatistics {
    readonly current = new Bindable<UserStatisticsSnapshot | null>(null);
    private readonly latest = new LatestRequest();

    constructor(private readonly sources: StatisticsSources) {}

    /** Recompute now and on every change; returns the unsubscribe. */
    watch(): () => void {
        const refresh = (): void => void this.refresh();
        const unsubscribers = [
            this.sources.user.changed.add(refresh),
            this.sources.plays.changed.add(refresh),
            this.sources.scores.changed.add(refresh),
            this.sources.scores.removed.add(refresh),
            this.sources.scores.cleared.add(refresh),
        ];
        refresh();
        return () => {
            this.latest.cancel();
            for (const unsubscribe of unsubscribers) unsubscribe();
        };
    }

    /** Recompute for the current user (latest call wins; resolves once it is applied or superseded). */
    async refresh(): Promise<void> {
        const signal = this.latest.start();
        const user = this.sources.user.value;
        if (!user) {
            this.current.set(null);
            return;
        }
        try {
            const scores = await this.sources.scores.forUser(user.id);
            if (signal.aborted) return;
            this.current.set(userStatisticsOf(user.id, this.sources.plays.forUser(user.id), scores));
        } catch (error) {
            if (!signal.aborted) console.error("[statistics] computing the user's statistics failed", error);
        }
    }
}
