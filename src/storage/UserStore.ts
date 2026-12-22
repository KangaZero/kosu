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
import { type AppDatabase, isConstraintError, NAME_KEY_INDEX, USER_ID_INDEX } from "@/storage/idb";
import { DEFAULT_PLAYER_NAME, validatePlayerName } from "@/storage/profile";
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
            await database.writeTogether(["users", "scores", "replays", "plays", "kv"], async (transaction) => {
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
