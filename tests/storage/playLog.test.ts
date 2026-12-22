import { describe, expect, it, vi } from "vitest";
import { createMemoryAppDatabase } from "@/storage/idb";
import { isPlayEntry, type PlayEntry, PlayLog, seededPlayOf } from "@/storage/PlayLog";
import type { ScoreRecord } from "@/storage/ScoreStore";

const KANGA = "00000000-0000-4000-8000-000000000001";
const MIRA = "00000000-0000-4000-8000-000000000002";

function play(overrides: Partial<PlayEntry> = {}): PlayEntry {
    return {
        userId: KANGA,
        beatmapKey: "bid:1",
        title: "Blue Zenith",
        artist: "xi",
        version: "FOUR DIMENSIONS",
        date: 1_800_000_000_000,
        outcome: "failed",
        playTimeMs: 42_000,
        score: 312_000,
        accuracy: 0.91,
        count300: 300,
        count100: 40,
        count50: 5,
        countMiss: 12,
        maxCombo: 180,
        judgedObjects: 357,
        totalObjects: 1_200,
        mods: ["HD"],
        ...overrides,
    };
}

function score(overrides: Partial<ScoreRecord> = {}): ScoreRecord {
    return {
        beatmapKey: "bid:7",
        beatmapId: 7,
        setId: 3,
        title: "Yoru ni Kakeru",
        artist: "YOASOBI",
        version: "Insane",
        creator: "mapper",
        mods: ["DT"],
        score: 950_000,
        accuracy: 0.98,
        maxCombo: 700,
        count300: 690,
        count100: 8,
        count50: 1,
        countMiss: 1,
        grade: "S",
        passed: true,
        date: 1_790_000_000_000,
        player: "Kanga",
        userId: KANGA,
        ...overrides,
    };
}

describe("PlayLog: every attempt, per user", () => {
    it("stores an attempt, assigns an id, and keeps it across a reload", async () => {
        const database = createMemoryAppDatabase();
        const log = new PlayLog(database);
        const saved = await log.add(play());
        expect(saved.id).toBeTypeOf("number");
        const reloaded = new PlayLog(database);
        await reloaded.init();
        expect(reloaded.forUser(KANGA)).toEqual([saved]);
        expect(reloaded.forUser(MIRA)).toEqual([]);
    });

    it("refuses an entry without a user, and stores nothing", async () => {
        const database = createMemoryAppDatabase();
        const log = new PlayLog(database);
        const error = vi.spyOn(console, "error").mockImplementation(() => {});
        await expect(log.add(play({ userId: "" }))).rejects.toThrow("play entry is incomplete");
        expect(await database.store("plays").getAll()).toEqual([]);
        expect(error).toHaveBeenCalledOnce();
        error.mockRestore();
    });

    it("skips stored rows that fail the guard (no userId, unknown outcome) on load", async () => {
        const database = createMemoryAppDatabase();
        await database.store("plays").put({ ...play(), userId: undefined });
        await database.store("plays").put({ ...play(), outcome: "abandoned" });
        await database.store("plays").put(play());
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const log = new PlayLog(database);
        await log.init();
        expect(log.forUser(KANGA)).toHaveLength(1);
        expect(warn).toHaveBeenCalledWith("[plays] skipping 2 saved plays with missing fields");
        warn.mockRestore();
    });

    it("seeds a user without attempts from their passed scores, once", async () => {
        const log = new PlayLog(createMemoryAppDatabase());
        const scores = [score(), score({ passed: false }), score({ userId: MIRA })];
        expect(await log.seedFromScores(KANGA, scores)).toBe(1);
        expect(await log.seedFromScores(KANGA, scores)).toBe(0);
        const [seeded] = log.forUser(KANGA);
        expect(seeded).toMatchObject({ outcome: "passed", seeded: true, playTimeMs: 0, judgedObjects: 700 });
    });

    it("never seeds a user who already has an attempt", async () => {
        const log = new PlayLog(createMemoryAppDatabase());
        await log.add(play());
        expect(await log.seedFromScores(KANGA, [score()])).toBe(0);
    });

    it("a seeded entry passes its own guard", () => {
        expect(isPlayEntry(seededPlayOf(score()))).toBe(true);
    });

    it("a seeded entry keeps the score's grade and pp", () => {
        expect(seededPlayOf(score({ grade: "SH", pp: 250 }))).toMatchObject({ grade: "SH", pp: 250 });
        expect(seededPlayOf(score()).pp).toBeUndefined();
    });

    it("the guard accepts entries without a grade or pp (logged before they were kept), not a bad one", () => {
        expect(isPlayEntry(play())).toBe(true);
        expect(isPlayEntry(play({ grade: "F" }))).toBe(true);
        expect(isPlayEntry({ ...play(), grade: "Z" })).toBe(false);
        expect(isPlayEntry({ ...play(), pp: "300" })).toBe(false);
    });

    it("signals each change, and forgets a removed user or everything", async () => {
        const log = new PlayLog(createMemoryAppDatabase());
        const changed = vi.fn();
        log.changed.add(changed);
        await log.add(play());
        await log.add(play({ userId: MIRA }));
        log.removeUser(MIRA);
        expect(log.forUser(MIRA)).toEqual([]);
        expect(log.forUser(KANGA)).toHaveLength(1);
        log.forgetAll();
        expect(log.forUser(KANGA)).toEqual([]);
        expect(changed).toHaveBeenCalledTimes(4);
    });
});
