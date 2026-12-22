import { describe, expect, it } from "vitest";
import { APP_STORES, createMemoryAppDatabase, isConstraintError, MemoryDatabase, openDatabase } from "@/storage/idb";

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

    describe("indexes and insert-only add (enforced like IndexedDB)", () => {
        type IndexedStores = {
            people: { key: string; value: { id: string; nameKey: string; group?: string } };
        };
        const openPeople = () =>
            new MemoryDatabase<IndexedStores>({
                people: {
                    keyPath: "id",
                    indexes: [
                        { name: "nameKey", keyPath: "nameKey", unique: true },
                        { name: "group", keyPath: "group", unique: false },
                    ],
                },
            }).store("people");

        const rejection = async (write: Promise<unknown>): Promise<unknown> => {
            try {
                await write;
            } catch (error) {
                return error;
            }
            throw new Error("expected the write to be rejected");
        };

        it("add refuses an existing key with a ConstraintError and keeps the stored row", async () => {
            const people = openPeople();
            await people.add({ id: "a", nameKey: "kanga" });
            const error = await rejection(people.add({ id: "a", nameKey: "other" }));
            expect(isConstraintError(error)).toBe(true);
            expect(await people.get("a")).toEqual({ id: "a", nameKey: "kanga" });
        });

        it("a unique index refuses another row's value on add and on put", async () => {
            const people = openPeople();
            await people.add({ id: "a", nameKey: "kanga" });
            expect(isConstraintError(await rejection(people.add({ id: "b", nameKey: "kanga" })))).toBe(true);
            await people.add({ id: "b", nameKey: "mira" });
            expect(isConstraintError(await rejection(people.put({ id: "b", nameKey: "kanga" })))).toBe(true);
            expect(await people.get("b")).toEqual({ id: "b", nameKey: "mira" });
        });

        it("a row may keep its own unique value when it is replaced", async () => {
            const people = openPeople();
            await people.add({ id: "a", nameKey: "kanga", group: "x" });
            await people.put({ id: "a", nameKey: "kanga", group: "y" });
            expect(await people.get("a")).toEqual({ id: "a", nameKey: "kanga", group: "y" });
        });

        it("getAllFromIndex returns matching rows in key order and leaves out rows without the field", async () => {
            const people = openPeople();
            await people.add({ id: "c", nameKey: "c", group: "g" });
            await people.add({ id: "a", nameKey: "a", group: "g" });
            await people.add({ id: "b", nameKey: "b" });
            expect(await people.getAllFromIndex("group", "g")).toEqual([
                { id: "a", nameKey: "a", group: "g" },
                { id: "c", nameKey: "c", group: "g" },
            ]);
        });

        it("a constraint failure inside writeTogether rolls the whole transaction back", async () => {
            const database = new MemoryDatabase<IndexedStores>({
                people: { keyPath: "id", indexes: [{ name: "nameKey", keyPath: "nameKey", unique: true }] },
            });
            await database.store("people").add({ id: "a", nameKey: "kanga" });
            const error = await rejection(
                database.writeTogether(["people"], async (transaction) => {
                    await transaction.store("people").add({ id: "b", nameKey: "mira" });
                    await transaction.store("people").add({ id: "c", nameKey: "kanga" });
                })
            );
            expect(isConstraintError(error)).toBe(true);
            expect(await database.store("people").getAll()).toEqual([{ id: "a", nameKey: "kanga" }]);
        });
    });
});
