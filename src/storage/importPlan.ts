/**
 * The rules an import follows before anything is written (plan rounds 4–9):
 * which local user a file's user lands in (the id × name check), which of
 * the file's records are new, and a free name for a user whose name is
 * taken. Pure, so the import dialogs and the tests share one set of rules.
 */
import { PLAYER_NAME_MAX } from "@/storage/profile";
import { findUserByName, type UserId, type UserRecord } from "@/storage/users";

/**
 * Where a file's user lands, from comparing its id and name with every
 * local user (names trimmed and case-insensitive):
 *
 * | id \ name          | same user       | another user               | nobody   |
 * | ------------------ | --------------- | -------------------------- | -------- |
 * | matches a user     | `update` (A)    | `name-taken`, target (E)   | `renamed` (B) |
 * | matches nobody     | —               | `name-taken` (E), or `replace-empty` | `new` |
 *
 * `replace-empty`: the name belongs to a local user with no scores and no
 * plays (a fresh Guest); there is nothing to lose, so it is replaced
 * without asking.
 */
export type ImportMatch =
    | { readonly kind: "new" }
    | { readonly kind: "update"; readonly target: UserRecord }
    | { readonly kind: "renamed"; readonly target: UserRecord }
    | { readonly kind: "name-taken"; readonly holder: UserRecord; readonly target: UserRecord | null }
    | { readonly kind: "replace-empty"; readonly holder: UserRecord };

/** Classify one file user against the local users; `isEmpty` says whether a local user has no scores and no plays. */
export function matchImportedUser(
    imported: { readonly id: UserId; readonly name: string },
    locals: readonly UserRecord[],
    isEmpty: (id: UserId) => boolean
): ImportMatch {
    const target = locals.find((user) => user.id === imported.id) ?? null;
    const holder = findUserByName(imported.name, locals, null) ?? null;
    if (target) {
        if (holder === null) return { kind: "renamed", target };
        if (holder.id === target.id) return { kind: "update", target };
        return { kind: "name-taken", holder, target };
    }
    if (holder === null) return { kind: "new" };
    return isEmpty(holder.id) ? { kind: "replace-empty", holder } : { kind: "name-taken", holder, target: null };
}

/** What makes two scores or two plays the same record (plan: beatmap + date + score). */
export interface RecordIdentity {
    readonly beatmapKey: string;
    readonly date: number;
    readonly score: number;
}

/** Joins the identity's parts: NUL can't occur in a beatmap key, so two different records never share one. */
const IDENTITY_SEPARATOR = "\u0000";

function identityOf(record: RecordIdentity): string {
    return [record.beatmapKey, record.date, record.score].join(IDENTITY_SEPARATOR);
}

/**
 * The incoming records that `existing` doesn't already hold, each once:
 * what a merge adds. A merge is a union, so nothing in `existing` is ever
 * dropped and local pp can only stay or rise.
 */
export function missingRecords<Item extends RecordIdentity>(
    existing: readonly RecordIdentity[],
    incoming: readonly Item[]
): Item[] {
    const seen = new Set(existing.map(identityOf));
    const missing: Item[] = [];
    for (const record of incoming) {
        const identity = identityOf(record);
        if (seen.has(identity)) continue;
        seen.add(identity);
        missing.push(record);
    }
    return missing;
}

/** The first suffix tried for a taken name: lazer-style "KangaZero 2". */
const FIRST_NAME_SUFFIX = 2;

/**
 * `name` with the lowest " 2", " 3"… suffix no local user has, the base cut
 * so the whole stays within {@link PLAYER_NAME_MAX} characters (as a player
 * counts them: an emoji is one).
 */
export function freeNameFor(name: string, users: readonly UserRecord[]): string {
    const characters = [...name];
    for (let suffix = FIRST_NAME_SUFFIX; ; suffix++) {
        const ending = ` ${suffix}`;
        const base = characters
            .slice(0, PLAYER_NAME_MAX - ending.length)
            .join("")
            .trimEnd();
        const candidate = `${base}${ending}`;
        if (!findUserByName(candidate, users, null)) return candidate;
    }
}

/**
 * The newest attempt in `plays` that is later than the backup (the plan's
 * "you've played since then" line), or null when there is none.
 */
export function latestPlaySince(exportedAt: number, plays: readonly { readonly date: number }[]): number | null {
    let latest: number | null = null;
    for (const play of plays) if (play.date > exportedAt && (latest === null || play.date > latest)) latest = play.date;
    return latest;
}
