import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_LOCALE, setActiveLocale, strings } from "@/localisation";
import {
    countAfter,
    importDoneText,
    importResultText,
    mayAddUser,
    olderBackupLine,
    userLimitProblem,
} from "@/overlays/profile/userDataText";
import type { UserRecord } from "@/storage/users";
import { MAX_USERS } from "@/storage/users";

const LOCAL: UserRecord = {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Guest",
    nameKey: "guest",
    createdAt: Date.UTC(2026, 0, 1),
};

/** The cards' words in the active language. */
function text() {
    return strings().profile.userData;
}

describe("user data card copy", () => {
    afterEach(() => setActiveLocale(DEFAULT_LOCALE));

    it("captions follow the selection count", () => {
        expect(text().exportCaption(1)).toBe("Export 1 user");
        expect(text().exportCaption(3)).toBe("Export 3 users");
        expect(text().continueCaption(0)).toBe("Continue with 0 users");
    });

    it("flags the limit only when the ticked rows could pass it", () => {
        expect(userLimitProblem(47, 3)).toBeNull();
        expect(userLimitProblem(47, 4)).toBe(`This browser can hold ${MAX_USERS} users (47 now)`);
    });

    it("counts only rows that may add a user toward the limit", () => {
        expect(mayAddUser({ kind: "new" })).toBe(true);
        expect(mayAddUser({ kind: "name-taken", holder: LOCAL, target: null })).toBe(true);
        expect(mayAddUser({ kind: "name-taken", holder: LOCAL, target: LOCAL })).toBe(false);
        expect(mayAddUser({ kind: "replace-empty", holder: LOCAL })).toBe(false);
        expect(mayAddUser({ kind: "update", target: LOCAL })).toBe(false);
    });

    it("names each import row's result", () => {
        expect(importResultText({ kind: "update", target: LOCAL }, 6)).toBe("Update · +6 scores");
        expect(importResultText({ kind: "new" }, 0)).toBe("New user");
        expect(importResultText({ kind: "replace-empty", holder: LOCAL }, 0)).toBe("Replaces Guest");
    });

    it("adds the older-backup line only when the player has played since", () => {
        expect(olderBackupLine(Date.UTC(2026, 11, 3), null)).toBeNull();
        expect(olderBackupLine(Date.UTC(2026, 11, 3), Date.UTC(2026, 11, 21, 20))).toBe(
            "This backup is from 3 Dec; you have played since then (last play 21 Dec)."
        );
    });

    it("writes the plan's nothing-new notification", () => {
        expect(text().nothingNew(188, 902)).toBe(
            "Nothing new in this file: you already have all 188 scores and 902 plays."
        );
    });

    it("counts the settings an import would change, and says what it did with them", () => {
        expect(text().settingsOption(4)).toBe("Also import settings \u00b7 4 differ from yours");
        expect(text().settingsOption(1)).toBe("Also import settings \u00b7 1 differs from yours");
        expect(text().settingsImported(4)).toBe("4 settings imported; your scores and plays were already up to date.");
        expect(text().settingsImported(1)).toBe("1 setting imported; your scores and plays were already up to date.");
        const merged = { name: "Kanga", mode: "merge", scoresAdded: 3, newAvatar: false, newCover: false } as const;
        expect(importDoneText([merged], 4)).toBe("Imported 1 user: Kanga (+3 scores). 4 settings changed.");
        expect(importDoneText([merged], 1)).toBe("Imported 1 user: Kanga (+3 scores). 1 setting changed.");
    });

    it("warns how many imported scores had their pp lowered", () => {
        expect(text().ppLowered(1)).toBe(
            "1 score claimed more pp than its hits are worth on your copy of the beatmap; lowered to that."
        );
        expect(text().ppLowered(1200)).toMatch(/^1,200 scores claimed more pp than their hits are worth/);
    });

    it("shows a replace's loss with a minus sign", () => {
        expect(countAfter(214, 188)).toBe("188 (\u221226)");
        expect(countAfter(1284, 1284)).toBe("1,284");
        expect(countAfter(10, 12)).toBe("12 (+2)");
    });

    it("sums an import up per user", () => {
        expect(
            importDoneText(
                [
                    { name: "Mira", mode: "add", scoresAdded: 31, newAvatar: true, newCover: false },
                    { name: "KangaZero", mode: "merge", scoresAdded: 6, newAvatar: false, newCover: false },
                ],
                0
            )
        ).toBe("Imported 2 users: Mira (new), KangaZero (+6 scores).");
    });

    it('names the pictures a merge brought, without a "+0 scores"', () => {
        expect(
            importDoneText([{ name: "Kanga", mode: "merge", scoresAdded: 0, newAvatar: true, newCover: false }], 0)
        ).toBe("Imported 1 user: Kanga (new picture).");
        expect(
            importDoneText([{ name: "Kanga", mode: "merge", scoresAdded: 0, newAvatar: false, newCover: true }], 0)
        ).toBe("Imported 1 user: Kanga (new banner).");
        expect(
            importDoneText([{ name: "Kanga", mode: "merge", scoresAdded: 2, newAvatar: true, newCover: true }], 0)
        ).toBe("Imported 1 user: Kanga (+2 scores, new picture and banner).");
    });

    it("words an import's summary and backup dates in Japanese", () => {
        setActiveLocale("ja");
        expect(
            importDoneText(
                [
                    { name: "Mira", mode: "add", scoresAdded: 31, newAvatar: true, newCover: false },
                    { name: "Kanga", mode: "merge", scoresAdded: 2, newAvatar: true, newCover: true },
                ],
                4
            )
        ).toBe(
            "ユーザー 2 人をインポートしました：Mira（新規）、Kanga（スコア +2 件、新しいプロフィール画像とバナー）。設定 4 件を変更しました。"
        );
        expect(olderBackupLine(Date.UTC(2026, 11, 3), Date.UTC(2026, 11, 21, 20))).toBe(
            "このバックアップは12月3日のものです。その後もプレイしています（最後のプレイ：12月21日）。"
        );
    });
});
