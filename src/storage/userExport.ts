/**
 * The user data export file (`kosu-user-data`, version 1): local users with
 * their pictures, scores and play log, plus the shared settings. kosu is
 * offline, so this file is how a player moves to another browser or keeps
 * a backup (plan round 3: everything View profile shows).
 *
 * The file holds raw records only; every statistic is recomputed from them.
 * Each user's `summary` is a readable snapshot that import ignores, so an
 * edited summary changes nothing. Timestamps in the file are ISO 8601 UTC
 * (round 10); the database keeps epoch ms, converted at this edge.
 *
 * {@link parseUserExport} checks a file field by field before anything is
 * written, and names the first bad field, so a damaged file is refused
 * whole and never half-imported.
 */
import { isOneOf, isRecord } from "@/core/typeHelpers";
import { MILLISECONDS_PER_DAY } from "@/core/units";
import { isModAcronym, type ModAcronym } from "@/gameplay/mods";
import { GAMEPLAY_MECHANICS } from "@/gameplay/scoring/mechanics";
import { type CountedGrade, type MonthlyPlays, type MostPlayed, userStatisticsOf } from "@/gameplay/userStatistics";
import { type Strings, strings } from "@/localisation";
import { isPlayEntry, PLAY_OUTCOMES, type PlayEntry } from "@/storage/PlayLog";
import { validatePlayerName } from "@/storage/profile";
import { GRADES, isScoreRecord, type ScoreRecord, storedModSettings } from "@/storage/ScoreStore";
import { isUserRecord, nameKeyOf, type UserId, type UserRecord } from "@/storage/users";

/** The file's `format` value: what tells a kosu export from any other JSON. */
export const USER_EXPORT_FORMAT = "kosu-user-data";
/** The file layout this build writes and reads. */
export const USER_EXPORT_VERSION = 1;

/**
 * How far ahead of this browser's clock a file's timestamps may be: the
 * device that exported it may have its clock set a little ahead. Anything
 * further is refused as a future date (plan: "the date isn't in the future").
 */
const CLOCK_SKEW_TOLERANCE_MS = MILLISECONDS_PER_DAY;

/** ISO 8601 in UTC as `Date.prototype.toISOString` writes it (seconds and the fraction optional on read). */
const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;

/** A picture as the file stores it: a base64 `data:` URL of an image type kosu decodes. */
const PICTURE_DATA_URL_PATTERN = /^data:image\/(png|jpeg|webp|gif|bmp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** A score in the file: the stored record without its row id or replay flag (replays aren't exported), dated in ISO. */
export type ExportedScore = Omit<ScoreRecord, "id" | "hasReplay" | "date"> & { date: string };

/** An attempt in the file: the stored play-log entry without its row id, dated in ISO. */
export type ExportedPlay = Omit<PlayEntry, "id" | "date"> & { date: string };

/** A readable snapshot of one user's statistics when the file was made. Import ignores it. */
export interface ExportSummary {
    localPp: number;
    /** Weighted accuracy, 0..100. */
    accuracy: number;
    playCount: number;
    playTimeMs: number;
    rankedScore: number;
    totalScore: number;
    totalHits: number;
    hitsPerPlay: number;
    maximumCombo: number;
    grades: Record<CountedGrade, number>;
    monthlyPlayCounts: MonthlyPlays[];
    mostPlayed: MostPlayed[];
}

export interface ExportedUser {
    id: UserId;
    name: string;
    createdAt: string;
    /** The profile picture (a base64 `data:` URL), or null for the default. */
    avatar: string | null;
    /** The banner (a base64 `data:` URL), or null for the default. */
    cover: string | null;
    summary: ExportSummary;
}

export interface UserExportFile {
    format: typeof USER_EXPORT_FORMAT;
    version: typeof USER_EXPORT_VERSION;
    exportedAt: string;
    users: ExportedUser[];
    /** The shared settings (preferences only: see `transferableSettings`). */
    settings: Record<string, unknown>;
    /** Every exported user's scores; each names its user by `userId`. */
    scores: ExportedScore[];
    /** Every exported user's attempts; each names its user by `userId`. */
    plays: ExportedPlay[];
}

/** One user to put in a file: their record, pictures already encoded, and their records. */
export interface ExportSource {
    readonly user: UserRecord;
    readonly avatar: string | null;
    readonly cover: string | null;
    readonly scores: readonly ScoreRecord[];
    readonly plays: readonly PlayEntry[];
}

/** `ms` (epoch) as the file writes timestamps. */
export function isoOf(epochMs: number): string {
    return new Date(epochMs).toISOString();
}

function summaryOf(source: ExportSource): ExportSummary {
    const statistics = userStatisticsOf(source.user.id, source.plays, source.scores);
    return {
        localPp: statistics.performance.pp,
        accuracy: statistics.performance.accuracy,
        playCount: statistics.playCount,
        playTimeMs: statistics.playTimeMs,
        rankedScore: statistics.rankedScore,
        totalScore: statistics.totalScore,
        totalHits: statistics.totalHits,
        hitsPerPlay: statistics.hitsPerPlay,
        maximumCombo: statistics.maximumCombo,
        grades: statistics.grades,
        monthlyPlayCounts: statistics.monthlyPlayCounts,
        mostPlayed: statistics.mostPlayed,
    };
}

function exportedScoreOf(score: ScoreRecord): ExportedScore {
    const exported: ExportedScore & Partial<Pick<ScoreRecord, "id" | "hasReplay">> = {
        ...score,
        mods: [...score.mods],
        date: isoOf(score.date),
    };
    delete exported.id;
    delete exported.hasReplay;
    return exported;
}

function exportedPlayOf(play: PlayEntry): ExportedPlay {
    const exported: ExportedPlay & Partial<Pick<PlayEntry, "id">> = {
        ...play,
        mods: [...play.mods],
        date: isoOf(play.date),
    };
    delete exported.id;
    return exported;
}

/** The file for `sources` (in order), with `settings` already reduced to what may leave this browser. */
export function buildUserExport(
    sources: readonly ExportSource[],
    settings: Record<string, unknown>,
    now: number
): UserExportFile {
    return {
        format: USER_EXPORT_FORMAT,
        version: USER_EXPORT_VERSION,
        exportedAt: isoOf(now),
        users: sources.map((source) => ({
            id: source.user.id,
            name: source.user.name,
            createdAt: isoOf(source.user.createdAt),
            avatar: source.avatar,
            cover: source.cover,
            summary: summaryOf(source),
        })),
        settings,
        scores: sources.flatMap((source) => source.scores.map(exportedScoreOf)),
        plays: sources.flatMap((source) => source.plays.map(exportedPlayOf)),
    };
}

// ── Reading a file ──

/** A user read from a file, with their records in the database's form (epoch ms, no row ids). */
export interface ImportedUser {
    readonly id: UserId;
    readonly name: string;
    readonly createdAt: number;
    readonly avatar: string | null;
    readonly cover: string | null;
    readonly scores: readonly ScoreRecord[];
    readonly plays: readonly PlayEntry[];
}

export interface ParsedUserExport {
    readonly exportedAt: number;
    readonly users: readonly ImportedUser[];
    /** The file's settings, or null when it has none. Not yet applied: the importer chooses. */
    readonly settings: Record<string, unknown> | null;
}

/** Why a file was refused: the first bad field (`scores[12].accuracy`), and what is wrong with it. */
export interface ExportFileError {
    /** Empty when the problem is the file as a whole (not JSON, say). */
    readonly path: string;
    /** What is wrong, in the page's language (read when the file was checked). */
    readonly message: string;
}

export type UserExportParse =
    { readonly ok: true; readonly value: ParsedUserExport } | { readonly ok: false; readonly error: ExportFileError };

/** The refusal as one sentence: "scores[12].accuracy must be a number from 0 to 1." */
export function exportFileErrorMessage(error: ExportFileError): string {
    return strings().profile.exportFile.sentence(error.path, error.message);
}

/** The refusal reasons in the page's language, read when a file is checked (never at module load). */
function problems(): Strings["profile"]["exportFile"]["problems"] {
    return strings().profile.exportFile.problems;
}

/** Thrown inside the reader and turned into an {@link ExportFileError} at its edge: nothing escapes {@link parseUserExport}. */
class InvalidField extends Error {
    constructor(
        readonly path: string,
        readonly reason: string
    ) {
        super(`${path} ${reason}`);
    }
}

/** Reads one object's fields, naming each bad one by its path in the file. */
class FieldReader {
    constructor(
        private readonly row: Record<string, unknown>,
        private readonly path: string,
        private readonly now: number
    ) {}

    private fail(field: string, reason: string): never {
        throw new InvalidField(`${this.path}.${field}`, reason);
    }

    has(field: string): boolean {
        return this.row[field] !== undefined;
    }

    text(field: string): string {
        const value = this.row[field];
        if (typeof value !== "string") this.fail(field, problems().text);
        return value;
    }

    filledText(field: string): string {
        const value = this.text(field);
        if (value === "") this.fail(field, problems().notEmpty);
        return value;
    }

    flag(field: string): boolean {
        const value = this.row[field];
        if (typeof value !== "boolean") this.fail(field, problems().flag);
        return value;
    }

    /** A finite number ≥ 0 (scores, pp, play time). */
    amount(field: string): number {
        const value = this.row[field];
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) this.fail(field, problems().amount);
        return value;
    }

    /** A whole number ≥ 0 (hit counts, combos, ids). */
    count(field: string): number {
        const value = this.amount(field);
        if (!Number.isInteger(value)) this.fail(field, problems().whole);
        return value;
    }

    unit(field: string): number {
        const value = this.row[field];
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1)
            this.fail(field, problems().unit);
        return value;
    }

    oneOf<const Member extends string>(field: string, members: readonly Member[]): Member {
        const value = this.row[field];
        if (!isOneOf(members, value)) this.fail(field, problems().oneOf(members));
        return value;
    }

    mods(field: string): ModAcronym[] {
        const value = this.row[field];
        if (!Array.isArray(value)) this.fail(field, problems().mods);
        const mods: ModAcronym[] = [];
        for (const [index, mod] of value.entries()) {
            if (!isModAcronym(mod)) throw new InvalidField(`${this.path}.${field}[${index}]`, problems().unknownMod);
            mods.push(mod);
        }
        return mods;
    }

    /** An ISO 8601 UTC timestamp, not in the future: as epoch ms. */
    date(field: string): number {
        const value = this.row[field];
        const epochMs = typeof value === "string" && ISO_UTC_PATTERN.test(value) ? Date.parse(value) : Number.NaN;
        if (!Number.isFinite(epochMs)) this.fail(field, problems().date);
        if (epochMs > this.now + CLOCK_SKEW_TOLERANCE_MS) this.fail(field, problems().future);
        return epochMs;
    }

    /** A picture `data:` URL, or null. */
    picture(field: string): string | null {
        const value = this.row[field];
        if (value === null || value === undefined) return null;
        if (typeof value !== "string" || !PICTURE_DATA_URL_PATTERN.test(value)) this.fail(field, problems().picture);
        return value;
    }

    record(field: string): Record<string, unknown> {
        const value = this.row[field];
        if (!isRecord(value)) this.fail(field, problems().object);
        return value;
    }

    /** A field present only on some records: read with `read` when it is there. */
    optional<Value>(field: string, read: (field: string) => Value): Value | undefined {
        return this.has(field) ? read.call(this, field) : undefined;
    }
}

/** The array at `field` of the top-level object, each element an object. */
function objectList(file: Record<string, unknown>, field: string): Record<string, unknown>[] {
    const value = file[field];
    if (!Array.isArray(value)) throw new InvalidField(field, problems().list);
    return value.map((element, index) => {
        if (!isRecord(element)) throw new InvalidField(`${field}[${index}]`, problems().object);
        return element;
    });
}

function readUser(row: Record<string, unknown>, path: string, now: number): ImportedUser {
    const fields = new FieldReader(row, path, now);
    const id = fields.text("id");
    const rawName = fields.text("name");
    const check = validatePlayerName(rawName);
    if (!check.ok) throw new InvalidField(`${path}.name`, problems().unusableName(check.error));
    const createdAt = fields.date("createdAt");
    const candidate: UserRecord = { id, name: check.name, nameKey: nameKeyOf(check.name), createdAt };
    if (!isUserRecord(candidate)) throw new InvalidField(`${path}.id`, problems().uuid);
    return {
        id,
        name: check.name,
        createdAt,
        avatar: fields.picture("avatar"),
        cover: fields.picture("cover"),
        scores: [],
        plays: [],
    };
}

function readScore(row: Record<string, unknown>, path: string, now: number): ScoreRecord {
    const fields = new FieldReader(row, path, now);
    const mods = fields.mods("mods");
    const modSettings = fields.optional("modSettings", fields.record);
    const countGeki = fields.optional("countGeki", fields.count);
    const countKatu = fields.optional("countKatu", fields.count);
    const perfect = fields.optional("perfect", fields.flag);
    const legacy = fields.optional("legacy", fields.flag);
    const mechanics = fields.has("mechanics") ? fields.oneOf("mechanics", GAMEPLAY_MECHANICS) : undefined;
    const pp = fields.optional("pp", fields.amount);
    const score: ScoreRecord = {
        beatmapKey: fields.filledText("beatmapKey"),
        beatmapId: fields.count("beatmapId"),
        setId: fields.count("setId"),
        title: fields.text("title"),
        artist: fields.text("artist"),
        version: fields.text("version"),
        creator: fields.text("creator"),
        mods,
        score: fields.amount("score"),
        accuracy: fields.unit("accuracy"),
        maxCombo: fields.count("maxCombo"),
        count300: fields.count("count300"),
        count100: fields.count("count100"),
        count50: fields.count("count50"),
        countMiss: fields.count("countMiss"),
        grade: fields.oneOf("grade", GRADES),
        passed: fields.flag("passed"),
        date: fields.date("date"),
        player: fields.text("player"),
        userId: fields.filledText("userId"),
        ...(countGeki !== undefined && { countGeki }),
        ...(countKatu !== undefined && { countKatu }),
        ...(perfect !== undefined && { perfect }),
        ...(legacy !== undefined && { legacy }),
        ...(mechanics !== undefined && { mechanics }),
        ...(pp !== undefined && { pp }),
    };
    const settings = modSettings ? storedModSettings({ mods, modSettings }) : null;
    if (settings) score.modSettings = settings;
    if (!isScoreRecord(score)) throw new InvalidField(path, problems().incompleteScore);
    return score;
}

function readPlay(row: Record<string, unknown>, path: string, now: number): PlayEntry {
    const fields = new FieldReader(row, path, now);
    const grade = fields.has("grade") ? fields.oneOf("grade", GRADES) : undefined;
    const pp = fields.optional("pp", fields.amount);
    const seeded = fields.optional("seeded", fields.flag);
    const play: PlayEntry = {
        userId: fields.filledText("userId"),
        beatmapKey: fields.filledText("beatmapKey"),
        title: fields.filledText("title"),
        artist: fields.filledText("artist"),
        version: fields.filledText("version"),
        date: fields.date("date"),
        outcome: fields.oneOf("outcome", PLAY_OUTCOMES),
        playTimeMs: fields.amount("playTimeMs"),
        score: fields.amount("score"),
        accuracy: fields.unit("accuracy"),
        count300: fields.count("count300"),
        count100: fields.count("count100"),
        count50: fields.count("count50"),
        countMiss: fields.count("countMiss"),
        maxCombo: fields.count("maxCombo"),
        judgedObjects: fields.count("judgedObjects"),
        totalObjects: fields.count("totalObjects"),
        mods: fields.mods("mods"),
        ...(grade !== undefined && { grade }),
        ...(pp !== undefined && { pp }),
        ...(seeded !== undefined && { seeded }),
    };
    if (!isPlayEntry(play)) throw new InvalidField(path, problems().incompletePlay);
    return play;
}

function readFile(input: unknown, now: number): ParsedUserExport {
    if (!isRecord(input) || input.format !== USER_EXPORT_FORMAT) throw new InvalidField("", problems().notExport);
    if (typeof input.version !== "number" || input.version > USER_EXPORT_VERSION)
        throw new InvalidField("version", problems().newerVersion);
    if (input.version !== USER_EXPORT_VERSION)
        throw new InvalidField("version", problems().version(USER_EXPORT_VERSION));
    const exportedAt = new FieldReader(input, "", now).date("exportedAt");

    const users = objectList(input, "users").map((row, index) => readUser(row, `users[${index}]`, now));
    if (users.length === 0) throw new InvalidField("users", problems().noUsers);
    const byId = new Map<UserId, { user: ImportedUser; scores: ScoreRecord[]; plays: PlayEntry[] }>();
    const names = new Set<string>();
    for (const [index, user] of users.entries()) {
        if (byId.has(user.id)) throw new InvalidField(`users[${index}].id`, problems().duplicate);
        const key = nameKeyOf(user.name);
        if (names.has(key)) throw new InvalidField(`users[${index}].name`, problems().duplicate);
        names.add(key);
        byId.set(user.id, { user, scores: [], plays: [] });
    }
    const ownerOf = (userId: UserId, path: string) => {
        const owner = byId.get(userId);
        if (!owner) throw new InvalidField(`${path}.userId`, problems().noOwner);
        return owner;
    };
    for (const [index, row] of objectList(input, "scores").entries()) {
        const score = readScore(row, `scores[${index}]`, now);
        ownerOf(score.userId, `scores[${index}]`).scores.push(score);
    }
    for (const [index, row] of objectList(input, "plays").entries()) {
        const play = readPlay(row, `plays[${index}]`, now);
        ownerOf(play.userId, `plays[${index}]`).plays.push(play);
    }
    const settings = input.settings;
    if (settings !== undefined && settings !== null && !isRecord(settings))
        throw new InvalidField("settings", problems().object);
    return {
        exportedAt,
        users: [...byId.values()].map(({ user, scores, plays }) => ({ ...user, scores, plays })),
        settings: isRecord(settings) ? settings : null,
    };
}

/**
 * Check a parsed JSON value as a user data export. Every field is checked
 * before anything is returned; the first bad one is reported by its path.
 * `summary` is never read.
 */
export function parseUserExport(input: unknown, now: number): UserExportParse {
    try {
        return { ok: true, value: readFile(input, now) };
    } catch (error) {
        if (error instanceof InvalidField) return { ok: false, error: { path: error.path, message: error.reason } };
        throw error;
    }
}

/** {@link parseUserExport} for the file's text; text that isn't JSON is refused too. */
export function parseUserExportText(text: string, now: number): UserExportParse {
    let input: unknown;
    try {
        input = JSON.parse(text);
    } catch {
        return { ok: false, error: { path: "", message: problems().notJson } };
    }
    return parseUserExport(input, now);
}
