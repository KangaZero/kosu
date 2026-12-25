/**
 * The local users in the app database's `users` store, mirrored in memory.
 *
 * Every operation returns a {@link UserResult} and never throws: expected
 * refusals (a bad or taken name, the user limit) and storage failures
 * alike come back as values, and each failure is logged exactly once by
 * {@link logUserError}. The database is the real guard against duplicates:
 * `add` refuses an existing id and the unique `nameKey` index refuses a
 * taken name, so two tabs racing to create the same name can't both win.
 */
import { isRecord } from "@/core/typeHelpers";
import { strings } from "@/localisation";
import {
    type AppDatabase,
    type AppStores,
    isConstraintError,
    NAME_KEY_INDEX,
    USER_ID_INDEX,
    type WriteTransaction,
} from "@/storage/idb";
import { isPlayEntry, type PlayEntry } from "@/storage/PlayLog";
import { DEFAULT_PLAYER_NAME, validatePlayerName } from "@/storage/profile";
import { isScoreRecord, type ScoreRecord } from "@/storage/ScoreStore";
import {
    findUserByName,
    isUserRecord,
    MAX_USERS,
    nameKeyOf,
    newUserId,
    type UserError,
    type UserId,
    type UserOperation,
    type UserRecord,
    type UserResult,
} from "@/storage/users";

/** The kv keys of a user's profile picture and banner. */
export function avatarKeyOf(id: UserId): string {
    return `profile.${id}.avatar`;
}

export function coverKeyOf(id: UserId): string {
    return `profile.${id}.cover`;
}

/** What {@link UserStore.remove} did: the user it deleted, and the Guest it made if that was the last one. */
export interface UserRemoval {
    readonly removed: UserRecord;
    readonly replacement: UserRecord | null;
}

/** What an import does to one picture: leave it, replace it, or remove it. */
export type PictureChange =
    { readonly kind: "keep" } | { readonly kind: "set"; readonly blob: Blob } | { readonly kind: "clear" };

/**
 * One user an import writes. `add` makes a new user; `merge` adds records
 * to an existing one; `replace` deletes that user's scores, replays and
 * plays first. `user` is the row as it will be stored (an existing user's
 * id, the final name), and every record already carries its id.
 */
export interface UserImportWrite {
    readonly mode: "add" | "merge" | "replace";
    readonly user: UserRecord;
    readonly scores: readonly ScoreRecord[];
    readonly plays: readonly PlayEntry[];
    readonly avatar: PictureChange;
    readonly cover: PictureChange;
}

/** Everything one import does, written in one transaction. */
export interface UserImport {
    readonly writes: readonly UserImportWrite[];
    /** Local users deleted first: empty ones whose name an imported user takes (`replace-empty`). */
    readonly removals: readonly UserReplacement[];
}

/** An empty local user an import deletes, and the imported user who takes their place (and their name). */
export interface UserReplacement {
    readonly removed: UserId;
    readonly replacedBy: UserId;
}

/** The stores a user's data lives in (one transaction covers them all). */
const USER_DATA_STORES = ["users", "scores", "replays", "plays", "kv"] as const;
type UserDataTransaction = WriteTransaction<AppStores, (typeof USER_DATA_STORES)[number]>;

/** Delete a user's scores, their replays and plays inside `transaction`. */
async function deleteRecordsOf(transaction: UserDataTransaction, id: UserId): Promise<void> {
    const scores = transaction.store("scores");
    const replays = transaction.store("replays");
    for (const row of await scores.getAllFromIndex(USER_ID_INDEX, id)) {
        const scoreId = numericIdOf(row);
        if (scoreId === null) continue;
        await replays.delete(scoreId);
        await scores.delete(scoreId);
    }
    const plays = transaction.store("plays");
    for (const row of await plays.getAllFromIndex(USER_ID_INDEX, id)) {
        const playId = numericIdOf(row);
        if (playId !== null) await plays.delete(playId);
    }
}

/** Apply one picture change inside `transaction`. */
async function writePicture(transaction: UserDataTransaction, key: string, change: PictureChange): Promise<void> {
    if (change.kind === "set") await transaction.store("kv").put(change.blob, key);
    else if (change.kind === "clear") await transaction.store("kv").delete(key);
}

/** A record as an import stores it: a new row (no id) without a replay. */
function newScoreRow(score: ScoreRecord): ScoreRecord {
    const row: ScoreRecord = { ...score, mods: [...score.mods] };
    delete row.id;
    delete row.hasReplay;
    return row;
}

function newPlayRow(play: PlayEntry): PlayEntry {
    const row: PlayEntry = { ...play, mods: [...play.mods] };
    delete row.id;
    return row;
}

/** Errors that mean "something is wrong with storage or data", as opposed to a refused request. */
const LOGGED_AS_ERRORS: ReadonlySet<UserError["code"]> = new Set(["storage-failed", "corrupt-record"]);

/** Log one failed user operation: storage and data problems as errors, refused requests as warnings. */
export function logUserError(operation: UserOperation, error: UserError): void {
    if (LOGGED_AS_ERRORS.has(error.code)) console.error(`[users] ${operation} failed: ${error.code}`, error);
    else console.warn(`[users] ${operation} refused: ${error.code}`, error);
}

function succeed<Value>(value: Value): UserResult<Value> {
    return { ok: true, value };
}

/** Log a failed operation and return it as a refusal (the one way a user operation fails). */
export function failUserOperation<Value>(operation: UserOperation, error: UserError): UserResult<Value> {
    logUserError(operation, error);
    return { ok: false, error };
}

/** The numeric `id` of a stored score or play row, or null for a row without one. */
function numericIdOf(row: unknown): number | null {
    return isRecord(row) && typeof row.id === "number" ? row.id : null;
}

/** The key to report for a corrupt user row. */
function corruptKeyOf(row: unknown): IDBValidKey {
    return isRecord(row) && typeof row.id === "string" ? row.id : "(no id)";
}

export class UserStore {
    /** Replaced, never mutated, so a caller holding the old list keeps a consistent snapshot. */
    private users: readonly UserRecord[] = [];

    constructor(
        private readonly dbSource: () => Promise<AppDatabase>,
        /** Seams for tests; production uses the real clock and crypto. */
        private readonly now: () => number = Date.now,
        private readonly makeId: () => UserId = newUserId
    ) {}

    /** Every loaded user, oldest first. */
    get all(): readonly UserRecord[] {
        return this.users;
    }

    byId(id: UserId): UserRecord | undefined {
        return this.users.find((user) => user.id === id);
    }

    /**
     * Read every stored user. A row that fails the guard is logged and
     * skipped but left in place, so its data can still be recovered. With
     * no valid user, "Guest" is created, so there is always someone to play as.
     */
    async load(): Promise<UserResult<readonly UserRecord[]>> {
        let rows: unknown[];
        try {
            rows = await (await this.dbSource()).store("users").getAll();
        } catch (cause) {
            return failUserOperation("load", { code: "storage-failed", operation: "load", cause });
        }
        const valid: UserRecord[] = [];
        for (const row of rows) {
            if (isUserRecord(row)) valid.push(row);
            else logUserError("load", { code: "corrupt-record", key: corruptKeyOf(row) });
        }
        this.users = valid.toSorted((first, second) => first.createdAt - second.createdAt);
        if (this.users.length === 0) {
            const guest = await this.create(DEFAULT_PLAYER_NAME);
            if (!guest.ok) return { ok: false, error: guest.error };
        }
        return succeed(this.users);
    }

    /** Add a user called `rawName` (validated, unique ignoring case, at most {@link MAX_USERS}). */
    async create(rawName: string): Promise<UserResult<UserRecord>> {
        if (this.users.length >= MAX_USERS)
            return failUserOperation("create", { code: "too-many-users", limit: MAX_USERS });
        const check = validatePlayerName(rawName);
        if (!check.ok) return failUserOperation("create", { code: "invalid-name", message: check.error });
        const taken = findUserByName(check.name, this.users, null);
        if (taken) return failUserOperation("create", { code: "name-taken", name: check.name, takenBy: taken.id });
        const user: UserRecord = {
            id: this.makeId(),
            name: check.name,
            nameKey: nameKeyOf(check.name),
            createdAt: this.now(),
        };
        try {
            await (await this.dbSource()).store("users").add(user);
        } catch (cause) {
            return failUserOperation("create", await this.explainWriteFailure("create", user, cause));
        }
        this.users = [...this.users, user];
        return succeed(user);
    }

    /** Rename a user. The same name is a no-op; changing only its case is allowed. */
    async rename(id: UserId, rawName: string): Promise<UserResult<UserRecord>> {
        const user = this.byId(id);
        if (!user) return failUserOperation("rename", { code: "not-found", id });
        const check = validatePlayerName(rawName);
        if (!check.ok) return failUserOperation("rename", { code: "invalid-name", message: check.error });
        if (check.name === user.name) return succeed(user);
        const taken = findUserByName(check.name, this.users, id);
        if (taken) return failUserOperation("rename", { code: "name-taken", name: check.name, takenBy: taken.id });
        const renamed: UserRecord = { ...user, name: check.name, nameKey: nameKeyOf(check.name) };
        try {
            await (await this.dbSource()).store("users").put(renamed);
        } catch (cause) {
            return failUserOperation("rename", await this.explainWriteFailure("rename", renamed, cause));
        }
        this.users = this.users.map((existing) => (existing.id === id ? renamed : existing));
        return succeed(renamed);
    }

    /**
     * Delete a user with everything that is theirs (scores, replays, plays,
     * picture, banner) in one transaction: all of it goes, or none does.
     * Removing the last user creates "Guest" in the same transaction.
     */
    async remove(id: UserId): Promise<UserResult<UserRemoval>> {
        const user = this.byId(id);
        if (!user) return failUserOperation("remove", { code: "not-found", id });
        const replacement: UserRecord | null =
            this.users.length === 1
                ? {
                      id: this.makeId(),
                      name: DEFAULT_PLAYER_NAME,
                      nameKey: nameKeyOf(DEFAULT_PLAYER_NAME),
                      createdAt: this.now(),
                  }
                : null;
        try {
            const database = await this.dbSource();
            await database.writeTogether(USER_DATA_STORES, async (transaction) => {
                await deleteRecordsOf(transaction, id);
                const keyValues = transaction.store("kv");
                await keyValues.delete(avatarKeyOf(id));
                await keyValues.delete(coverKeyOf(id));
                const users = transaction.store("users");
                await users.delete(id);
                if (replacement) await users.add(replacement);
            });
        } catch (cause) {
            return failUserOperation("remove", { code: "storage-failed", operation: "remove", cause });
        }
        const remaining = this.users.filter((existing) => existing.id !== id);
        this.users = replacement ? [...remaining, replacement] : remaining;
        return succeed({ removed: user, replacement });
    }

    /**
     * Write an import: users, their records and pictures, all in one
     * transaction, so a failure leaves everything as it was. Checked first:
     * `add` needs a free id and room under {@link MAX_USERS}; `merge` and
     * `replace` need the user to exist; the names after the import must be
     * unique; every record must pass its guard and belong to its user.
     * Resolves with every user afterwards.
     */
    async importUsers(batch: UserImport): Promise<UserResult<readonly UserRecord[]>> {
        const refusal = this.checkImport(batch);
        if (refusal) return failUserOperation("import", refusal);
        try {
            const database = await this.dbSource();
            await database.writeTogether(USER_DATA_STORES, async (transaction) => {
                const users = transaction.store("users");
                for (const { removed: id } of batch.removals) {
                    await deleteRecordsOf(transaction, id);
                    await transaction.store("kv").delete(avatarKeyOf(id));
                    await transaction.store("kv").delete(coverKeyOf(id));
                    await users.delete(id);
                }
                for (const write of batch.writes) {
                    const { id } = write.user;
                    if (write.mode === "replace") await deleteRecordsOf(transaction, id);
                    if (write.mode === "add") await users.add(write.user);
                    else await users.put(write.user);
                    for (const score of write.scores) await transaction.store("scores").add(newScoreRow(score));
                    for (const play of write.plays) await transaction.store("plays").add(newPlayRow(play));
                    await writePicture(transaction, avatarKeyOf(id), write.avatar);
                    await writePicture(transaction, coverKeyOf(id), write.cover);
                }
            });
        } catch (cause) {
            return failUserOperation("import", { code: "storage-failed", operation: "import", cause });
        }
        this.users = this.usersAfter(batch).toSorted((first, second) => first.createdAt - second.createdAt);
        return succeed(this.users);
    }

    /** The user list once `batch` is written. */
    private usersAfter(batch: UserImport): UserRecord[] {
        const written = new Map(batch.writes.map((write) => [write.user.id, write.user]));
        const removed = new Set(batch.removals.map((removal) => removal.removed));
        const kept = this.users.filter((user) => !removed.has(user.id)).map((user) => written.get(user.id) ?? user);
        const added = batch.writes.filter((write) => write.mode === "add").map((write) => write.user);
        return [...kept, ...added];
    }

    /** Why `batch` can't be written, or null when it can. */
    private checkImport(batch: UserImport): UserError | null {
        const removed = new Set(batch.removals.map((removal) => removal.removed));
        for (const id of removed) if (!this.byId(id)) return { code: "not-found", id };
        for (const write of batch.writes) {
            const { id } = write.user;
            const existing = this.byId(id);
            if (write.mode === "add" && existing && !removed.has(id)) return { code: "id-taken", id };
            if (write.mode !== "add" && (!existing || removed.has(id))) return { code: "not-found", id };
            // Checked as unknown: the caller built it, but the guard is what proves it.
            const row: unknown = write.user;
            if (!isUserRecord(row)) {
                const check = validatePlayerName(write.user.name);
                return {
                    code: "invalid-name",
                    message: check.ok ? strings().profile.nameProblems.damagedRecord : check.error,
                };
            }
            const recordsValid =
                write.scores.every((score) => isScoreRecord(score) && score.userId === id) &&
                write.plays.every((play) => isPlayEntry(play) && play.userId === id);
            if (!recordsValid) return { code: "invalid-record", userId: id };
        }
        const after = this.usersAfter(batch);
        if (after.length > MAX_USERS) return { code: "too-many-users", limit: MAX_USERS };
        const holders = new Map<string, UserId>();
        for (const user of after) {
            const holder = holders.get(user.nameKey);
            if (holder !== undefined) return { code: "name-taken", name: user.name, takenBy: holder };
            holders.set(user.nameKey, user.id);
        }
        return null;
    }

    /**
     * Turn a rejected write into the error it means. A ConstraintError is
     * an existing id or a name another tab took first (re-read so the
     * error says who has it); anything else is a storage failure.
     */
    private async explainWriteFailure(operation: UserOperation, user: UserRecord, cause: unknown): Promise<UserError> {
        if (!isConstraintError(cause)) return { code: "storage-failed", operation, cause };
        try {
            const store = (await this.dbSource()).store("users");
            if (operation === "create" && (await store.get(user.id)) !== undefined)
                return { code: "id-taken", id: user.id };
            const holders = (await store.getAllFromIndex(NAME_KEY_INDEX, user.nameKey)).filter(isUserRecord);
            const holder = holders.find((candidate) => candidate.id !== user.id);
            if (holder) return { code: "name-taken", name: user.name, takenBy: holder.id };
        } catch (readError) {
            return { code: "storage-failed", operation, cause: readError };
        }
        return { code: "storage-failed", operation, cause };
    }
}
