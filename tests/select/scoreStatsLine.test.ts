import { describe, expect, it } from "vitest";
import { formatPerformance } from "@/core/format";
import { scoreStatsLine } from "@/screens/select/Leaderboard";
import type { ScoreRecord } from "@/storage/ScoreStore";

function score(overrides: Partial<ScoreRecord> = {}): ScoreRecord {
    return {
        beatmapKey: "bid:7",
        beatmapId: 7,
        setId: 3,
        title: "Yoru ni Kakeru",
        artist: "YOASOBI",
        version: "Insane",
        creator: "mapper",
        mods: [],
        score: 8_842_113,
        accuracy: 0.9842,
        maxCombo: 1_204,
        count300: 811,
        count100: 19,
        count50: 0,
        countMiss: 1,
        grade: "S",
        passed: true,
        date: 1_800_000_000_000,
        player: "Kanga",
        userId: "00000000-0000-4000-8000-000000000001",
        ...overrides,
    };
}

describe("formatPerformance", () => {
    it("shows whole points with separators", () => {
        expect(formatPerformance(312.4)).toBe("312pp");
        expect(formatPerformance(1_204.6)).toBe("1,205pp");
    });
});

describe("scoreStatsLine: a leaderboard row's stats", () => {
    it("adds the score's pp after accuracy and combo", () => {
        expect(scoreStatsLine(score({ pp: 312.4 }))).toBe("98.42%  ·  1,204x  ·  312pp");
    });

    it("shows nothing extra for a score saved before pp was", () => {
        expect(scoreStatsLine(score())).toBe("98.42%  ·  1,204x");
    });

    it("says failed instead of pp on a failed score", () => {
        expect(scoreStatsLine(score({ passed: false, pp: 50 }))).toBe("98.42%  ·  1,204x  ·  failed");
    });
});
