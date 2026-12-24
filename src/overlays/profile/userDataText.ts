/**
 * The words and small rules of the export, import and delete cards (plan
 * PR 3): captions that follow the selection, the user limit line, each
 * import row's result, the older-backup line and the notifications. Pure, so
 * the copy and its edge cases are unit-tested apart from the dialogs.
 */
import { formatNumber } from "@/core/format";
import type { ImportMatch } from "@/storage/importPlan";
import { MAX_USERS } from "@/storage/users";

/** "3 Dec": a date within a backup line. Fixed to en-GB so the copy reads the same everywhere. */
const SHORT_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** "3 Dec 2026": a backup's own date. */
const LONG_DATE = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});

export function formatShortDate(epochMs: number): string {
    return SHORT_DATE.format(epochMs);
}

export function formatLongDate(epochMs: number): string {
    return LONG_DATE.format(epochMs);
}

/** "1 user", "3 users", "1,284 plays". */
export function countOf(count: number, singular: string, plural: string): string {
    return `${formatNumber(count)} ${count === 1 ? singular : plural}`;
}

export function exportCaption(selected: number): string {
    return `Export ${countOf(selected, "user", "users")}`;
}

export function continueCaption(selected: number): string {
    return `Continue with ${countOf(selected, "user", "users")}`;
}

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
    return localUsers + adding > MAX_USERS ? `This browser can hold ${MAX_USERS} users (${localUsers} now)` : null;
}

/** An import row's Result column: what the id × name check found for it. */
export function importResultText(match: ImportMatch, newScores: number): string {
    switch (match.kind) {
        case "new":
            return "New user";
        case "update":
            return `Update · +${countOf(newScores, "score", "scores")}`;
        case "renamed":
            return `Renamed · +${countOf(newScores, "score", "scores")}`;
        case "name-taken":
            return "Name taken";
        case "replace-empty":
            return `Replaces ${match.holder.name}`;
    }
}

/** Cards A and F: the backup predates this user's newest play, or null when it doesn't. */
export function olderBackupLine(exportedAt: number, latestPlay: number | null): string | null {
    if (latestPlay === null) return null;
    return `This backup is from ${formatShortDate(exportedAt)}; you have played since then (last play ${formatShortDate(latestPlay)}).`;
}

/** A merge that would write nothing: the plan's notification, with the file's totals. */
export function nothingNewText(scores: number, plays: number): string {
    return `Nothing new in this file: you already have all ${countOf(scores, "score", "scores")} and ${countOf(plays, "play", "plays")}.`;
}

/** "4 settings": a settings count with its noun. */
function settingsCount(count: number): string {
    return count === 1 ? "1 setting" : `${formatNumber(count)} settings`;
}

/** The import table's tick box: how many of the file's settings differ from this browser's. */
export function settingsOptionText(differing: number): string {
    return `Also import settings \u00b7 ${formatNumber(differing)} ${differing === 1 ? "differs" : "differ"} from yours`;
}

/** The notice when an import brought only settings: the records were already here. */
export function settingsImportedText(changed: number): string {
    return `${settingsCount(changed)} imported; your scores and plays were already up to date.`;
}

/** The warning after an import that lowered pp the file claimed (the imported-pp plan, option B). */
export function ppLoweredText(count: number): string {
    const scores =
        count === 1
            ? "1 score claimed more pp than its hits are"
            : `${formatNumber(count)} scores claimed more pp than their hits are`;
    return `${scores} worth on your copy of the beatmap; lowered to that.`;
}

/** "188 (−26)": a count after a replace, with the change when there is one. */
export function countAfter(now: number, after: number): string {
    const change = after - now;
    if (change === 0) return formatNumber(after);
    // U+2212 MINUS SIGN, as the plan's card F writes losses.
    const sign = change < 0 ? "\u2212" : "+";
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

/** "new picture and banner": what a merge changed besides records, or null when it changed neither. */
function newPicturesText(user: ImportedUserSummary): string | null {
    if (user.newAvatar && user.newCover) return "new picture and banner";
    if (user.newAvatar) return "new picture";
    return user.newCover ? "new banner" : null;
}

/** The notification after an import: who was added, merged or replaced, and how many settings changed. */
export function importDoneText(users: readonly ImportedUserSummary[], settingsChanged: number): string {
    const parts = users.map((user) => {
        if (user.mode === "add") return `${user.name} (new)`;
        if (user.mode === "replace") return `${user.name} (replaced)`;
        const pictures = newPicturesText(user);
        const scores = `+${countOf(user.scoresAdded, "score", "scores")}`;
        // A merge that only brought pictures says so, not "+0 scores".
        if (pictures === null) return `${user.name} (${scores})`;
        return user.scoresAdded > 0 ? `${user.name} (${scores}, ${pictures})` : `${user.name} (${pictures})`;
    });
    const settings = settingsChanged > 0 ? ` ${settingsCount(settingsChanged)} changed.` : "";
    return `Imported ${countOf(users.length, "user", "users")}: ${parts.join(", ")}.${settings}`;
}
