import { describe, expect, it } from "vitest";
import { type AttemptScore, attemptEntryOf, isRecordableAttempt } from "@/gameplay/attemptRecording";
import type { ModAcronym } from "@/gameplay/mods";
import { isPlayEntry } from "@/storage/PlayLog";
import { beatmapKeyOf } from "@/storage/ScoreStore";

const KANGA = "00000000-0000-4000-8000-000000000001";

function liveScore(overrides: Partial<AttemptScore> = {}): AttemptScore {
    const counts = { count300: 120, count100: 10, count50: 2, countMiss: 3, ...overrides };
    return {
        score: 254_000,
        accuracy: 0.93,
        maxCombo: 88,
        // The processor's rank rules, reduced to what the entry needs: F when failed, silver with HD / FL.
        grade: (silver: boolean, failed = false) => (failed ? "F" : silver ? "SH" : "S"),
        judgedCount: counts.count300 + counts.count100 + counts.count50 + counts.countMiss,
        ...counts,
        ...overrides,
    };
}

describe("attempt recording (lazer SubmittingPlayer's pass / fail / quit submission)", () => {
    it("skips an attempt without a hit, or with a zero score (a retry before the first hit)", () => {
        expect(isRecordableAttempt(liveScore({ count300: 0, count100: 0, count50: 0, countMiss: 4 }))).toBe(false);
        expect(isRecordableAttempt(liveScore({ score: 0 }))).toBe(false);
        expect(isRecordableAttempt(liveScore({ count300: 0, count100: 0, count50: 1 }))).toBe(true);
    });

    it("builds an entry the play log accepts, keyed like the score store", () => {
        const set = { onlineSetId: 39804, title: "Blue Zenith", artist: "xi" };
        const difficulty = { beatmapId: 658127, version: "FOUR DIMENSIONS" };
        const entry = attemptEntryOf({
            set,
            difficulty,
            beatmap: { hitObjects: new Array(1_000) },
            mods: new Set<ModAcronym>(["HD", "DT"]),
            score: liveScore(),
            userId: KANGA,
            outcome: "quit",
            playTimeMs: 61_500,
            date: 1_800_000_000_000,
            pp: null,
        });
        expect(isPlayEntry(entry)).toBe(true);
        expect(entry.beatmapKey).toBe(
            beatmapKeyOf({ beatmapId: 658127, title: "Blue Zenith", version: "FOUR DIMENSIONS", setId: 39804 })
        );
        expect(entry).toMatchObject({
            outcome: "quit",
            playTimeMs: 61_500,
            judgedObjects: 135,
            totalObjects: 1_000,
            // Canonical order, as saved scores store them.
            mods: ["DT", "HD"],
        });
    });

    it("a local map without online ids still gets a key", () => {
        const entry = attemptEntryOf({
            set: { onlineSetId: null, title: "Local Song", artist: "me" },
            difficulty: { beatmapId: 0, version: "Hard" },
            beatmap: { hitObjects: [] },
            mods: new Set<ModAcronym>(),
            score: liveScore(),
            userId: KANGA,
            outcome: "failed",
            playTimeMs: 1,
            date: 1,
            pp: null,
        });
        expect(entry.beatmapKey).toBe("t:0|local song|hard");
    });

    it("keeps a pass's grade (silver with HD) and pp, and gives a quit F and no pp", () => {
        const attempt = {
            set: { onlineSetId: 1, title: "Blue Zenith", artist: "xi" },
            difficulty: { beatmapId: 2, version: "FOUR DIMENSIONS" },
            beatmap: { hitObjects: new Array(135) },
            mods: new Set<ModAcronym>(["HD"]),
            score: liveScore(),
            userId: KANGA,
            playTimeMs: 90_000,
            date: 1_800_000_000_000,
            pp: 312.4,
        };
        const passed = attemptEntryOf({ ...attempt, outcome: "passed" });
        expect(passed).toMatchObject({ grade: "SH", pp: 312.4 });
        expect(isPlayEntry(passed)).toBe(true);
        const quit = attemptEntryOf({ ...attempt, outcome: "quit" });
        expect(quit.grade).toBe("F");
        expect(quit.pp).toBeUndefined();
    });
});
