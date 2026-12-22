import { describe, expect, it } from "vitest";
import { userStatisticsOf } from "@/gameplay/userStatistics";
import { formatPerformanceDelta, performanceUpdateOf } from "@/overlays/toolbar/statisticsUpdate";
import type { ScoreRecord } from "@/storage/ScoreStore";

const KANGA = "00000000-0000-4000-8000-000000000001";
const MIRA = "00000000-0000-4000-8000-000000000002";

function scoreWithPp(performance: number, beatmapKey = "bid:1"): ScoreRecord {
    return {
        beatmapKey,
        beatmapId: 1,
        setId: 1,
        title: "Blue Zenith",
        artist: "xi",
        version: "FOUR DIMENSIONS",
        creator: "Asphyxia",
        mods: [],
        score: 900_000,
        accuracy: 0.97,
        maxCombo: 1_000,
        count300: 990,
        count100: 10,
        count50: 0,
        countMiss: 0,
        grade: "S",
        passed: true,
        date: 1_800_000_000_000,
        player: "Kanga",
        userId: KANGA,
        pp: performance,
    };
}

const statistics = (userId: string, scores: ScoreRecord[]) => userStatisticsOf(userId, [], scores);

describe("performanceUpdateOf: what the post-play toast shows", () => {
    it("gives the old and new local pp in whole points", () => {
        const before = statistics(KANGA, [scoreWithPp(100)]);
        const after = statistics(KANGA, [scoreWithPp(100), scoreWithPp(50, "bid:2")]);
        expect(performanceUpdateOf(after, before)).toEqual({
            before: Math.round(before.performance.pp),
            after: Math.round(after.performance.pp),
        });
    });

    it("shows nothing on a user switch, even when pp differs", () => {
        expect(performanceUpdateOf(statistics(MIRA, []), statistics(KANGA, [scoreWithPp(100)]))).toBeNull();
    });

    it("shows nothing when pp moves by less than a whole point, or with no snapshot", () => {
        const before = statistics(KANGA, [scoreWithPp(100)]);
        const after = statistics(KANGA, [scoreWithPp(100.2)]);
        expect(performanceUpdateOf(after, before)).toBeNull();
        expect(performanceUpdateOf(after, null)).toBeNull();
    });
});

describe("formatPerformanceDelta", () => {
    it("signs the change", () => {
        expect(formatPerformanceDelta({ before: 1_192, after: 1_204 })).toBe("+12");
        expect(formatPerformanceDelta({ before: 10, after: 7 })).toBe("-3");
    });
});
