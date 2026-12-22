import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type BusyReason, ProfileManager } from "@/app/Profile";
import { GameSettings } from "@/settings/Settings";
import { type AppDatabase, createMemoryAppDatabase } from "@/storage/idb";
import { DEFAULT_PLAYER_NAME } from "@/storage/profile";
import { avatarKeyOf, coverKeyOf, UserStore } from "@/storage/UserStore";
import type { UserId, UserRecord, UserResult } from "@/storage/users";

const CREATED_AT = 1_758_000_000_000;

function idSequence(): () => UserId {
    let next = 0;
    return () => {
        next += 1;
        return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
    };
}

function okValue<Value>(result: UserResult<Value>): Value {
    if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
    return result.value;
}

function refusalCode<Value>(result: UserResult<Value>): string {
    if (result.ok) throw new Error("expected a refusal");
    return result.error.code;
}

interface Harness {
    readonly database: AppDatabase;
    readonly settings: GameSettings;
    readonly profile: ProfileManager;
    busy: BusyReason | null;
}

/** A manager over a fresh memory database, with users already created by `names`. */
async function harness(names: readonly string[], rememberedIndex: number | null = null): Promise<Harness> {
    const database = createMemoryAppDatabase();
    const makeId = idSequence();
    const seed = new UserStore(
        async () => database,
        () => CREATED_AT,
        makeId
    );
    const created: UserRecord[] = [];
    for (const name of names) created.push(okValue(await seed.create(name)));
    const settings = new GameSettings();
    if (rememberedIndex !== null) settings.currentUserId.value = created[rememberedIndex]?.id ?? "";
    const state: { busy: BusyReason | null } = { busy: null };
    const profile = new ProfileManager(
        settings,
        new UserStore(
            async () => database,
            () => CREATED_AT,
            makeId
        ),
        () => state.busy,
        async () => database
    );
    await profile.init();
    return {
        database,
        settings,
        profile,
        get busy() {
            return state.busy;
        },
        set busy(reason) {
            state.busy = reason;
        },
    };
}

beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("ProfileManager.init", () => {
    it("picks up the user who played last", async () => {
        const { profile } = await harness(["Kanga", "Mira"], 1);
        expect(profile.current.value?.name).toBe("Mira");
        expect(profile.name.value).toBe("Mira");
    });

    it("falls back to the first user when the remembered one is gone, and remembers that", async () => {
        const { profile, settings } = await harness(["Kanga", "Mira"]);
        expect(profile.current.value?.name).toBe("Kanga");
        expect(settings.currentUserId.value).toBe(profile.currentId);
    });

    it("starts as Guest on a fresh browser", async () => {
        const { profile } = await harness([]);
        expect(profile.users.value.map((user) => user.name)).toEqual([DEFAULT_PLAYER_NAME]);
        expect(profile.name.value).toBe(DEFAULT_PLAYER_NAME);
    });

    it("plays on as an unsaved Guest when storage can't be read", async () => {
        const profile = new ProfileManager(
            new GameSettings(),
            new UserStore(() => Promise.reject(new Error("IndexedDB gone"))),
            () => null,
            () => Promise.reject(new Error("IndexedDB gone"))
        );
        await profile.init();
        expect(profile.name.value).toBe(DEFAULT_PLAYER_NAME);
        expect(profile.users.value).toHaveLength(1);
    });
});

describe("ProfileManager.switchTo", () => {
    it("re-points current, name and the remembered id", async () => {
        const { profile, settings } = await harness(["Kanga", "Mira"]);
        const mira = profile.users.value.find((user) => user.name === "Mira");
        okValue(await profile.switchTo(mira?.id ?? ""));
        expect(profile.current.value).toEqual(mira);
        expect(profile.name.value).toBe("Mira");
        expect(settings.currentUserId.value).toBe(mira?.id);
    });

    it("is refused mid-play and in the editor, and for an unknown user", async () => {
        const state = await harness(["Kanga", "Mira"]);
        const mira = state.profile.users.value.find((user) => user.name === "Mira");
        state.busy = "gameplay";
        expect(await state.profile.switchTo(mira?.id ?? "")).toEqual({
            ok: false,
            error: { code: "busy", reason: "gameplay" },
        });
        state.busy = "editor";
        expect(refusalCode(await state.profile.switchTo(mira?.id ?? ""))).toBe("busy");
        state.busy = null;
        expect(refusalCode(await state.profile.switchTo("99999999-9999-4999-8999-999999999999"))).toBe("not-found");
        expect(state.profile.name.value).toBe("Kanga");
    });
});

describe("ProfileManager.rename and remove", () => {
    it("rename updates the current user's name everywhere it is bound", async () => {
        const { profile } = await harness(["Kanga"]);
        okValue(await profile.rename("Samuel"));
        expect(profile.name.value).toBe("Samuel");
        expect(profile.current.value?.name).toBe("Samuel");
        expect(profile.nameOf(profile.currentId)).toBe("Samuel");
    });

    it("removing the current user switches to the next one and announces the removal", async () => {
        const { profile } = await harness(["Kanga", "Mira"]);
        const kangaId = profile.currentId;
        const removed: UserId[] = [];
        profile.userRemoved.add((id) => removed.push(id));
        okValue(await profile.remove(kangaId));
        expect(profile.name.value).toBe("Mira");
        expect(removed).toEqual([kangaId]);
        expect(profile.nameOf(kangaId)).toBeNull();
    });

    it("removing the last user leaves a Guest to play as", async () => {
        const { profile } = await harness(["Kanga"]);
        okValue(await profile.remove(profile.currentId));
        expect(profile.name.value).toBe(DEFAULT_PLAYER_NAME);
        expect(profile.users.value).toHaveLength(1);
    });

    it("won't remove the current user mid-play, but may remove someone else", async () => {
        const state = await harness(["Kanga", "Mira"]);
        const mira = state.profile.users.value.find((user) => user.name === "Mira");
        state.busy = "gameplay";
        expect(refusalCode(await state.profile.remove(state.profile.currentId))).toBe("busy");
        okValue(await state.profile.remove(mira?.id ?? ""));
    });
});

describe("unreadable pictures", () => {
    it("reports a stored picture that isn't an image once, and keeps it", async () => {
        const { profile, database } = await harness(["Kanga", "Mira"]);
        const mira = profile.users.value.find((user) => user.name === "Mira");
        const miraId = mira?.id ?? "";
        await database.store("kv").put("not a blob", avatarKeyOf(miraId));
        const reports: string[] = [];
        profile.pictureUnreadable.add((user, kind) => reports.push(`${user.name}:${kind}`));
        await vi.waitFor(() => {
            profile.avatarOf(miraId);
            expect(reports).toEqual(["Mira:avatar"]);
        });
        expect(profile.avatarOf(miraId).value).toBeNull();
        expect(await database.store("kv").get(avatarKeyOf(miraId))).toBe("not a blob");
    });

    it("reports an image blob that can't be decoded (the default picture shows)", async () => {
        const { profile, database } = await harness(["Kanga", "Mira"]);
        const mira = profile.users.value.find((user) => user.name === "Mira");
        const miraId = mira?.id ?? "";
        await database.store("kv").put(new Blob(["garbage"], { type: "image/png" }), coverKeyOf(miraId));
        const reports: string[] = [];
        profile.pictureUnreadable.add((user, kind) => reports.push(`${user.name}:${kind}`));
        await profile.switchTo(miraId);
        await vi.waitFor(() => expect(reports).toEqual(["Mira:cover"]));
        expect(profile.cover.value).toBeNull();
    });

    it("says nothing when no picture is stored", async () => {
        const { profile } = await harness(["Kanga"]);
        const reports: string[] = [];
        profile.pictureUnreadable.add((user, kind) => reports.push(`${user.name}:${kind}`));
        profile.avatarOf(profile.currentId);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(reports).toEqual([]);
    });
});
