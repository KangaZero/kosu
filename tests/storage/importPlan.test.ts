import { describe, expect, it } from "vitest";
import { freeNameFor, latestPlaySince, matchImportedUser, missingRecords } from "@/storage/importPlan";
import { nameKeyOf, type UserId, type UserRecord } from "@/storage/users";

const KANGA_ID = "00000000-0000-4000-8000-000000000001";
const MIRA_ID = "00000000-0000-4000-8000-000000000002";
const STRANGER_ID = "00000000-0000-4000-8000-0000000000ff";

function user(id: UserId, name: string): UserRecord {
    return { id, name, nameKey: nameKeyOf(name), createdAt: 0 };
}

const LOCALS = [user(KANGA_ID, "KangaZero"), user(MIRA_ID, "Mira")];
const nobodyEmpty = (): boolean => false;

describe("matchImportedUser: the id × name check", () => {
    it("same id, same name (ignoring case): update (card A)", () => {
        expect(matchImportedUser({ id: KANGA_ID, name: "kangazero" }, LOCALS, nobodyEmpty)).toEqual({
            kind: "update",
            target: LOCALS[0],
        });
    });

    it("same id, a free name: renamed (card B)", () => {
        expect(matchImportedUser({ id: KANGA_ID, name: "Samuel" }, LOCALS, nobodyEmpty)).toEqual({
            kind: "renamed",
            target: LOCALS[0],
        });
    });

    it("same id, a name another user has: name taken, with the id's user as target (card E)", () => {
        expect(matchImportedUser({ id: KANGA_ID, name: "Mira" }, LOCALS, nobodyEmpty)).toEqual({
            kind: "name-taken",
            holder: LOCALS[1],
            target: LOCALS[0],
        });
    });

    it("an unknown id with a taken name: name taken, no target (card E)", () => {
        expect(matchImportedUser({ id: STRANGER_ID, name: "MIRA" }, LOCALS, nobodyEmpty)).toEqual({
            kind: "name-taken",
            holder: LOCALS[1],
            target: null,
        });
    });

    it("an unknown id whose name belongs to an empty user: replaced without a card", () => {
        const isEmpty = (id: UserId): boolean => id === MIRA_ID;
        expect(matchImportedUser({ id: STRANGER_ID, name: "Mira" }, LOCALS, isEmpty)).toEqual({
            kind: "replace-empty",
            holder: LOCALS[1],
        });
    });

    it("an unknown id with a free name: a new user", () => {
        expect(matchImportedUser({ id: STRANGER_ID, name: "Samuel" }, LOCALS, nobodyEmpty)).toEqual({ kind: "new" });
    });
});

describe("missingRecords: what a merge adds", () => {
    const existing = [{ beatmapKey: "bid:1", date: 10, score: 500 }];

    it("keeps only records not already held, matched by beatmap, date and score", () => {
        const incoming = [
            { beatmapKey: "bid:1", date: 10, score: 500, tag: "already held" },
            { beatmapKey: "bid:1", date: 10, score: 501, tag: "different score" },
            { beatmapKey: "bid:2", date: 10, score: 500, tag: "different map" },
        ];
        expect(missingRecords(existing, incoming).map((record) => record.tag)).toEqual([
            "different score",
            "different map",
        ]);
    });

    it("adds a record the file holds twice only once", () => {
        const twice = [
            { beatmapKey: "bid:3", date: 1, score: 1 },
            { beatmapKey: "bid:3", date: 1, score: 1 },
        ];
        expect(missingRecords([], twice)).toHaveLength(1);
    });
});

describe("freeNameFor", () => {
    it("suggests the lowest free number", () => {
        expect(freeNameFor("KangaZero", LOCALS)).toBe("KangaZero 2");
        expect(freeNameFor("KangaZero", [...LOCALS, user(STRANGER_ID, "kangazero 2")])).toBe("KangaZero 3");
    });

    it("cuts the name so it stays within 15 characters", () => {
        const long = "ABCDEFGHIJKLMNO";
        expect(freeNameFor(long, [user(STRANGER_ID, long)])).toBe("ABCDEFGHIJKLM 2");
    });
});

describe("latestPlaySince", () => {
    it("finds the newest play after the backup, or null", () => {
        expect(latestPlaySince(100, [{ date: 50 }, { date: 150 }, { date: 120 }])).toBe(150);
        expect(latestPlaySince(100, [{ date: 50 }])).toBeNull();
    });
});
