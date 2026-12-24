import { describe, expect, it, vi } from "vitest";
import { rankedUsersOf, type StatisticsSources, UserStatistics } from "@/app/UserStatistics";
import { Bindable } from "@/core/Bindable";
import { Signal } from "@/core/Signal";
import type { UserStatisticsSnapshot } from "@/gameplay/userStatistics";
import type { PlayEntry } from "@/storage/PlayLog";
import type { ScoreRecord } from "@/storage/ScoreStore";
import type { UserId, UserRecord } from "@/storage/users";

const KANGA: UserRecord = { id: "00000000-0000-4000-8000-000000000001", name: "Kanga", nameKey: "kanga", createdAt: 0 };
const MIRA: UserRecord = { id: "00000000-0000-4000-8000-000000000002", name: "Mira", nameKey: "mira", createdAt: 0 };

function play(userId: UserId): PlayEntry {
    return {
        userId,
        beatmapKey: "bid:1",
        title: "Blue Zenith",
        artist: "xi",
        version: "FOUR DIMENSIONS",
        date: 1_800_000_000_000,
        outcome: "passed",
        playTimeMs: 60_000,
        score: 800_000,
        accuracy: 0.95,
        count300: 90,
        count100: 8,
        count50: 2,
        countMiss: 0,
        maxCombo: 100,
        judgedObjects: 100,
        totalObjects: 100,
        mods: [],
    };
}

/** In-memory stand-ins for the play log and score store; `scoresFor` lets a test hold a lookup open. */
function sources(scoresFor: (userId: UserId) => Promise<ScoreRecord[]> = async () => []) {
    const entries: PlayEntry[] = [];
    const plays = {
        changed: new Signal<[]>(),
        forUser: (userId: UserId) => entries.filter((entry) => entry.userId === userId),
        add(entry: PlayEntry) {
            entries.push(entry);
            this.changed.emit();
        },
    };
    const scores = {
        changed: new Signal<[record: ScoreRecord]>(),
        removed: new Signal<[]>(),
        cleared: new Signal<[]>(),
        forUser: scoresFor,
    };
    const user = new Bindable<UserRecord | null>(KANGA);
    const all: StatisticsSources = { user, plays, scores };
    return { all, user, plays };
}

/** Lets pending promise callbacks (the score lookup) run. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("UserStatistics: the current user's statistics, kept up to date", () => {
    it("computes on watch and again after each logged attempt, giving (after, before)", async () => {
        const { all, plays } = sources();
        const statistics = new UserStatistics(all);
        statistics.watch();
        await settle();
        expect(statistics.current.value?.playCount).toBe(0);

        const updates: [UserStatisticsSnapshot | null, UserStatisticsSnapshot | null][] = [];
        statistics.current.changed.add((after, before) => updates.push([after, before]));
        plays.add(play(KANGA.id));
        await settle();
        expect(updates).toHaveLength(1);
        expect(updates[0]?.[1]?.playCount).toBe(0);
        expect(updates[0]?.[0]?.playCount).toBe(1);
        expect(updates[0]?.[0]?.userId).toBe(KANGA.id);
    });

    it("follows a user switch, and is null with no user", async () => {
        const { all, user, plays } = sources();
        plays.add(play(MIRA.id));
        const statistics = new UserStatistics(all);
        statistics.watch();
        user.value = MIRA;
        await settle();
        expect(statistics.current.value).toMatchObject({ userId: MIRA.id, playCount: 1 });
        user.value = null;
        await settle();
        expect(statistics.current.value).toBeNull();
    });

    it("keeps the latest user's statistics when an earlier lookup finishes last", async () => {
        let releaseKanga = (): void => undefined;
        const kangaHeld = new Promise<void>((resolve) => {
            releaseKanga = resolve;
        });
        const { all, user } = sources(async (userId) => {
            if (userId === KANGA.id) await kangaHeld;
            return [];
        });
        const statistics = new UserStatistics(all);
        statistics.watch();
        user.value = MIRA;
        await settle();
        releaseKanga();
        await settle();
        expect(statistics.current.value?.userId).toBe(MIRA.id);
    });

    it("stops updating once unwatched", async () => {
        const { all, plays } = sources();
        const statistics = new UserStatistics(all);
        const unwatch = statistics.watch();
        await settle();
        unwatch();
        const listener = vi.fn();
        statistics.current.changed.add(listener);
        plays.add(play(KANGA.id));
        await settle();
        expect(listener).not.toHaveBeenCalled();
    });
});

describe("rankedUsersOf: every local user's statistics", () => {
    it("computes each user from their own plays and scores, in the given order", async () => {
        const scoresFor = vi.fn(async (_userId: UserId): Promise<ScoreRecord[]> => []);
        const { all, plays } = sources(scoresFor);
        plays.add(play(MIRA.id));
        plays.add(play(MIRA.id));
        plays.add(play(KANGA.id));
        const ranked = await rankedUsersOf([MIRA, KANGA], all);
        expect(ranked.map((user) => [user.id, user.name, user.statistics.playCount])).toEqual([
            [MIRA.id, "Mira", 2],
            [KANGA.id, "Kanga", 1],
        ]);
        expect(scoresFor.mock.calls.map(([userId]) => userId)).toEqual([MIRA.id, KANGA.id]);
    });
});
