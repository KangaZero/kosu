/**
 * The export, import and delete flows (plan PR 3, cards A–F): the dialogs
 * that ask, in order, and the one call to `game.userData` / `game.profile`
 * that writes at the end. Cancel on any card cancels the whole import, and
 * nothing is written before the last card has been answered.
 */
import type { Game } from "@/app/Game";
import type { ImportChoice, ImportOutcome } from "@/app/UserData";
import { formatNumber, formatPerformance, formatPlayTime } from "@/core/format";
import { userStatisticsOf } from "@/gameplay/userStatistics";
import { pickOneFile } from "@/input/PointerLock";
import type { DialogContent } from "@/overlays/DialogOverlay";
import { NAME_FIELD_MAX_LENGTH, switchUser } from "@/overlays/profile/userActions";
import {
    continueCaption,
    countAfter,
    countOf,
    exportCaption,
    formatLongDate,
    formatShortDate,
    importDoneText,
    importResultText,
    mayAddUser,
    nothingNewText,
    olderBackupLine,
    ppLoweredText,
    settingsImportedText,
    settingsOptionText,
    userLimitProblem,
} from "@/overlays/profile/userDataText";
import { freeNameFor, type ImportMatch, latestPlaySince } from "@/storage/importPlan";
import type { PlayEntry } from "@/storage/PlayLog";
import { validatePlayerName } from "@/storage/profile";
import type { ScoreRecord } from "@/storage/ScoreStore";
import { exportFileErrorMessage, type ImportedUser, type ParsedUserExport } from "@/storage/userExport";
import {
    findUserByName,
    nameKeyOf,
    type UserId,
    type UserRecord,
    type UserResult,
    userErrorMessage,
} from "@/storage/users";
import { CheckboxTable } from "@/ui/CheckboxTable";
import { type ComparisonRow, cell, comparisonTable } from "@/ui/ComparisonTable";
import { label } from "@/ui/text";
import { KangaStatusColors } from "@/ui/theme";

/** What the file picker offers: the JSON an export saves. */
const EXPORT_FILE_ACCEPT = "application/json,.json";
/** Widths of the export table's columns after the name (scores, plays, pp, last played), px. */
const EXPORT_COLUMN_WIDTHS = { scores: 64, plays: 64, pp: 80, lastPlayed: 92 } as const;
/** Widths of the import table's columns after the name (scores, plays, result), px. */
const IMPORT_COLUMN_WIDTHS = { scores: 64, plays: 64, result: 170 } as const;
/** The limit line under the import table: its gap above and its text size, px. */
const LIMIT_LINE_GAP = 8;
const LIMIT_LINE_SIZE = 13;
/** Characters of a user id shown at each end in card B and E ("3f2c…c8e5"). */
const SHORT_ID_CHARACTERS = 4;
/** Other users card C names before "and N more". */
const KEPT_NAMES_SHOWN = 3;
/** U+2026 HORIZONTAL ELLIPSIS, between the ends of a shortened id. */
const ELLIPSIS = "\u2026";

/** A user's totals as the cards compare them. */
interface UserTotals {
    readonly scores: number;
    readonly plays: number;
    readonly pp: number;
    readonly playTimeMs: number;
    readonly lastPlayed: number | null;
}

function totalsOf(userId: UserId, scores: readonly ScoreRecord[], plays: readonly PlayEntry[]): UserTotals {
    const statistics = userStatisticsOf(userId, plays, scores);
    const lastPlayed = plays.reduce<number | null>(
        (latest, play) => (latest === null || play.date > latest ? play.date : latest),
        null
    );
    return {
        scores: scores.length,
        plays: plays.length,
        pp: statistics.performance.pp,
        playTimeMs: statistics.playTimeMs,
        lastPlayed,
    };
}

async function localTotals(game: Game, userId: UserId): Promise<UserTotals> {
    await game.plays.init();
    return totalsOf(userId, await game.scores.forUser(userId), game.plays.forUser(userId));
}

function fileTotals(user: ImportedUser): UserTotals {
    return totalsOf(user.id, user.scores, user.plays);
}

/** "3f2c…c8e5". */
function shortId(id: UserId): string {
    return `${id.slice(0, SHORT_ID_CHARACTERS)}${ELLIPSIS}${id.slice(-SHORT_ID_CHARACTERS)}`;
}

function setOrNone(present: boolean): string {
    return present ? "set" : "none";
}

/** A comparison table as a card's content. */
function tableContent(headings: readonly [string, string] | null, rows: readonly ComparisonRow[]) {
    return (width: number): DialogContent => comparisonTable({ headings, rows, width });
}

// ── Export ──

/** Save `ids` as a JSON download and say so; true when the file was offered. */
async function downloadExport(game: Game, ids: readonly UserId[]): Promise<boolean> {
    try {
        const file = await game.userData.exportFile(ids);
        game.userData.download(file);
        game.notifications.success(`Saved ${game.userData.fileNameOf(file)}.`);
        return true;
    } catch (error) {
        console.error("[user data] export failed", error);
        game.notifications.error("The export could not be saved.");
        return false;
    }
}

/** Pick users in a checkbox table (the current one ticked) and download them as one file. */
export async function exportUsers(game: Game): Promise<void> {
    const users = game.profile.users.value;
    const currentId = game.profile.current.value?.id ?? null;
    const totals = await Promise.all(users.map((user) => localTotals(game, user.id)));
    let tickedRows: readonly number[] = [];
    const result = await game.dialog.choose<"export">({
        title: "Export user data",
        text: "Everything stays on this device. The file holds the users' scores, plays, pictures and this browser's settings (not replays); load it into kosu in another browser.",
        icon: "download",
        wide: true,
        content: (width, controls) => {
            const built = new CheckboxTable({
                nameTitle: "User",
                columns: [
                    { title: "Scores", width: EXPORT_COLUMN_WIDTHS.scores },
                    { title: "Plays", width: EXPORT_COLUMN_WIDTHS.plays },
                    { title: "pp", width: EXPORT_COLUMN_WIDTHS.pp },
                    { title: "Last played", width: EXPORT_COLUMN_WIDTHS.lastPlayed },
                ],
                rows: users.map((user, index) => {
                    const total = totals[index];
                    return {
                        name: user.name,
                        cells: total
                            ? [
                                  formatNumber(total.scores),
                                  formatNumber(total.plays),
                                  formatPerformance(total.pp),
                                  total.lastPlayed === null ? "–" : formatShortDate(total.lastPlayed),
                              ]
                            : [],
                    };
                }),
                ticked: users.map((user) => user.id === currentId),
                width,
            });
            const update = (): void => {
                tickedRows = built.selection.tickedIndices();
                controls.setCaption("export", exportCaption(built.selection.count));
                controls.setEnabled("export", built.selection.count > 0);
            };
            built.selection.changed.add(update);
            update();
            return { view: built, height: built.fixedHeight };
        },
        buttons: [
            { kind: "primary", id: "export", text: exportCaption(1) },
            { kind: "cancel", text: "Cancel" },
        ],
    });
    if (result.choice !== "export") return;
    const ids = tickedRows.flatMap((index) => users[index]?.id ?? []);
    await downloadExport(game, ids);
}

// ── Import ──

/** The names already spoken for while an import is planned: local users plus the rows decided so far. */
class PlannedNames {
    private readonly records: UserRecord[];

    constructor(locals: readonly UserRecord[]) {
        this.records = [...locals];
    }

    get all(): readonly UserRecord[] {
        return this.records;
    }

    /** Hold `name` for a row (a placeholder record: only its name is ever compared). */
    claim(name: string, id: UserId): void {
        this.records.push({ id, name, nameKey: nameKeyOf(name), createdAt: 0 });
    }

    /** Free `holder`'s name: they are being replaced, and the file's user takes it. */
    release(holder: UserId): void {
        const index = this.records.findIndex((record) => record.id === holder);
        if (index !== -1) this.records.splice(index, 1);
    }
}

/** Ask for a file, check it, pick its users, answer each card that needs a decision, then write it all at once. */
export async function importUserData(game: Game): Promise<void> {
    const file = await pickOneFile(EXPORT_FILE_ACCEPT);
    if (!file) return;
    const read = await game.userData.readFile(file);
    if (!read.ok) {
        await game.dialog.choose<never>({
            title: "This file can't be imported",
            text: `It isn't a kosu data export, or it's damaged: ${exportFileErrorMessage(read.error)} Nothing was changed.`,
            buttons: [{ kind: "cancel", text: "OK" }],
        });
        return;
    }
    const parsed = read.value;
    const matches = await game.userData.matches(parsed);
    const ticked = await pickImportRows(game, parsed, matches);
    if (!ticked) return;
    const planned = new PlannedNames(game.profile.users.value);
    const choices: ImportChoice[] = parsed.users.map(() => ({ action: "skip" }));
    for (const index of ticked.rows) {
        const user = parsed.users[index];
        const match = matches[index];
        if (!user || !match) continue;
        const choice = await decideRow(game, parsed, user, match, planned);
        if (choice === null) {
            game.notifications.info("Import cancelled. Nothing was changed.");
            return;
        }
        choices[index] = choice;
    }
    if (await nothingNew(game, parsed, choices)) {
        // The tick box only shows when the file's settings differ, so ticked means there is something to import.
        if (ticked.importSettings) {
            game.notifications.success(settingsImportedText(game.userData.importSettings(parsed)));
            return;
        }
        const scores = parsed.users.reduce((sum, user) => sum + user.scores.length, 0);
        const plays = parsed.users.reduce((sum, user) => sum + user.plays.length, 0);
        game.notifications.info(nothingNewText(scores, plays));
        return;
    }
    // Checking pp runs a difficulty pass per map, so a large import takes a while.
    const checking = game.notifications.post({ kind: "progress", text: "Checking pp\u2026", icon: "fileImport" });
    let applied: UserResult<ImportOutcome>;
    try {
        applied = await game.userData.apply(parsed, choices, ticked.importSettings);
    } finally {
        checking.dismiss();
    }
    if (!applied.ok) {
        game.notifications.error(userErrorMessage(applied.error));
        return;
    }
    const outcome = applied.value;
    const summary = importDoneText(
        outcome.users.map((written) => ({
            name: written.user.name,
            mode: written.mode,
            scoresAdded: written.scoresAdded,
            newAvatar: written.newAvatar,
            newCover: written.newCover,
        })),
        outcome.settingsChanged
    );
    const added = outcome.users.filter((written) => written.mode === "add");
    const [onlyAdded] = added;
    if (added.length === 1 && onlyAdded && onlyAdded.user.id !== game.profile.current.value?.id) {
        const user = onlyAdded.user;
        game.notifications.success(`${summary} Click to switch to ${user.name}.`, () => void switchUser(game, user));
    } else {
        game.notifications.success(summary);
    }
    if (outcome.ppLowered > 0) game.notifications.warning(ppLoweredText(outcome.ppLowered));
    if (outcome.picturesSkipped > 0)
        game.notifications.warning(
            `${countOf(outcome.picturesSkipped, "picture", "pictures")} in the file couldn't be read; the current ones stay.`
        );
}

/** The import table: which of the file's users to bring in, and whether to take its settings. */
async function pickImportRows(
    game: Game,
    parsed: ParsedUserExport,
    matches: readonly ImportMatch[]
): Promise<{ readonly rows: number[]; readonly importSettings: boolean } | null> {
    const newScores = await Promise.all(
        parsed.users.map(async (user, index) => {
            const match = matches[index];
            if (match?.kind !== "update" && match?.kind !== "renamed") return 0;
            return (await game.userData.newRecordsFor(user, match.target.id)).scores.length;
        })
    );
    const localCount = game.profile.users.value.length;
    // Settings identical to this browser's: the tick box would do nothing, so it isn't offered.
    const differingSettings = game.userData.settingsChangesFrom(parsed).length;
    let tickedRows: readonly number[] = [];
    const result = await game.dialog.choose<"continue">({
        title: "Import user data",
        text: `This file was exported on ${formatLongDate(parsed.exportedAt)}. Pick who to bring in; anyone who needs a decision gets their own card next.`,
        icon: "fileImport",
        wide: true,
        content: (width, controls) => {
            const built = new CheckboxTable({
                nameTitle: "User in file",
                columns: [
                    { title: "Scores", width: IMPORT_COLUMN_WIDTHS.scores },
                    { title: "Plays", width: IMPORT_COLUMN_WIDTHS.plays },
                    { title: "Result", width: IMPORT_COLUMN_WIDTHS.result },
                ],
                rows: parsed.users.map((user, index) => {
                    const match = matches[index];
                    return {
                        name: user.name,
                        cells: [
                            formatNumber(user.scores.length),
                            formatNumber(user.plays.length),
                            match ? importResultText(match, newScores[index] ?? 0) : "",
                        ],
                    };
                }),
                ticked: parsed.users.map(() => true),
                width,
            });
            const limit = label("", { size: LIMIT_LINE_SIZE, weight: "600", color: KangaStatusColors.danger });
            limit.y = built.fixedHeight + LIMIT_LINE_GAP;
            built.addChild(limit);
            const update = (): void => {
                const rows = built.selection.tickedIndices();
                tickedRows = rows;
                const adding = rows.filter((index) => {
                    const match = matches[index];
                    return match !== undefined && mayAddUser(match);
                }).length;
                const problem = userLimitProblem(localCount, adding);
                limit.text = problem ?? "";
                controls.setCaption("continue", continueCaption(rows.length));
                controls.setEnabled("continue", rows.length > 0 && problem === null);
            };
            built.selection.changed.add(update);
            update();
            return { view: built, height: built.fixedHeight + LIMIT_LINE_GAP + LIMIT_LINE_SIZE };
        },
        ...(differingSettings > 0 ? { option: { label: settingsOptionText(differingSettings), initial: true } } : {}),
        buttons: [
            { kind: "primary", id: "continue", text: continueCaption(parsed.users.length) },
            { kind: "cancel", text: "Cancel" },
        ],
    });
    if (result.choice !== "continue") return null;
    return { rows: [...tickedRows], importSettings: result.checked };
}

/** One ticked row: decided at once (someone new, an empty Guest's place) or by its card. */
async function decideRow(
    game: Game,
    parsed: ParsedUserExport,
    user: ImportedUser,
    match: ImportMatch,
    planned: PlannedNames
): Promise<ImportChoice | null> {
    switch (match.kind) {
        case "new": {
            const name = findUserByName(user.name, planned.all, null) ? freeNameFor(user.name, planned.all) : user.name;
            planned.claim(name, user.id);
            return { action: "add", name, replacing: null };
        }
        case "replace-empty":
            planned.release(match.holder.id);
            planned.claim(user.name, user.id);
            return { action: "add", name: user.name, replacing: match.holder.id };
        case "update":
            return updateCard(game, parsed, user, match.target);
        case "renamed":
            return renamedCard(game, user, match.target);
        case "name-taken":
            return match.target
                ? takenByAnotherCard(game, user, match.target)
                : nameTakenCard(game, user, match.holder, planned);
    }
}

/** Card A: the same user, same name. Merge, or hold to replace (through card F when that loses data). */
async function updateCard(
    game: Game,
    parsed: ParsedUserExport,
    user: ImportedUser,
    target: UserRecord
): Promise<ImportChoice | null> {
    const local = await localTotals(game, target.id);
    const incoming = await game.userData.newRecordsFor(user, target.id);
    const pictures = await game.userData.picturesOf(target.id);
    const older = olderBackupLine(parsed.exportedAt, latestPlaySince(parsed.exportedAt, game.plays.forUser(target.id)));
    const result = await game.dialog.choose<"merge" | "replace">({
        title: "Update your profile?",
        text: `This file is from ${user.name}, the same user as this profile. Merging adds what you don't have. Your picture and banner will be overwritten by the file's.${older ? `\n\n${older}` : ""}`,
        icon: "refresh",
        wide: true,
        content: tableContent(
            ["This browser", "File"],
            [
                { label: "Name", labelTone: "normal", cells: [cell(target.name), cell(user.name)] },
                {
                    label: "Picture / banner",
                    labelTone: "normal",
                    cells: [
                        cell(`${setOrNone(pictures.avatar)} / ${setOrNone(pictures.cover)}`),
                        cell(`${setOrNone(user.avatar !== null)} / ${setOrNone(user.cover !== null)}`),
                    ],
                },
                {
                    label: "Scores",
                    labelTone: "normal",
                    cells: [
                        cell(formatNumber(local.scores)),
                        cell(`+${formatNumber(incoming.scores.length)} new`, "gain"),
                    ],
                },
                {
                    label: "Plays",
                    labelTone: "normal",
                    cells: [
                        cell(formatNumber(local.plays)),
                        cell(`+${formatNumber(incoming.plays.length)} new`, "gain"),
                    ],
                },
                {
                    label: "Exported",
                    labelTone: "normal",
                    cells: [cell("–", "muted"), cell(formatLongDate(parsed.exportedAt))],
                },
            ]
        ),
        buttons: [
            { kind: "primary", id: "merge", text: "Merge into my profile" },
            { kind: "hold", id: "replace", text: "Hold to replace everything" },
            { kind: "cancel", text: "Cancel" },
        ],
    });
    if (result.choice === "merge") return { action: "merge", target: target.id, name: user.name };
    if (result.choice === "replace") return replaceCard(game, parsed, user, target);
    return null;
}

/** Card F: a replace that deletes records the file lacks lists the loss and needs a second hold. */
async function replaceCard(
    game: Game,
    parsed: ParsedUserExport,
    user: ImportedUser,
    target: UserRecord
): Promise<ImportChoice | null> {
    const replace: ImportChoice = { action: "replace", target: target.id, name: user.name };
    const lost = await game.userData.recordsLostBy(user, target.id);
    if (lost.scores.length === 0 && lost.plays.length === 0) return replace;
    const incoming = await game.userData.newRecordsFor(user, target.id);
    const after = fileTotals(user);
    const latest = latestPlaySince(parsed.exportedAt, game.plays.forUser(target.id));
    const lossCaption =
        lost.scores.length > 0
            ? countOf(lost.scores.length, "score", "scores")
            : countOf(lost.plays.length, "play", "plays");
    // "Export first" saves a backup, then asks again.
    for (;;) {
        const now = await localTotals(game, target.id);
        const smaller = after.scores < now.scores || after.plays < now.plays;
        const backupFrom = `${formatLongDate(parsed.exportedAt)}${latest === null ? "" : ` · you've played since then (last play ${formatShortDate(latest)})`}`;
        const result = await game.dialog.choose<"export" | "merge" | "replace">({
            title: smaller ? "Replace with a smaller backup?" : "Replace and lose data?",
            text: `Replacing deletes what ${target.name} has that this file doesn't, for good. Merge keeps everything and only adds what's missing${incoming.scores.length + incoming.plays.length === 0 ? " (nothing, in this case)" : ""}.`,
            danger: true,
            wide: true,
            content: tableContent(
                ["Now", "After replace"],
                [
                    {
                        label: "Scores",
                        labelTone: "normal",
                        cells: [
                            cell(formatNumber(now.scores)),
                            cell(countAfter(now.scores, after.scores), after.scores < now.scores ? "loss" : "normal"),
                        ],
                    },
                    {
                        label: "Plays",
                        labelTone: "normal",
                        cells: [
                            cell(formatNumber(now.plays)),
                            cell(countAfter(now.plays, after.plays), after.plays < now.plays ? "loss" : "normal"),
                        ],
                    },
                    {
                        label: "pp",
                        labelTone: "normal",
                        cells: [
                            cell(formatPerformance(now.pp)),
                            cell(formatPerformance(after.pp), after.pp < now.pp ? "loss" : "normal"),
                        ],
                    },
                    {
                        label: "Play time",
                        labelTone: "normal",
                        cells: [
                            cell(formatPlayTime(now.playTimeMs)),
                            cell(
                                formatPlayTime(after.playTimeMs),
                                after.playTimeMs < now.playTimeMs ? "loss" : "normal"
                            ),
                        ],
                    },
                    {
                        label: "Backup from",
                        labelTone: "normal",
                        cells: [cell(backupFrom, latest === null ? "normal" : "loss")],
                    },
                ]
            ),
            buttons: [
                { kind: "primary", id: "export", text: "Export my current data first" },
                { kind: "normal", id: "merge", text: "Merge instead (keeps everything)" },
                { kind: "hold", id: "replace", text: `Hold to replace and lose ${lossCaption}` },
                { kind: "cancel", text: "Cancel" },
            ],
        });
        if (result.choice === "export") {
            await downloadExport(game, [target.id]);
            continue;
        }
        if (result.choice === "merge") return { action: "merge", target: target.id, name: user.name };
        if (result.choice === "replace") return replace;
        return null;
    }
}

/** Card B: the same user (matching id) under a new name. Merge and take the file's name, or keep this one. */
async function renamedCard(game: Game, user: ImportedUser, target: UserRecord): Promise<ImportChoice | null> {
    const local = await localTotals(game, target.id);
    const incoming = await game.userData.newRecordsFor(user, target.id);
    const result = await game.dialog.choose<"rename" | "keep">({
        title: `${target.name} was renamed to ${user.name}`,
        text: "This file belongs to the same user (matching id) under a new name. Merging adds what you don't have and overwrites this user's picture and banner.",
        icon: "feather",
        wide: true,
        content: tableContent(
            ["This browser", "File"],
            [
                { label: "User id", labelTone: "normal", cells: [cell(shortId(target.id)), cell(shortId(user.id))] },
                { label: "Name", labelTone: "normal", cells: [cell(target.name), cell(user.name)] },
                {
                    label: "Scores",
                    labelTone: "normal",
                    cells: [
                        cell(formatNumber(local.scores)),
                        cell(`+${formatNumber(incoming.scores.length)} new`, "gain"),
                    ],
                },
                {
                    label: "Plays",
                    labelTone: "normal",
                    cells: [
                        cell(formatNumber(local.plays)),
                        cell(`+${formatNumber(incoming.plays.length)} new`, "gain"),
                    ],
                },
            ]
        ),
        buttons: [
            { kind: "primary", id: "rename", text: `Merge and rename to ${user.name}` },
            { kind: "normal", id: "keep", text: `Merge, keep ${target.name}` },
            { kind: "cancel", text: "Cancel" },
        ],
    });
    if (result.choice === "rename") return { action: "merge", target: target.id, name: user.name };
    if (result.choice === "keep") return { action: "merge", target: target.id, name: target.name };
    return null;
}

/** Card E, same id: the file's user was renamed to a name another local user has. Merge and keep the current name. */
async function takenByAnotherCard(game: Game, user: ImportedUser, target: UserRecord): Promise<ImportChoice | null> {
    const result = await game.dialog.choose<"merge">({
        title: `"${user.name}" is already taken`,
        text: `This file is ${target.name} (the same id) under the name ${user.name}, which another user on this browser has. Merge the data into ${target.name} and keep that name, or cancel.`,
        danger: true,
        buttons: [
            { kind: "primary", id: "merge", text: `Merge, keep ${target.name}` },
            { kind: "cancel", text: "Cancel" },
        ],
    });
    return result.choice === "merge" ? { action: "merge", target: target.id, name: target.name } : null;
}

/** Card E, different id: another person with a name a local user has. Import under a new name, or hold to replace. */
async function nameTakenCard(
    game: Game,
    user: ImportedUser,
    holder: UserRecord,
    planned: PlannedNames
): Promise<ImportChoice | null> {
    const local = await localTotals(game, holder.id);
    const incoming = fileTotals(user);
    const result = await game.dialog.choose<"new" | "replace">({
        title: `"${holder.name}" is already taken`,
        text: `This file is a different user (different id) with the same name as one of this browser's users. Names must be unique here, so import it under a new name, or replace the local ${holder.name} entirely.`,
        danger: true,
        wide: true,
        content: tableContent(
            [`Local ${holder.name}`, "File"],
            [
                { label: "User id", labelTone: "normal", cells: [cell(shortId(holder.id)), cell(shortId(user.id))] },
                {
                    label: "Scores",
                    labelTone: "normal",
                    cells: [cell(formatNumber(local.scores)), cell(formatNumber(incoming.scores))],
                },
                {
                    label: "Plays",
                    labelTone: "normal",
                    cells: [cell(formatNumber(local.plays)), cell(formatNumber(incoming.plays))],
                },
                {
                    label: "Play time",
                    labelTone: "normal",
                    cells: [cell(formatPlayTime(local.playTimeMs)), cell(formatPlayTime(incoming.playTimeMs))],
                },
            ]
        ),
        field: {
            initial: freeNameFor(user.name, planned.all),
            placeholder: "Import as",
            maxLength: NAME_FIELD_MAX_LENGTH,
            validate: (raw) => {
                const check = validatePlayerName(raw);
                if (!check.ok) return check.error;
                const taken = findUserByName(check.name, planned.all, null);
                return taken ? `Another user is already called ${taken.name}.` : null;
            },
        },
        buttons: [
            { kind: "primary", id: "new", text: "Import as new user" },
            { kind: "hold", id: "replace", text: `Hold to replace local ${holder.name}` },
            { kind: "cancel", text: "Cancel" },
        ],
    });
    if (result.choice === "new") {
        planned.claim(result.text, user.id);
        return { action: "add", name: result.text, replacing: null };
    }
    if (result.choice === "replace") {
        planned.release(holder.id);
        planned.claim(user.name, user.id);
        return { action: "add", name: user.name, replacing: holder.id };
    }
    return null;
}

/** Every row is a merge that keeps its name and adds no records or pictures: the file has nothing new. */
async function nothingNew(game: Game, parsed: ParsedUserExport, choices: readonly ImportChoice[]): Promise<boolean> {
    for (const [index, choice] of choices.entries()) {
        if (choice.action === "skip") continue;
        if (choice.action !== "merge") return false;
        const user = parsed.users[index];
        const target = game.profile.users.value.find((local) => local.id === choice.target);
        if (!user || !target || target.name !== choice.name) return false;
        const incoming = await game.userData.newRecordsFor(user, target.id);
        if (incoming.scores.length > 0 || incoming.plays.length > 0) return false;
        const pictures = await game.userData.picturesNewFor(user, target.id);
        if (pictures.avatar || pictures.cover) return false;
    }
    return true;
}

// ── Delete ──

/** Card C: what a delete removes and keeps; export first, or hold to delete. */
export async function deleteUser(game: Game, user: UserRecord): Promise<void> {
    for (;;) {
        const totals = await localTotals(game, user.id);
        const others = game.profile.users.value.filter((other) => other.id !== user.id);
        const isCurrent = user.id === game.profile.current.value?.id;
        const named = others.slice(0, KEPT_NAMES_SHOWN).map((other) => other.name);
        const more = others.length - named.length;
        const otherList = more > 0 ? `${named.join(", ")} and ${more} more` : named.join(", ");
        const [next] = others;
        let kept = next ? `Other users (${otherList}), beatmaps, skins, settings.` : "Beatmaps, skins, settings.";
        if (isCurrent)
            kept += next ? ` You switch to ${next.name} afterwards.` : ' A fresh "Guest" is made afterwards.';
        const result = await game.dialog.choose<"export" | "delete">({
            title: `Delete ${user.name}?`,
            text: "This permanently removes this user and everything below from this browser. It can't be undone, so export a backup first if you might want it back.",
            icon: "trash",
            danger: true,
            content: tableContent(null, [
                {
                    label: "Deleted",
                    labelTone: "loss",
                    cells: [
                        cell(
                            `The user ${user.name} · ${countOf(totals.scores, "score", "scores")} and their replays · ${countOf(totals.plays, "play", "plays")} (${formatPlayTime(totals.playTimeMs)}) · picture and banner`
                        ),
                    ],
                },
                { label: "Kept", labelTone: "gain", cells: [cell(kept)] },
            ]),
            buttons: [
                { kind: "primary", id: "export", text: "Export a backup first" },
                { kind: "hold", id: "delete", text: "Hold to delete" },
                { kind: "cancel", text: "Cancel" },
            ],
        });
        if (result.choice === "export") {
            await downloadExport(game, [user.id]);
            continue;
        }
        if (result.choice !== "delete") return;
        const removed = await game.profile.remove(user.id);
        if (removed.ok) game.notifications.success(`Deleted ${user.name}.`);
        else game.notifications.error(userErrorMessage(removed.error));
        return;
    }
}
