/**
 * The small rules behind the export, import and delete cards' words (plan
 * PR 3): the user limit line, each import row's result, the older-backup
 * line and the notification after an import. The words themselves live in
 * the dictionary (`strings().profile.userData`); this picks which sentence
 * applies. Pure, so the copy and its edge cases are unit-tested apart from
 * the dialogs.
 */
import { formatNumber } from "@/core/format";
import { strings } from "@/localisation";
import type { NewPictures } from "@/localisation/en/profile";
import type { ImportMatch } from "@/storage/importPlan";
import { MAX_USERS } from "@/storage/users";

/**
 * Whether importing this row may add a local user (the worst case, for the
 * limit): someone new, or a different person whose name is taken here (card E
 * can import them under a new name). An empty Guest's place is taken, not added.
 */
export function mayAddUser(match: ImportMatch): boolean {
    return match.kind === "new" || (match.kind === "name-taken" && match.target === null);
}

/** The line under the import table when the ticked rows could pass {@link MAX_USERS}, or null when they fit. */
export function userLimitProblem(localUsers: number, adding: number): string | null {
    return localUsers + adding > MAX_USERS ? strings().profile.userData.userLimit(MAX_USERS, localUsers) : null;
}

/** An import row's Result column: what the id × name check found for it. */
export function importResultText(match: ImportMatch, newScores: number): string {
    const results = strings().profile.userData.results;
    switch (match.kind) {
        case "new":
            return results.newUser;
        case "update":
            return results.update(newScores);
        case "renamed":
            return results.renamed(newScores);
        case "name-taken":
            return results.nameTaken;
        case "replace-empty":
            return results.replaces(match.holder.name);
    }
}

/** Cards A and F: the backup predates this user's newest play, or null when it doesn't. */
export function olderBackupLine(exportedAt: number, latestPlay: number | null): string | null {
    if (latestPlay === null) return null;
    const text = strings().profile.userData;
    return text.olderBackup(text.shortDate(exportedAt), text.shortDate(latestPlay));
}

/** U+2212 MINUS SIGN, as the plan's card F writes losses (a hyphen-minus would look short). */
const MINUS_SIGN = "\u2212";

/** "188 (-26)", minus written with {@link MINUS_SIGN}: a count after a replace, with the change when there is one. */
export function countAfter(now: number, after: number): string {
    const change = after - now;
    if (change === 0) return formatNumber(after);
    const sign = change < 0 ? MINUS_SIGN : "+";
    return `${formatNumber(after)} (${sign}${formatNumber(Math.abs(change))})`;
}

/** What one imported user became, for the notification after an import. */
export interface ImportedUserSummary {
    readonly name: string;
    readonly mode: "add" | "merge" | "replace";
    readonly scoresAdded: number;
    readonly newAvatar: boolean;
    readonly newCover: boolean;
}

/** Which pictures a merge changed besides records, or null when it changed neither. */
function newPicturesOf(user: ImportedUserSummary): NewPictures {
    if (user.newAvatar && user.newCover) return "both";
    if (user.newAvatar) return "avatar";
    return user.newCover ? "cover" : null;
}

/** The notification after an import: who was added, merged or replaced, and how many settings changed. */
export function importDoneText(users: readonly ImportedUserSummary[], settingsChanged: number): string {
    const text = strings().profile.userData;
    const parts = users.map((user) => {
        if (user.mode === "add") return text.importedAdded(user.name);
        if (user.mode === "replace") return text.importedReplaced(user.name);
        return text.importedMerged(user.name, user.scoresAdded, newPicturesOf(user));
    });
    return text.importDone(parts, settingsChanged);
}
