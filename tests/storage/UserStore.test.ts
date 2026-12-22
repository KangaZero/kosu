import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { type AppDatabase, createMemoryAppDatabase } from "@/storage/idb";
import { DEFAULT_PLAYER_NAME } from "@/storage/profile";
import { avatarKeyOf, coverKeyOf, UserStore } from "@/storage/UserStore";
import { MAX_USERS, nameKeyOf, type UserId, type UserResult } from "@/storage/users";

const CREATED_AT = 1_758_000_000_000;

/** Sequential v4-shaped ids, so tests can predict them. */
function idSequence(): () => UserId {
    let next = 0;
    return () => {
        next += 1;
        return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
    };
}

function storeOn(database: AppDatabase, makeId: () => UserId = idSequence()): UserStore {
    return new UserStore(
        async () => database,
        () => CREATED_AT,
        makeId
    );
}

function okValue<Value>(result: UserResult<Value>): Value {
    if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
    return result.value;
}

function refusalCode<Value>(result: UserResult<Value>): string {
    if (result.ok) throw new Error("expected a refusal");
    return result.error.code;
}

let warnSpy: MockInstance<typeof console.warn>;
let errorSpy: MockInstance<typeof console.error>;

beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("UserStore.load", () => {
    it("creates Guest when there are no users, so there is always someone to play as", async () => {
        const users = okValue(await storeOn(createMemoryAppDatabase()).load());
        expect(users.map((user) => user.name)).toEqual([DEFAULT_PLAYER_NAME]);
    });

    it("skips a corrupt row, logs it as an error, and leaves it stored", async () => {
        const database = createMemoryAppDatabase();
        const corrupt = { id: "not-a-uuid", name: "Broken" };
        await database.store("users").put(corrupt);
        const store = storeOn(database);
        await store.create("Kanga");
        const reloaded = storeOn(database);
        const users = okValue(await reloaded.load());
        expect(users.map((user) => user.name)).toEqual(["Kanga"]);
        expect(errorSpy).toHaveBeenCalledWith("[users] load failed: corrupt-record", {
            code: "corrupt-record",
            key: "not-a-uuid",
        });
        expect(await database.store("users").get("not-a-uuid")).toEqual(corrupt);
    });

    it("reports a storage failure instead of throwing", async () => {
        const store = new UserStore(() => Promise.reject(new Error("IndexedDB gone")));
        expect(refusalCode(await store.load())).toBe("storage-failed");
        expect(errorSpy).toHaveBeenCalledOnce();
    });
});

describe("UserStore.create", () => {
    it("stores a validated, trimmed name with its nameKey", async () => {
        const database = createMemoryAppDatabase();
        const user = okValue(await storeOn(database).create("  KangaZero  "));
        expect(user).toMatchObject({ name: "KangaZero", nameKey: "kangazero", createdAt: CREATED_AT });
        expect(await database.store("users").get(user.id)).toEqual(user);
    });

    it("refuses an invalid name with the validator's message, logged as a warning", async () => {
        const result = await storeOn(createMemoryAppDatabase()).create("   ");
        expect(result).toEqual({ ok: false, error: { code: "invalid-name", message: "Your name cannot be empty." } });
        expect(warnSpy).toHaveBeenCalledOnce();
        expect(errorSpy).not.toHaveBeenCalled();
    });

    it("refuses a name another user has, ignoring case and full-width forms", async () => {
        const store = storeOn(createMemoryAppDatabase());
        const kanga = okValue(await store.create("KangaZero"));
        expect(await store.create("kangazero")).toEqual({
            ok: false,
            error: { code: "name-taken", name: "kangazero", takenBy: kanga.id },
        });
        expect(refusalCode(await store.create("ＫａｎｇａＺｅｒｏ"))).toBe("name-taken");
    });

    it(`refuses a user past MAX_USERS (${MAX_USERS})`, async () => {
        const store = storeOn(createMemoryAppDatabase());
        for (let index = 0; index < MAX_USERS; index++) okValue(await store.create(`Player ${index}`));
        expect(await store.create("One too many")).toEqual({
            ok: false,
            error: { code: "too-many-users", limit: MAX_USERS },
        });
        expect(store.all).toHaveLength(MAX_USERS);
    });

    it("refuses an id that already exists (the database's insert-only add)", async () => {
        const database = createMemoryAppDatabase();
        const sameId = () => "11111111-1111-4111-8111-111111111111";
        okValue(await storeOn(database, sameId).create("First"));
        const result = await storeOn(database, sameId).create("Second");
        expect(result).toEqual({ ok: false, error: { code: "id-taken", id: sameId() } });
    });

    it("lets exactly one of two tabs create the same name at once (the unique index decides)", async () => {
        const database = createMemoryAppDatabase();
        const firstTab = storeOn(database, idSequence());
        const secondTab = new UserStore(
            async () => database,
            () => CREATED_AT,
            () => "22222222-2222-4222-8222-222222222222"
        );
        const results = await Promise.all([firstTab.create("Kanga"), secondTab.create("kanga")]);
        const winners = results.filter((result) => result.ok);
        const losers = results.filter((result) => !result.ok);
        expect(winners).toHaveLength(1);
        expect(losers.map(refusalCode)).toEqual(["name-taken"]);
        expect(await database.store("users").getAll()).toHaveLength(1);
    });
});

describe("UserStore.rename", () => {
    it("renames and updates the nameKey", async () => {
        const store = storeOn(createMemoryAppDatabase());
        const user = okValue(await store.create("Kanga"));
        expect(okValue(await store.rename(user.id, "Samuel"))).toMatchObject({ name: "Samuel", nameKey: "samuel" });
    });

    it("allows changing only the case of your own name", async () => {
        const store = storeOn(createMemoryAppDatabase());
        const user = okValue(await store.create("kanga"));
        expect(okValue(await store.rename(user.id, "KANGA")).name).toBe("KANGA");
    });

    it("treats the same name as a no-op that succeeds", async () => {
        const store = storeOn(createMemoryAppDatabase());
        const user = okValue(await store.create("Kanga"));
        expect(okValue(await store.rename(user.id, " Kanga "))).toBe(user);
        expect(warnSpy).not.toHaveBeenCalled();
    });

    it("refuses another user's name, an unknown user and an invalid name", async () => {
        const store = storeOn(createMemoryAppDatabase());
        const kanga = okValue(await store.create("Kanga"));
        const mira = okValue(await store.create("Mira"));
        expect(refusalCode(await store.rename(mira.id, "KANGA"))).toBe("name-taken");
        expect(refusalCode(await store.rename("33333333-3333-4333-8333-333333333333", "Other"))).toBe("not-found");
        expect(refusalCode(await store.rename(kanga.id, ""))).toBe("invalid-name");
        expect(warnSpy).toHaveBeenCalledTimes(3);
    });

    it("maps another tab taking the name first to name-taken", async () => {
        const database = createMemoryAppDatabase();
        const firstTab = storeOn(database, idSequence());
        const kanga = okValue(await firstTab.create("Kanga"));
        const secondTab = storeOn(database, () => "44444444-4444-4444-8444-444444444444");
        await secondTab.load();
        okValue(await secondTab.create("Mira"));
        // The first tab hasn't seen Mira, so only the database can refuse this.
        const result = await firstTab.rename(kanga.id, "mira");
        expect(result).toEqual({
            ok: false,
            error: { code: "name-taken", name: "mira", takenBy: "44444444-4444-4444-8444-444444444444" },
        });
    });
});

describe("UserStore.remove", () => {
    async function seededStore() {
        const database = createMemoryAppDatabase();
        const store = storeOn(database);
        const kanga = okValue(await store.create("Kanga"));
        const mira = okValue(await store.create("Mira"));
        for (const owner of [kanga, mira]) {
            const scoreId = await database.store("scores").put({ userId: owner.id, score: 1 });
            await database.store("replays").put(new Uint8Array([1]), scoreId);
            await database.store("plays").put({ userId: owner.id, playTime: 1 });
            await database.store("kv").put(new Blob(["a"]), avatarKeyOf(owner.id));
            await database.store("kv").put(new Blob(["c"]), coverKeyOf(owner.id));
        }
        return { database, store, kanga, mira };
    }

    it("deletes the user and everything that is theirs, and nothing of anyone else's", async () => {
        const { database, store, kanga, mira } = await seededStore();
        expect(okValue(await store.remove(kanga.id))).toEqual({ removed: kanga, replacement: null });
        expect(store.all).toEqual([mira]);
        expect(await database.store("users").get(kanga.id)).toBeUndefined();
        expect(await database.store("scores").getAll()).toEqual([{ userId: mira.id, score: 1, id: 2 }]);
        expect(await database.store("replays").get(1)).toBeUndefined();
        expect(await database.store("replays").get(2)).toEqual(new Uint8Array([1]));
        expect(await database.store("plays").getAll()).toEqual([{ userId: mira.id, playTime: 1, id: 2 }]);
        expect(await database.store("kv").get(avatarKeyOf(kanga.id))).toBeUndefined();
        expect(await database.store("kv").get(coverKeyOf(kanga.id))).toBeUndefined();
        expect(await database.store("kv").get(avatarKeyOf(mira.id))).toBeInstanceOf(Blob);
    });

    it("replaces the last user with Guest in the same transaction", async () => {
        const database = createMemoryAppDatabase();
        const store = storeOn(database);
        const only = okValue(await store.create("Kanga"));
        const { replacement } = okValue(await store.remove(only.id));
        expect(replacement).toMatchObject({ name: DEFAULT_PLAYER_NAME, nameKey: nameKeyOf(DEFAULT_PLAYER_NAME) });
        expect(store.all).toEqual([replacement]);
        expect(await database.store("users").getAll()).toEqual([replacement]);
    });

    it("refuses an unknown user", async () => {
        const store = storeOn(createMemoryAppDatabase());
        expect(refusalCode(await store.remove("55555555-5555-4555-8555-555555555555"))).toBe("not-found");
    });

    it("changes nothing when the transaction fails, and logs the failure as an error", async () => {
        const { database, store, kanga } = await seededStore();
        vi.spyOn(database, "writeTogether").mockRejectedValueOnce(new Error("disk full"));
        expect(refusalCode(await store.remove(kanga.id))).toBe("storage-failed");
        expect(store.byId(kanga.id)).toEqual(kanga);
        expect(errorSpy).toHaveBeenCalledWith("[users] remove failed: storage-failed", expect.anything());
    });
});
