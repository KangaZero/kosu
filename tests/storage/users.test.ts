import { describe, expect, it } from "vitest";
import { findUserByName, isUserRecord, nameKeyOf, newUserId, type UserRecord, type UuidSource } from "@/storage/users";

const VALID_ID = "3f2c9a4e-8b1d-4c57-9e0a-6d2b7f41c8e5";
const OTHER_ID = "a91b0c3d-2e4f-4a6b-8c7d-9e0f1a2b07d2";
const CREATED_AT = 1_758_000_000_000;

const user = (id: string, name: string): UserRecord => ({ id, name, nameKey: nameKeyOf(name), createdAt: CREATED_AT });

describe("nameKeyOf", () => {
    it("ignores case", () => {
        expect(nameKeyOf("KangaZero")).toBe(nameKeyOf("kangazero"));
    });

    it("folds full-width look-alikes (NFKC)", () => {
        expect(nameKeyOf("ＫａｎｇａＺｅｒｏ")).toBe("kangazero");
    });
});

describe("isUserRecord", () => {
    it("accepts a well-formed row", () => {
        expect(isUserRecord(user(VALID_ID, "KangaZero"))).toBe(true);
    });

    it.each([
        ["not an object", "KangaZero"],
        ["no id", { name: "Kanga", nameKey: "kanga", createdAt: CREATED_AT }],
        ["an id that isn't a v4 UUID", { ...user(VALID_ID, "Kanga"), id: "user-1" }],
        ["a name over 15 characters", user(VALID_ID, "SixteenCharsLong")],
        ["an untrimmed name", user(VALID_ID, " Kanga ")],
        ["a nameKey that doesn't match the name", { ...user(VALID_ID, "Kanga"), nameKey: "other" }],
        ["a non-finite createdAt", { ...user(VALID_ID, "Kanga"), createdAt: Number.NaN }],
    ])("rejects %s", (_case, row) => {
        expect(isUserRecord(row)).toBe(false);
    });
});

describe("findUserByName", () => {
    const users = [user(VALID_ID, "KangaZero"), user(OTHER_ID, "Mira")];

    it("finds another user with the same name, ignoring case", () => {
        expect(findUserByName("kangazero", users, null)?.id).toBe(VALID_ID);
    });

    it("leaves out the user being renamed, so a case-only rename is allowed", () => {
        expect(findUserByName("KANGAZERO", users, VALID_ID)).toBeUndefined();
    });

    it("returns undefined when nobody has the name", () => {
        expect(findUserByName("Samuel", users, null)).toBeUndefined();
    });
});

describe("newUserId", () => {
    const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    it("uses randomUUID where the browser has it", () => {
        const source: UuidSource = { getRandomValues: (array) => array, randomUUID: () => VALID_ID };
        expect(newUserId(source)).toBe(VALID_ID);
    });

    it("builds a v4 UUID from getRandomValues without randomUUID (plain-HTTP LAN)", () => {
        const allOnes: UuidSource = {
            getRandomValues: (array) => {
                if (array instanceof Uint8Array) array.fill(0xff);
                return array;
            },
        };
        const id = newUserId(allOnes);
        expect(id).toMatch(UUID_V4);
        expect(id).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
    });

    it("sets the version and variant bits even from all-zero randomness", () => {
        const allZeros: UuidSource = { getRandomValues: (array) => array };
        expect(newUserId(allZeros)).toBe("00000000-0000-4000-8000-000000000000");
    });

    it("produces ids the record guard accepts", () => {
        expect(isUserRecord(user(newUserId(), "Kanga"))).toBe(true);
    });
});
