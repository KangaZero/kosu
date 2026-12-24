/**
 * Shared builders for stored records in tests: a complete score and play
 * that pass their guards, with overrides. Only required fields get a
 * default: pp, and a play's grade, appear only where a test sets them, so a
 * test that depends on them says so. Dates sit before {@link NOW}, so
 * an export's "no future dates" check accepts them.
 */
import type { LegacySource } from "@/storage/legacy";
import type { PlayEntry } from "@/storage/PlayLog";
import type { ScoreRecord } from "@/storage/ScoreStore";
import type { UserId } from "@/storage/users";

/** The clock tests pass as "now": 2026-12-22T00:00:00Z. */
export const NOW = Date.UTC(2026, 11, 22);
/** When the fixtures' records were set: 2026-12-01T00:00:00Z. */
export const PLAYED_AT = Date.UTC(2026, 11, 1);

/** An old site with nothing to migrate, so a ScoreStore under test reads no browser storage. */
export const emptyLegacySource: LegacySource = async () => ({
    ok: true,
    liked: [],
    knownVideos: [],
    history: [],
    beatmapFileNames: [],
    readBeatmapFile: async () => null,
});

/** Sequential v4-shaped user ids, so tests can predict them; `block` keeps two browsers' ids apart. */
export function userIdSequence(block = 0): () => UserId {
    let next = 0;
    return () => {
        next += 1;
        return `00000000-0000-4000-8${String(block).padStart(3, "0")}-${String(next).padStart(12, "0")}`;
    };
}

export function testScore(userId: UserId, overrides: Partial<ScoreRecord> = {}): ScoreRecord {
    return {
        beatmapKey: "bid:7",
        beatmapId: 7,
        setId: 3,
        title: "Yoru ni Kakeru",
        artist: "YOASOBI",
        version: "Insane",
        creator: "mapper",
        mods: [],
        score: 950_000,
        accuracy: 0.98,
        maxCombo: 700,
        count300: 690,
        count100: 8,
        count50: 1,
        countMiss: 1,
        grade: "S",
        passed: true,
        date: PLAYED_AT,
        player: "Kanga",
        userId,
        ...overrides,
    };
}

export function testPlay(userId: UserId, overrides: Partial<PlayEntry> = {}): PlayEntry {
    return {
        userId,
        beatmapKey: "bid:7",
        title: "Yoru ni Kakeru",
        artist: "YOASOBI",
        version: "Insane",
        date: PLAYED_AT,
        outcome: "passed",
        playTimeMs: 60_000,
        score: 950_000,
        accuracy: 0.98,
        count300: 690,
        count100: 8,
        count50: 1,
        countMiss: 1,
        maxCombo: 700,
        judgedObjects: 700,
        totalObjects: 700,
        mods: [],
        ...overrides,
    };
}
