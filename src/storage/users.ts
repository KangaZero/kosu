/**
 * Local users: several players sharing one browser, each with their own
 * scores, plays, pictures and stats (osu! has one account per person;
 * kosu is offline, so the accounts live on this machine). Kept free of
 * the DOM, Pixi and IndexedDB so the rules can be tested on their own;
 * {@link UserStore} applies them to the database.
 *
 * A user is identified by `id`, never by name: scores link to the id, so a
 * rename keeps them. Names are still unique on one browser, ignoring case
 * (`nameKey`, enforced by a unique index on the `users` store).
 */
import { elementAt, isRecord } from "@/core/typeHelpers";
import { validatePlayerName } from "@/storage/profile";

/** A UUID (RFC 9562 version 4). */
export type UserId = string;

export interface UserRecord {
    readonly id: UserId;
    /** The display name, as validated by {@link validatePlayerName}. */
    readonly name: string;
    /** {@link nameKeyOf}(name): what the unique index compares. */
    readonly nameKey: string;
    /** When the user was created (ms since the epoch). */
    readonly createdAt: number;
}

/**
 * Most users one browser holds. kosu's own safety limit (osu! has no local
 * accounts to copy): far above a shared family or arcade machine, and it
 * stops a bug or a looping import from filling storage with users.
 */
export const MAX_USERS = 50;

/** What a {@link UserError} was doing, for the log. */
export type UserOperation = "load" | "create" | "import" | "rename" | "remove" | "switch";

/** Why a user operation was refused. Every one is logged once, by `logUserError`. */
export type UserError =
    | { readonly code: "invalid-name"; readonly message: string }
    | { readonly code: "name-taken"; readonly name: string; readonly takenBy: UserId }
    | { readonly code: "id-taken"; readonly id: UserId }
    | { readonly code: "not-found"; readonly id: UserId }
    | { readonly code: "too-many-users"; readonly limit: number }
    /** The current user can't be switched away from or removed mid-play. */
    | { readonly code: "busy"; readonly reason: "gameplay" | "editor" }
    /** An imported score or play failed its record check, or names another user; nothing was written. */
    | { readonly code: "invalid-record"; readonly userId: UserId }
    /** A stored row failed {@link isUserRecord}; it is skipped, not deleted. */
    | { readonly code: "corrupt-record"; readonly key: IDBValidKey }
    | { readonly code: "storage-failed"; readonly operation: UserOperation; readonly cause: unknown };

/** A user operation's outcome: check `ok` before reading `value`. */
export type UserResult<Value> =
    { readonly ok: true; readonly value: Value } | { readonly ok: false; readonly error: UserError };

/** What to tell the player about a refused or failed user operation. */
export function userErrorMessage(error: UserError): string {
    switch (error.code) {
        case "invalid-name":
            return error.message;
        case "name-taken":
            return `Another user on this browser is already called ${error.name}.`;
        case "id-taken":
            return "That user is already on this browser.";
        case "not-found":
            return "That user is no longer on this browser.";
        case "too-many-users":
            return `This browser can hold at most ${error.limit} users.`;
        case "busy":
            return error.reason === "gameplay" ? "Finish or quit the current play first." : "Close the editor first.";
        case "invalid-record":
            return "A score or play in that file is damaged, so nothing was imported.";
        case "corrupt-record":
            return "A saved user is damaged and was skipped.";
        case "storage-failed":
            return "Your users could not be saved.";
    }
}

/**
 * The form two names are compared in: NFKC folds look-alikes (full-width
 * "ＫａｎｇａＺｅｒｏ" is "KangaZero"), then case is ignored.
 */
export function nameKeyOf(name: string): string {
    return name.normalize("NFKC").toLowerCase();
}

/** RFC 9562 version-4 UUID text: 8-4-4-4-12 hex digits, version 4, variant 10xx. */
const UUID_V4_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A stored or imported user row, checked field by field (the name must already be in its validated form). */
export function isUserRecord<Value>(value: Value): value is Value & UserRecord {
    if (!isRecord(value)) return false;
    const { id, name, nameKey, createdAt } = value;
    if (typeof id !== "string" || !UUID_V4_PATTERN.test(id)) return false;
    if (typeof name !== "string") return false;
    const check = validatePlayerName(name);
    return (
        check.ok &&
        check.name === name &&
        nameKey === nameKeyOf(name) &&
        typeof createdAt === "number" &&
        Number.isFinite(createdAt)
    );
}

/** The user (other than `exceptId`) whose name compares equal to `name`, if any. */
export function findUserByName(
    name: string,
    users: readonly UserRecord[],
    exceptId: UserId | null
): UserRecord | undefined {
    const key = nameKeyOf(name);
    return users.find((user) => user.id !== exceptId && user.nameKey === key);
}

/** Bytes in a UUID. */
const UUID_BYTES = 16;
/** The byte holding the version nibble, and the byte holding the variant bits (RFC 9562 §5.4). */
const UUID_VERSION_BYTE = 6;
const UUID_VARIANT_BYTE = 8;
/** Keeps a byte's low nibble, before the version is set. */
const LOW_NIBBLE_MASK = 0x0f;
/** Version 4 (random) in the high nibble. */
const UUID_VERSION_4 = 0x40;
/** Keeps a byte's low six bits, before the variant is set. */
const LOW_SIX_BITS_MASK = 0x3f;
/** Variant 10xx (RFC 9562). */
const UUID_VARIANT_RFC9562 = 0x80;
const HEX_RADIX = 16;
/** Hex digits per byte. */
const HEX_DIGITS_PER_BYTE = 2;
/** Bytes per field of the UUID text layout (RFC 9562 §4): time_low, time_mid, time_high, clock_seq; node is the rest. */
const TIME_LOW_BYTES = 4;
const TIME_MID_BYTES = 2;
const TIME_HIGH_BYTES = 2;
const CLOCK_SEQ_BYTES = 2;
/** Byte offsets where a "-" goes: after each field but the last. */
const UUID_GROUP_STARTS: ReadonlySet<number> = new Set([
    TIME_LOW_BYTES,
    TIME_LOW_BYTES + TIME_MID_BYTES,
    TIME_LOW_BYTES + TIME_MID_BYTES + TIME_HIGH_BYTES,
    TIME_LOW_BYTES + TIME_MID_BYTES + TIME_HIGH_BYTES + CLOCK_SEQ_BYTES,
]);

/** The randomness a user id needs: `crypto`, or a fake in tests. */
export type UuidSource = Pick<Crypto, "getRandomValues"> & { readonly randomUUID?: () => string };

/**
 * A new user id. `crypto.randomUUID` exists only in secure contexts (MDN),
 * and `just dev-host` serves the LAN over plain HTTP, where
 * `getRandomValues` is the one crypto method available: build the same
 * version-4 UUID from it there.
 */
export function newUserId(source: UuidSource = globalThis.crypto): UserId {
    if (source.randomUUID) return source.randomUUID();
    const bytes = source.getRandomValues(new Uint8Array(UUID_BYTES));
    bytes[UUID_VERSION_BYTE] = (elementAt(bytes, UUID_VERSION_BYTE) & LOW_NIBBLE_MASK) | UUID_VERSION_4;
    bytes[UUID_VARIANT_BYTE] = (elementAt(bytes, UUID_VARIANT_BYTE) & LOW_SIX_BITS_MASK) | UUID_VARIANT_RFC9562;
    let text = "";
    for (const [index, byte] of bytes.entries()) {
        if (UUID_GROUP_STARTS.has(index)) text += "-";
        text += byte.toString(HEX_RADIX).padStart(HEX_DIGITS_PER_BYTE, "0");
    }
    return text;
}
