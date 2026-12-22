import { describe, expect, it } from "vitest";
import type { ScoreWithPerformance } from "@/gameplay/userStatistics";
import {
    bestPerformanceRows,
    historyMonths,
    mostPlayedRows,
    RECENT_WINDOW_MS,
    recentPlayRows,
} from "@/overlays/profile/profileRows";
import type { PlayEntry } from "@/storage/PlayLog";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

function play(overrides: Partial<PlayEntry> = {}): PlayEntry {
    return {
        userId: "00000000-0000-4000-8000-000000000001",
        beatmapKey: "bid:1",
        title: "Yoru ni Kakeru",
        artist: "YOASOBI",
        version: "Insane",
        date: NOW - 2 * HOUR,
        outcome: "passed",
        playTimeMs: 200_000,
        score: 900_000,
        accuracy: 0.9842,
        count300: 811,
        count100: 19,
        count50: 0,
        countMiss: 1,
        maxCombo: 1_204,
        judgedObjects: 831,
        totalObjects: 831,
        mods: [],
        ...overrides,
    };
}

describe("historyMonths: the play history's points", () => {
    it("fills the months between the first and last with zero, across a year end", () => {
        expect(
            historyMonths([
                { month: "2026-11", count: 4 },
                { month: "2027-02", count: 1 },
            ])
        ).toEqual([
            { month: "2026-11", count: 4 },
            { month: "2026-12", count: 0 },
            { month: "2027-01", count: 0 },
            { month: "2027-02", count: 1 },
        ]);
        expect(historyMonths([])).toEqual([]);
    });
});

describe("recentPlayRows: Recent plays (24h)", () => {
    it("shows a pass's grade, accuracy and pp, and how long ago", () => {
        expect(recentPlayRows([play({ grade: "S", pp: 312.4 })], NOW)).toEqual([
            { grade: "S", title: "Yoru ni Kakeru [Insane]", subtitle: "YOASOBI · 98.42% · 312pp", value: "2h ago" },
        ]);
    });

    it("gives a fail F and says how it ended; an entry logged before grades has none", () => {
        const [failed, older] = recentPlayRows(
            [play({ outcome: "failed", grade: "F" }), play({ outcome: "passed" })],
            NOW
        );
        expect(failed).toMatchObject({ grade: "F", subtitle: "YOASOBI · failed" });
        expect(older?.grade).toBeNull();
        expect(recentPlayRows([play({ outcome: "quit" })], NOW)[0]?.grade).toBe("F");
    });

    it("leaves out plays older than 24 hours", () => {
        expect(recentPlayRows([play({ date: NOW - RECENT_WINDOW_MS })], NOW)).toEqual([]);
    });
});

describe("list rows", () => {
    it("Best performance shows pp with osu-web's weight", () => {
        const score: ScoreWithPerformance = {
            beatmapKey: "bid:1",
            beatmapId: 1,
            setId: 1,
            title: "Blue Zenith",
            artist: "xi",
            version: "FOUR DIMENSIONS",
            creator: "Asphyxia",
            mods: ["HD", "DT"],
            score: 900_000,
            accuracy: 0.97,
            maxCombo: 1_000,
            count300: 990,
            count100: 10,
            count50: 0,
            countMiss: 0,
            grade: "SH",
            passed: true,
            date: NOW,
            player: "Kanga",
            userId: "00000000-0000-4000-8000-000000000001",
            pp: 296.6,
        };
        expect(bestPerformanceRows([{ score, weight: 0.95 }])).toEqual([
            {
                grade: "SH",
                title: "Blue Zenith [FOUR DIMENSIONS]",
                subtitle: "xi · 97.00% · HDDT",
                value: "297pp  ·  weighted 95%",
            },
        ]);
    });

    it("Most played counts plays", () => {
        const rows = mostPlayedRows([
            { beatmapKey: "bid:1", title: "Blue Zenith", artist: "xi", version: "FOUR DIMENSIONS", count: 1 },
        ]);
        expect(rows[0]?.value).toBe("1 play");
    });
});
