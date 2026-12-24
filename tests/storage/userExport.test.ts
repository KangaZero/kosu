import { describe, expect, it } from "vitest";
import {
    buildUserExport,
    type ExportSource,
    exportFileErrorMessage,
    parseUserExport,
    parseUserExportText,
    USER_EXPORT_FORMAT,
    type UserExportFile,
    type UserExportParse,
} from "@/storage/userExport";
import { nameKeyOf, type UserRecord } from "@/storage/users";
import { NOW, PLAYED_AT, testPlay, testScore } from "./records";

const KANGA_ID = "00000000-0000-4000-8000-000000000001";
const MIRA_ID = "00000000-0000-4000-8000-000000000002";
const CREATED_AT = Date.UTC(2026, 0, 1);
const PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgo=";

function user(id: string, name: string): UserRecord {
    return { id, name, nameKey: nameKeyOf(name), createdAt: CREATED_AT };
}

function source(overrides: Partial<ExportSource> = {}): ExportSource {
    return {
        user: user(KANGA_ID, "KangaZero"),
        avatar: PNG_DATA_URL,
        cover: null,
        scores: [testScore(KANGA_ID, { id: 4, hasReplay: true, mods: ["HD"] })],
        plays: [
            testPlay(KANGA_ID, { id: 9 }),
            testPlay(KANGA_ID, { outcome: "quit", grade: "F", date: PLAYED_AT + 1 }),
        ],
        ...overrides,
    };
}

/** The file for `sources` as it would be read back: written as JSON text, then parsed. */
function roundTrip(sources: readonly ExportSource[]): unknown {
    return JSON.parse(JSON.stringify(buildUserExport(sources, { showFps: true }, NOW)));
}

function refusal(result: UserExportParse): string {
    if (result.ok) throw new Error("expected the file to be refused");
    return exportFileErrorMessage(result.error);
}

/**
 * A valid exported file with one field changed by `edit`, as read back
 * through JSON. Edits that break the file's types on purpose write with
 * `Reflect.set`, which says so without a cast.
 */
function editedFile(edit: (file: UserExportFile) => void): unknown {
    const file = buildUserExport([source()], { showFps: true }, NOW);
    edit(file);
    return JSON.parse(JSON.stringify(file));
}

/** The first element, which every fixture file has. */
function first<Item>(items: readonly Item[]): Item {
    const [item] = items;
    if (item === undefined) throw new Error("the fixture has no element here");
    return item;
}

describe("buildUserExport", () => {
    it("writes ISO UTC timestamps, leaves out row ids and replays, and adds a readable summary", () => {
        const file = buildUserExport([source()], { showFps: true }, NOW);
        expect(file.format).toBe(USER_EXPORT_FORMAT);
        expect(file.exportedAt).toBe("2026-12-22T00:00:00.000Z");
        expect(file.users[0]?.createdAt).toBe("2026-01-01T00:00:00.000Z");
        expect(file.scores[0]?.date).toBe("2026-12-01T00:00:00.000Z");
        expect(file.scores[0]).not.toHaveProperty("id");
        expect(file.scores[0]).not.toHaveProperty("hasReplay");
        expect(file.plays[0]).not.toHaveProperty("id");
        expect(file.users[0]?.summary.playCount).toBe(2);
        expect(file.settings).toEqual({ showFps: true });
    });
});

describe("parseUserExport", () => {
    it("reads back every record as the database stores it, grouped by user", () => {
        const result = parseUserExport(
            roundTrip([source(), source({ user: user(MIRA_ID, "Mira"), scores: [], plays: [testPlay(MIRA_ID)] })]),
            NOW
        );
        if (!result.ok) throw new Error(exportFileErrorMessage(result.error));
        const [kanga, mira] = result.value.users;
        expect(kanga?.name).toBe("KangaZero");
        expect(kanga?.createdAt).toBe(CREATED_AT);
        expect(kanga?.avatar).toBe(PNG_DATA_URL);
        expect(kanga?.scores).toEqual([testScore(KANGA_ID, { mods: ["HD"] })]);
        expect(kanga?.plays).toEqual([
            testPlay(KANGA_ID),
            testPlay(KANGA_ID, { outcome: "quit", grade: "F", date: PLAYED_AT + 1 }),
        ]);
        expect(mira?.plays).toEqual([testPlay(MIRA_ID)]);
        expect(result.value.exportedAt).toBe(NOW);
        expect(result.value.settings).toEqual({ showFps: true });
    });

    it("ignores the summary: an edited pp changes nothing", () => {
        const honest = parseUserExport(roundTrip([source()]), NOW);
        const edited = parseUserExport(
            editedFile((file) => {
                first(file.users).summary.localPp = 99_999;
            }),
            NOW
        );
        expect(edited).toEqual(honest);
    });

    it("refuses text that isn't JSON, and JSON that isn't an export", () => {
        expect(refusal(parseUserExportText("{nope", NOW))).toContain("isn't JSON");
        expect(refusal(parseUserExport({ format: "something-else" }, NOW))).toContain("isn't a kosu user data export");
    });

    it("refuses a file from a newer kosu", () => {
        expect(
            refusal(
                parseUserExport(
                    editedFile((file) => Reflect.set(file, "version", 2)),
                    NOW
                )
            )
        ).toContain("newer kosu");
    });

    it("names the bad field: accuracy outside 0–1", () => {
        const file = editedFile((file) => {
            first(file.scores).accuracy = 1.5;
        });
        expect(refusal(parseUserExport(file, NOW))).toBe("scores[0].accuracy must be a number from 0 to 1.");
    });

    it("names the bad field: a hit count that isn't a whole number", () => {
        const file = editedFile((file) => {
            const [, second] = file.plays;
            if (second) second.count100 = 2.5;
        });
        expect(refusal(parseUserExport(file, NOW))).toBe("plays[1].count100 must be a whole number.");
    });

    it("names the bad field: a date in the future", () => {
        const file = editedFile((file) => {
            first(file.scores).date = "2030-01-01T00:00:00.000Z";
        });
        expect(refusal(parseUserExport(file, NOW))).toBe("scores[0].date is in the future.");
    });

    it("names the bad field: a date that isn't ISO UTC", () => {
        const file = editedFile((file) => {
            Reflect.set(first(file.plays), "date", PLAYED_AT);
        });
        expect(refusal(parseUserExport(file, NOW))).toContain("plays[0].date must be a UTC date");
    });

    it("names the bad field: an unknown mod and an unknown grade", () => {
        const mod = editedFile((file) => {
            Reflect.set(first(file.scores), "mods", ["HD", "ZZ"]);
        });
        expect(refusal(parseUserExport(mod, NOW))).toBe("scores[0].mods[1] is not a known mod.");
        const grade = editedFile((file) => {
            Reflect.set(first(file.scores), "grade", "SSS");
        });
        expect(refusal(parseUserExport(grade, NOW))).toContain("scores[0].grade must be one of");
    });

    it("refuses a record that names no user in the file", () => {
        const file = editedFile((file) => {
            first(file.plays).userId = MIRA_ID;
        });
        expect(refusal(parseUserExport(file, NOW))).toBe("plays[0].userId names no user in this file.");
    });

    it("refuses two users with the same id or the same name (ignoring case)", () => {
        const sameName = roundTrip([source(), source({ user: user(MIRA_ID, "kangazero"), scores: [], plays: [] })]);
        expect(refusal(parseUserExport(sameName, NOW))).toBe("users[1].name appears twice in this file.");
        const sameId = roundTrip([source(), source({ user: user(KANGA_ID, "Mira"), scores: [], plays: [] })]);
        expect(refusal(parseUserExport(sameId, NOW))).toBe("users[1].id appears twice in this file.");
    });

    it("refuses a picture that isn't an image data URL", () => {
        const file = editedFile((file) => {
            first(file.users).avatar = "https://example.com/me.png";
        });
        expect(refusal(parseUserExport(file, NOW))).toBe("users[0].avatar must be an image data: URL or null.");
    });
});
