import { describe, expect, it, vi } from "vitest";
import { elementAt } from "@/core/typeHelpers";
import { APP_STORES, type AppStores, createMemoryAppDatabase, MemoryDatabase } from "@/storage/idb";
import type { LegacyData, LegacyHistoryEntry } from "@/storage/legacy";
import { beatmapKeyOf, migrateHistoryEntry, type ScoreRecord, ScoreStore } from "@/storage/ScoreStore";

const KANGA = "00000000-0000-4000-8000-000000000001";
const MIRA = "00000000-0000-4000-8000-000000000002";
/** The ScoreStore owner seam: who the old site's history goes to. */
const ownedByKanga = async () => KANGA;

function legacyWith(history: LegacyHistoryEntry[]): () => Promise<LegacyData> {
    return async () => ({
        ok: true,
        liked: [],
        knownVideos: [],
        history,
        beatmapFileNames: [],
        readBeatmapFile: async () => null,
    });
}

/** A memory database whose multi-store writes always fail (a full quota, say). */
class FailingWritesDatabase extends MemoryDatabase<AppStores> {
    override async writeTogether(): Promise<never> {
        throw new Error("QuotaExceededError");
    }
}

/** The most recent plays, newest first. */
async function recentScores(store: ScoreStore, limit: number): Promise<ScoreRecord[]> {
    return (await store.all()).toSorted((first, second) => second.date - first.date).slice(0, limit);
}

function record(over: Partial<ScoreRecord> = {}): ScoreRecord {
    return {
        beatmapKey: "bid:1",
        beatmapId: 1,
        setId: 10,
        title: "T",
        artist: "A",
        version: "Hard",
        creator: "M",
        mods: [],
        score: 1000,
        accuracy: 0.9,
        maxCombo: 100,
        count300: 90,
        count100: 10,
        count50: 0,
        countMiss: 0,
        grade: "A",
        passed: true,
        date: 1,
        player: "Guest",
        userId: KANGA,
        ...over,
    };
}

describe("beatmapKeyOf", () => {
    it("prefers the online id and falls back to set/title/version", () => {
        expect(beatmapKeyOf({ beatmapId: 75, title: "X", version: "Y", setId: 1 })).toBe("bid:75");
        expect(beatmapKeyOf({ beatmapId: 0, title: "Disco", version: "Normal", setId: 1 })).toBe("t:1|disco|normal");
        expect(beatmapKeyOf({ beatmapId: -1, title: "A", version: "B", setId: -1 })).toBe("t:0|a|b");
    });
});

describe("legacy history migration", () => {
    it("maps the old summary row format", () => {
        const rec = migrateHistoryEntry(
            {
                sid: "12",
                bid: 34,
                title: "Song",
                version: "Insane",
                mods: "HD+HR+RL",
                grade: "SS",
                score: "1234567",
                combo: "321",
                acc: "98.50%",
                time: 1700000000000,
            },
            KANGA
        )!;
        expect(rec.beatmapKey).toBe("bid:34");
        expect(rec.setId).toBe(12);
        expect(rec.grade).toBe("X");
        expect(rec.passed).toBe(true);
        expect(rec.score).toBe(1234567);
        expect(rec.maxCombo).toBe(321);
        expect(rec.accuracy).toBeCloseTo(0.985, 6);
        // RL (old Relax label) becomes RX; display order canonical
        expect(rec.mods).toEqual(["HR", "HD", "RX"]);
        expect(rec.legacy).toBe(true);
        expect(rec.count300 + rec.count100 + rec.count50 + rec.countMiss).toBe(0);
        expect(rec.date).toBe(1700000000000);
    });

    it("marks failed plays and tolerates junk", () => {
        expect(migrateHistoryEntry({ title: "x", grade: "F" }, KANGA)!.passed).toBe(false);
        expect(migrateHistoryEntry({ title: "x", grade: "??" }, KANGA)!.grade).toBe("D");
        expect(migrateHistoryEntry({}, KANGA)).toBeNull();
        const r = migrateHistoryEntry({ title: "x", acc: "nope", score: "bad" }, KANGA)!;
        expect(r.accuracy).toBe(0);
        expect(r.score).toBe(0);
    });
});

describe("ScoreStore", () => {
    it("migrates legacy history exactly once", async () => {
        const db = createMemoryAppDatabase();
        const source = legacyWith([
            { bid: 1, title: "A", version: "N", score: "10", grade: "A", time: 5 },
            { bid: 2, title: "B", version: "H", score: "20", grade: "S", time: 6 },
        ]);
        const s1 = new ScoreStore(db, ownedByKanga, { legacy: source });
        await s1.init();
        expect(await s1.all()).toHaveLength(2);
        const s2 = new ScoreStore(db, ownedByKanga, { legacy: source });
        await s2.init();
        expect(await s2.all()).toHaveLength(2);
    });

    it("adds records with ids, queries by beatmap best-first, and lists recent", async () => {
        const store = new ScoreStore(createMemoryAppDatabase(), ownedByKanga, { legacy: legacyWith([]) });
        const changed: ScoreRecord[] = [];
        store.changed.add((r) => changed.push(r));
        const a = await store.add(record({ score: 500, date: 10 }), undefined);
        await store.add(record({ score: 900, date: 20, passed: false, grade: "F" }), undefined);
        await store.add(record({ score: 700, date: 30 }), undefined);
        await store.add(record({ beatmapKey: "bid:2", beatmapId: 2, score: 1, date: 40 }), undefined);
        expect(a.id).toBeTypeOf("number");
        expect(changed).toHaveLength(4);
        expect((await store.forBeatmap("bid:1")).map((r) => r.score)).toEqual([900, 700, 500]);
        // best prefers a passed play
        expect((await store.best("bid:1"))!.score).toBe(700);
        expect(await store.best("bid:404")).toBeNull();
        expect((await recentScores(store, 2)).map((r) => r.date)).toEqual([40, 30]);
        await store.delete(a.id!);
        expect((await store.forBeatmap("bid:1")).map((r) => r.score)).toEqual([900, 700]);
    });

    it("records customised mod settings (only valid ones of its mods)", async () => {
        const store = new ScoreStore(createMemoryAppDatabase(), ownedByKanga, { legacy: legacyWith([]) });
        const saved = await store.add(
            record({
                mods: ["DT", "FL"],
                modSettings: { DT: { speedChange: 1.3 }, FL: { sizeMultiplier: 1 }, HT: { speedChange: 0.6 } },
            }),
            undefined
        );
        expect(saved.modSettings).toEqual({ DT: { speedChange: 1.3 } });
        expect(elementAt(await store.forBeatmap("bid:1"), 0).modSettings).toEqual({ DT: { speedChange: 1.3 } });
        const plain = await store.add(record({ mods: ["HD"] }), undefined);
        expect(plain.modSettings).toBeUndefined();
    });

    it("does not alias the caller record", async () => {
        const store = new ScoreStore(createMemoryAppDatabase(), ownedByKanga, { legacy: legacyWith([]) });
        const input = record({ mods: ["HD"] });
        const saved = await store.add(input, undefined);
        input.mods.push("HR");
        expect(saved.mods).toEqual(["HD"]);
        expect(input.id).toBeUndefined();
    });
});

describe("ScoreStore persistence", () => {
    it("skips stored rows that are not whole scores", async () => {
        const database = createMemoryAppDatabase();
        await database.store("scores").put({ beatmapKey: "bid:1", score: "lots" });
        await database.store("scores").put(record({ score: 321 }));
        const store = new ScoreStore(database, ownedByKanga, { legacy: legacyWith([]) });
        expect((await store.all()).map((score) => score.score)).toEqual([321]);
    });

    it("keeps a score whose save failed for the session, without an id or replay flag", async () => {
        const store = new ScoreStore(new FailingWritesDatabase(APP_STORES), ownedByKanga, { legacy: legacyWith([]) });
        const saved = await store.add(record(), new Uint8Array([1]));
        expect(saved.id).toBeUndefined();
        expect(saved.hasReplay).toBeUndefined();
        expect(await store.all()).toHaveLength(1);
    });
});

describe("ScoreStore replays", () => {
    it("stores a replay beside its score, outside the in-memory records", async () => {
        const db = createMemoryAppDatabase();
        const store = new ScoreStore(db, ownedByKanga, { legacy: legacyWith([]) });
        const bytes = new Uint8Array([1, 2, 3, 4]);
        const withReplay = await store.add(record({ mechanics: "stable" }), bytes);
        const without = await store.add(record({ score: 5 }), undefined);
        expect(withReplay.hasReplay).toBe(true);
        expect(withReplay.mechanics).toBe("stable");
        expect(without.hasReplay).toBeUndefined();
        expect(await store.replay(withReplay.id!)).toEqual(bytes);
        expect(await store.replay(without.id!)).toBeNull();
        // Reloaded from the database, the flag survives.
        const again = new ScoreStore(db, ownedByKanga, { legacy: legacyWith([]) });
        expect((await again.all()).find((r) => r.id === withReplay.id)?.hasReplay).toBe(true);
        await store.delete(withReplay.id!);
        expect(await store.replay(withReplay.id!)).toBeNull();
    });
});

describe("ScoreStore users", () => {
    it("gives the old site's history to the owner", async () => {
        const store = new ScoreStore(createMemoryAppDatabase(), ownedByKanga, {
            legacy: legacyWith([{ bid: 1, title: "A", version: "N", score: "10", grade: "A", time: 5 }]),
        });
        expect((await store.all()).map((score) => score.userId)).toEqual([KANGA]);
    });

    it("refuses a record without a userId and stores nothing", async () => {
        const database = createMemoryAppDatabase();
        const store = new ScoreStore(database, ownedByKanga, { legacy: legacyWith([]) });
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const { userId: _dropped, ...withoutUser } = record();
        await expect(store.add({ ...withoutUser, userId: "" }, undefined)).rejects.toThrow(/incomplete/);
        expect(logged).toHaveBeenCalledOnce();
        expect(await store.all()).toEqual([]);
        expect(await database.store("scores").getAll()).toEqual([]);
        logged.mockRestore();
    });

    it("skips stored rows without a userId (scores saved before users existed)", async () => {
        const database = createMemoryAppDatabase();
        const { userId: _dropped, ...withoutUser } = record({ score: 111 });
        await database.store("scores").put(withoutUser);
        await database.store("scores").put(record({ score: 222 }));
        const store = new ScoreStore(database, ownedByKanga, { legacy: legacyWith([]) });
        const logged = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        expect((await store.all()).map((score) => score.score)).toEqual([222]);
        logged.mockRestore();
    });

    it("keeps each user's top grade apart, and shows everyone on a beatmap's board", async () => {
        const store = new ScoreStore(createMemoryAppDatabase(), ownedByKanga, { legacy: legacyWith([]) });
        await store.add(record({ score: 900, grade: "S" }), undefined);
        await store.add(record({ score: 500, grade: "B", userId: MIRA }), undefined);
        expect(store.topGrade("bid:1", KANGA)).toBe("S");
        expect(store.topGrade("bid:1", MIRA)).toBe("B");
        expect((await store.forBeatmap("bid:1")).map((score) => score.userId)).toEqual([KANGA, MIRA]);
        expect((await store.forUser(MIRA)).map((score) => score.score)).toEqual([500]);
    });

    it("removeUser forgets only that user's scores and says so", async () => {
        const store = new ScoreStore(createMemoryAppDatabase(), ownedByKanga, { legacy: legacyWith([]) });
        await store.add(record({ score: 900, grade: "S" }), undefined);
        await store.add(record({ score: 500, grade: "B", userId: MIRA }), undefined);
        let removals = 0;
        store.removed.add(() => removals++);
        store.removeUser(MIRA);
        expect((await store.all()).map((score) => score.userId)).toEqual([KANGA]);
        expect(store.topGrade("bid:1", MIRA)).toBeNull();
        expect(removals).toBe(1);
    });

    it("clear empties scores, replays and the play log", async () => {
        const database = createMemoryAppDatabase();
        const store = new ScoreStore(database, ownedByKanga, { legacy: legacyWith([]) });
        await store.add(record(), new Uint8Array([1]));
        await database.store("plays").put({ userId: KANGA, playTime: 1 });
        const cleared = vi.fn();
        store.cleared.add(cleared);
        await store.clear();
        expect(cleared).toHaveBeenCalledOnce();
        expect(await database.store("scores").getAll()).toEqual([]);
        expect(await database.store("replays").getAll()).toEqual([]);
        expect(await database.store("plays").getAll()).toEqual([]);
    });
});
