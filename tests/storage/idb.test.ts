import { describe, expect, it } from "vitest";
import { APP_STORES, createMemoryAppDatabase, MemoryDatabase, openDatabase } from "@/storage/idb";

type TestStores = {
    items: { key: string | number; value: string };
    tags: { key: string; value: string };
};

describe("idb memory fallback", () => {
    it("opens a memory database when IndexedDB is unavailable (node)", async () => {
        const db = await openDatabase("test", 1, APP_STORES);
        expect(db.persistent).toBe(false);
        const kv = db.store("kv");
        await kv.put(3, "a");
        expect(await kv.get("a")).toBe(3);
    });

    it("supports out-of-line keys, ordering, delete, clear", async () => {
        const db = new MemoryDatabase<TestStores>({ items: {}, tags: {} });
        const items = db.store("items");
        await items.put("b", "k2");
        await items.put("a", "k1");
        await items.put("n", 5);
        // IndexedDB key order: numbers before strings, then ascending.
        expect(await items.getAll()).toEqual(["n", "a", "b"]);
        await items.delete("k1");
        expect(await items.getAll()).toEqual(["n", "b"]);
        // 1 and '1' are different keys
        await items.put("one", 1);
        await items.put("str-one", "1");
        expect(await items.get(1)).toBe("one");
        expect(await items.get("1")).toBe("str-one");
        await items.clear();
        expect(await items.getAll()).toEqual([]);
    });

    it("assigns auto-increment in-line keys to the stored copy, like IndexedDB", async () => {
        const db = createMemoryAppDatabase();
        const first = { v: "a" };
        const second = { v: "b" };
        expect(await db.store("scores").put(first)).toBe(1);
        expect(await db.store("scores").put(second)).toBe(2);
        expect(first).toEqual({ v: "a" });
        expect(await db.store("scores").getAll()).toEqual([
            { v: "a", id: 1 },
            { v: "b", id: 2 },
        ]);
    });

    it("rejects out-of-line puts without a key", async () => {
        const db = createMemoryAppDatabase();
        await expect(db.store("kv").put("x")).rejects.toThrow(/missing key/);
    });

    it("writeTogether resolves with the work's result after every write", async () => {
        const db = new MemoryDatabase<TestStores>({ items: {}, tags: {} });
        const result = await db.writeTogether(["items", "tags"], async (transaction) => {
            await transaction.store("items").put("value", "key");
            await transaction.store("tags").put("tag", "key");
            return "done";
        });
        expect(result).toBe("done");
        expect(await db.store("items").get("key")).toBe("value");
        expect(await db.store("tags").get("key")).toBe("tag");
    });

    it("writeTogether rolls every touched store back when the work throws", async () => {
        const db = new MemoryDatabase<TestStores>({ items: {}, tags: {} });
        await db.store("items").put("before", "key");
        await expect(
            db.writeTogether(["items", "tags"], async (transaction) => {
                await transaction.store("items").put("after", "key");
                await transaction.store("tags").put("tag", "key");
                throw new Error("replay write failed");
            })
        ).rejects.toThrow(/replay write failed/);
        expect(await db.store("items").get("key")).toBe("before");
        expect(await db.store("tags").get("key")).toBeUndefined();
    });
});
