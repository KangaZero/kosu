/**
 * Export and import of local users (plan PR 3): turns the stores' records
 * into a `kosu-user-data` file and back. The file format and its checks
 * live in {@link parseUserExport} / {@link buildUserExport}, the
 * id × name rules in `importPlan`, and the one-transaction write in
 * {@link UserStore.importUsers}; this class gathers the records, applies
 * the importer's choices, and reloads the stores afterwards.
 */
import type { ProfileManager } from "@/app/Profile";
import { blobToDataUrl, dataUrlToBlob } from "@/core/base64";
import { downloadBlob, safeFilename } from "@/core/download";
import { ImportedPerformance, type ScoreBeatmapSource } from "@/gameplay/importedPerformance";
import { strings } from "@/localisation";
import { type GameSettings, transferableSettings } from "@/settings/Settings";
import type { AppDatabase } from "@/storage/idb";
import { type ImportMatch, matchImportedUser, missingRecords } from "@/storage/importPlan";
import type { PlayEntry, PlayLog } from "@/storage/PlayLog";
import { validatePlayerName } from "@/storage/profile";
import type { ScoreRecord, ScoreStore } from "@/storage/ScoreStore";
import {
    avatarKeyOf,
    coverKeyOf,
    failUserOperation,
    type PictureChange,
    type UserImportWrite,
    type UserReplacement,
} from "@/storage/UserStore";
import {
    buildUserExport,
    type ExportSource,
    type ImportedUser,
    type ParsedUserExport,
    parseUserExportText,
    type UserExportFile,
    type UserExportParse,
} from "@/storage/userExport";
import { nameKeyOf, newUserId, type UserId, type UserRecord, type UserResult } from "@/storage/users";

/** Binary size units: bytes per kilobyte, and kilobytes per megabyte. */
const BINARY_UNIT_FACTOR = 1024;
/**
 * The largest file an import reads (MB, then bytes). A heavy player's
 * export is a few MB (thousands of scores, tens of thousands of plays);
 * this leaves room for many users while refusing a wrong file before
 * reading it into memory.
 */
const MAX_IMPORT_MEGABYTES = 200;
export const MAX_IMPORT_BYTES = MAX_IMPORT_MEGABYTES * BINARY_UNIT_FACTOR * BINARY_UNIT_FACTOR;

/** The characters of an ISO timestamp that are its date (YYYY-MM-DD), for the file name. */
const ISO_DATE_LENGTH = 10;

/** What an importer decided for one user in the file. */
export type ImportChoice =
    | { readonly action: "skip" }
    /** A new local user; `replacing` is an empty local user whose place (and name) they take. */
    | { readonly action: "add"; readonly name: string; readonly replacing: UserId | null }
    /** Add the file's records this user doesn't have; pictures come from the file when it has them. */
    | { readonly action: "merge"; readonly target: UserId; readonly name: string }
    /** Delete this user's scores, replays and plays, then write the file's; pictures become the file's. */
    | { readonly action: "replace"; readonly target: UserId; readonly name: string };

/** What an import wrote for one user. */
export interface ImportedUserOutcome {
    readonly user: UserRecord;
    readonly mode: UserImportWrite["mode"];
    readonly scoresAdded: number;
    readonly playsAdded: number;
    /** The user's picture (banner) became the file's: a different image, not the same one again. */
    readonly newAvatar: boolean;
    readonly newCover: boolean;
}

export interface ImportOutcome {
    readonly users: readonly ImportedUserOutcome[];
    /** Pictures in the file that couldn't be decoded: the user keeps their current picture. */
    readonly picturesSkipped: number;
    /** Scores whose pp claimed more than their hits are worth on the library's beatmap: lowered to that. */
    readonly ppLowered: number;
    /** Settings the import changed (0 when it didn't import settings). */
    readonly settingsChanged: number;
}

export interface UserDataSources {
    readonly profile: ProfileManager;
    readonly scores: ScoreStore;
    readonly plays: PlayLog;
    readonly settings: GameSettings;
    readonly database: () => Promise<AppDatabase>;
    /** The library's beatmap for a score, to check the pp an import claims. */
    readonly beatmaps: ScoreBeatmapSource;
}

/** `records` stamped with `userId` (an imported user's records follow them to their local id). */
function stampedWith<Item extends { userId: UserId }>(records: readonly Item[], userId: UserId): Item[] {
    return records.map((record) => ({ ...record, userId }));
}

export class UserData {
    constructor(
        private readonly sources: UserDataSources,
        /** Seams for tests; production uses the real clock and crypto. */
        private readonly now: () => number = Date.now,
        private readonly makeId: () => UserId = newUserId
    ) {}

    // ── Export ──

    /** The export file for `ids` (in that order): their records and pictures, plus the shared settings. */
    async exportFile(ids: readonly UserId[]): Promise<UserExportFile> {
        const { profile, scores, plays, settings } = this.sources;
        await plays.init();
        const exported: ExportSource[] = [];
        for (const id of ids) {
            const user = profile.users.value.find((candidate) => candidate.id === id);
            if (!user) continue;
            exported.push({
                user,
                avatar: await this.pictureDataUrl(avatarKeyOf(id)),
                cover: await this.pictureDataUrl(coverKeyOf(id)),
                scores: await scores.forUser(id),
                plays: plays.forUser(id),
            });
        }
        return buildUserExport(exported, transferableSettings(settings.toJSON()), this.now());
    }

    /** The file name an export is offered under: the user's name for one user, the date always. */
    fileNameOf(file: UserExportFile): string {
        const date = file.exportedAt.slice(0, ISO_DATE_LENGTH);
        const [only] = file.users;
        const stem = file.users.length === 1 && only ? `kosu-${only.name}-${date}` : `kosu-users-${date}`;
        return `${safeFilename(stem, `kosu-users-${date}`)}.json`;
    }

    /** Offer the export as a JSON download. */
    download(file: UserExportFile): void {
        downloadBlob(new Blob([JSON.stringify(file)], { type: "application/json" }), this.fileNameOf(file));
    }

    /** Whether a local user has a picture and a banner stored (import card A compares them with the file's). */
    async picturesOf(id: UserId): Promise<{ readonly avatar: boolean; readonly cover: boolean }> {
        return {
            avatar: (await this.storedPicture(avatarKeyOf(id))) !== null,
            cover: (await this.storedPicture(coverKeyOf(id))) !== null,
        };
    }

    /**
     * Whether a merge would give local user `target` a picture or banner it
     * doesn't have: the file has one, and it isn't the stored one. Data URLs
     * compare byte for byte (`blobToDataUrl` writes them one way only).
     */
    async picturesNewFor(
        user: ImportedUser,
        target: UserId
    ): Promise<{ readonly avatar: boolean; readonly cover: boolean }> {
        return {
            avatar: user.avatar !== null && user.avatar !== (await this.pictureDataUrl(avatarKeyOf(target))),
            cover: user.cover !== null && user.cover !== (await this.pictureDataUrl(coverKeyOf(target))),
        };
    }

    /** A stored picture as a data URL, or null when there is none or it isn't an image blob. */
    private async pictureDataUrl(key: string): Promise<string | null> {
        const stored = await this.storedPicture(key);
        return stored ? blobToDataUrl(stored) : null;
    }

    /** A stored picture, or null when there is none, it isn't an image blob, or it can't be read. */
    private async storedPicture(key: string): Promise<Blob | null> {
        let stored: unknown;
        try {
            stored = await (await this.sources.database()).store("kv").get(key);
        } catch (error) {
            console.warn(`[user data] reading ${key} failed; treated as missing`, error);
            return null;
        }
        return stored instanceof Blob && stored.type.startsWith("image/") ? stored : null;
    }

    // ── Import ──

    /** Read and check a picked file; nothing is written. */
    async readFile(file: Blob): Promise<UserExportParse> {
        if (file.size > MAX_IMPORT_BYTES)
            return { ok: false, error: { path: "", message: strings().profile.exportFile.problems.tooLarge } };
        return parseUserExportText(await file.text(), this.now());
    }

    /** Where each of the file's users lands (the id × name check), in file order. */
    async matches(parsed: ParsedUserExport): Promise<ImportMatch[]> {
        const { profile, scores, plays } = this.sources;
        await plays.init();
        const scored = new Set((await scores.all()).map((score) => score.userId));
        const isEmpty = (id: UserId): boolean => !scored.has(id) && plays.forUser(id).length === 0;
        return parsed.users.map((user) => matchImportedUser(user, profile.users.value, isEmpty));
    }

    /** The file user's scores and plays that local user `target` doesn't have yet (what a merge adds). */
    async newRecordsFor(
        user: ImportedUser,
        target: UserId
    ): Promise<{ readonly scores: ScoreRecord[]; readonly plays: PlayEntry[] }> {
        const { scores, plays } = this.sources;
        await plays.init();
        return {
            scores: missingRecords(await scores.forUser(target), stampedWith(user.scores, target)),
            plays: missingRecords(plays.forUser(target), stampedWith(user.plays, target)),
        };
    }

    /** Local user `target`'s scores and plays that the file user doesn't have (what a replace deletes for good). */
    async recordsLostBy(
        user: ImportedUser,
        target: UserId
    ): Promise<{ readonly scores: ScoreRecord[]; readonly plays: PlayEntry[] }> {
        const { scores, plays } = this.sources;
        await plays.init();
        return {
            scores: missingRecords(stampedWith(user.scores, target), await scores.forUser(target)),
            plays: missingRecords(stampedWith(user.plays, target), plays.forUser(target)),
        };
    }

    /**
     * Write the importer's choices (one per file user, in file order) in one
     * transaction, then reload the scores and plays. Settings are applied
     * only when asked, and never this browser's own state.
     */
    async apply(
        parsed: ParsedUserExport,
        choices: readonly ImportChoice[],
        importSettings: boolean
    ): Promise<UserResult<ImportOutcome>> {
        const writes: UserImportWrite[] = [];
        const removals: UserReplacement[] = [];
        const counter = { picturesSkipped: 0 };
        const performance = new ImportedPerformance(this.sources.beatmaps);
        let ppLowered = 0;
        for (const [index, user] of parsed.users.entries()) {
            const choice = choices[index] ?? { action: "skip" };
            if (choice.action === "skip") continue;
            const name = validatePlayerName(choice.name);
            if (!name.ok) return failUserOperation("import", { code: "invalid-name", message: name.error });
            const write = await this.writeFor(user, choice, name.name, writes, counter);
            if (!write.ok) return write;
            const checked = await performance.check(write.value.scores);
            ppLowered += checked.lowered;
            writes.push({ ...write.value, scores: checked.scores });
            if (choice.action === "add" && choice.replacing !== null)
                removals.push({ removed: choice.replacing, replacedBy: write.value.user.id });
        }
        const result = await this.sources.profile.importUsers({ writes, removals });
        if (!result.ok) return result;
        await this.sources.scores.reload();
        await this.sources.plays.reload();
        const settingsChanged = importSettings ? this.importSettings(parsed) : 0;
        return {
            ok: true,
            value: {
                users: writes.map((write) => ({
                    user: write.user,
                    mode: write.mode,
                    scoresAdded: write.scores.length,
                    playsAdded: write.plays.length,
                    newAvatar: write.avatar.kind === "set",
                    newCover: write.cover.kind === "set",
                })),
                picturesSkipped: counter.picturesSkipped,
                ppLowered,
                settingsChanged,
            },
        };
    }

    /** The file's settings that importing them would change on this browser (never its own state). */
    settingsChangesFrom(parsed: ParsedUserExport): string[] {
        return parsed.settings ? this.sources.settings.changesFrom(transferableSettings(parsed.settings)) : [];
    }

    /** Apply the file's settings (never this browser's own state); returns how many changed. */
    importSettings(parsed: ParsedUserExport): number {
        const changed = this.settingsChangesFrom(parsed).length;
        if (parsed.settings) this.sources.settings.apply(transferableSettings(parsed.settings));
        return changed;
    }

    /** The write one choice makes. */
    private async writeFor(
        user: ImportedUser,
        choice: Exclude<ImportChoice, { action: "skip" }>,
        name: string,
        earlier: readonly UserImportWrite[],
        counter: { picturesSkipped: number }
    ): Promise<UserResult<UserImportWrite>> {
        const picture = (dataUrl: string | null, absent: PictureChange): PictureChange => {
            if (dataUrl === null) return absent;
            const blob = dataUrlToBlob(dataUrl);
            if (blob) return { kind: "set", blob };
            counter.picturesSkipped++;
            console.warn(`[user data] a picture of ${user.name} couldn't be decoded; the current one stays`);
            return { kind: "keep" };
        };
        if (choice.action === "add") {
            const taken = (id: UserId): boolean =>
                this.sources.profile.users.value.some((local) => local.id === id) ||
                earlier.some((write) => write.user.id === id);
            const id = taken(user.id) ? this.makeId() : user.id;
            return {
                ok: true,
                value: {
                    mode: "add",
                    user: { id, name, nameKey: nameKeyOf(name), createdAt: user.createdAt },
                    scores: stampedWith(user.scores, id),
                    plays: stampedWith(user.plays, id),
                    avatar: picture(user.avatar, { kind: "keep" }),
                    cover: picture(user.cover, { kind: "keep" }),
                },
            };
        }
        const target = this.sources.profile.users.value.find((local) => local.id === choice.target);
        if (!target) return failUserOperation("import", { code: "not-found", id: choice.target });
        const renamed: UserRecord = { ...target, name, nameKey: nameKeyOf(name) };
        if (choice.action === "merge") {
            const missing = await this.newRecordsFor(user, target.id);
            const fresh = await this.picturesNewFor(user, target.id);
            return {
                ok: true,
                value: {
                    mode: "merge",
                    user: renamed,
                    scores: missing.scores,
                    plays: missing.plays,
                    // The same picture again is kept, not rewritten, so the outcome counts only real changes.
                    avatar: fresh.avatar ? picture(user.avatar, { kind: "keep" }) : { kind: "keep" },
                    cover: fresh.cover ? picture(user.cover, { kind: "keep" }) : { kind: "keep" },
                },
            };
        }
        return {
            ok: true,
            value: {
                mode: "replace",
                user: renamed,
                scores: stampedWith(user.scores, target.id),
                plays: stampedWith(user.plays, target.id),
                avatar: picture(user.avatar, { kind: "clear" }),
                cover: picture(user.cover, { kind: "clear" }),
            },
        };
    }
}
