/**
 * Local score records (the offline leaderboard and play history).
 *
 * All records are mirrored in memory after `init()`: even thousands of
 * scores are tiny, and song select queries them on every selection.
 */

import { clamp01 } from "@/core/math";
import { once } from "@/core/once";
import { Signal } from "@/core/Signal";
import { isOneOf, isRecord } from "@/core/typeHelpers";
import { PERCENT_PER_UNIT } from "@/core/units";
import {
    isModAcronym,
    type ModAcronym,
    type ModSettingsMap,
    modSettingsOf,
    parseLegacyModString,
    sortedMods,
    withSettings,
} from "@/gameplay/mods";
import { GAMEPLAY_MECHANICS, type GameplayMechanics } from "@/gameplay/scoring/mechanics";
import type { AppDatabase } from "@/storage/idb";
import { type LegacyHistoryEntry, type LegacySource, migrateOnce, readLegacyData } from "@/storage/legacy";
import { DEFAULT_PLAYER_NAME } from "@/storage/profile";
import type { UserId } from "@/storage/users";

/** osu! grades; X = SS, H suffix = silver (Hidden/Flashlight). */
export type Grade = (typeof GRADES)[number];

export const GRADES = ["XH", "X", "SH", "S", "A", "B", "C", "D", "F"] as const;

export interface ScoreRecord {
    id?: number;
    beatmapKey: string;
    beatmapId: number;
    setId: number;
    title: string;
    artist: string;
    version: string;
    creator: string;
    mods: ModAcronym[];
    /** Customised mod settings the score was set with (lazer stores them with the mods). */
    modSettings?: ModSettingsMap | undefined;
    score: number;
    accuracy: number; // 0..1
    maxCombo: number;
    count300: number;
    count100: number;
    count50: number;
    countMiss: number;
    /** osu!stable's gekis and katus (absent on scores set before they were counted). */
    countGeki?: number | undefined;
    countKatu?: number | undefined;
    grade: Grade;
    passed: boolean;
    /** A full combo, judged against the played beatmap when it was set (absent on older scores). */
    perfect?: boolean;
    date: number;
    /** The player's name when it was set (a watched replay keeps its own); shown when the user is gone. */
    player: string;
    /** The local user it belongs to (UserStore); rows without one are refused. */
    userId: UserId;
    /** Imported from the old site's history (no hit counts). */
    legacy?: boolean;
    /** Gameplay mechanics the score was set with (absent: set before they were recorded). */
    mechanics?: GameplayMechanics;
    /** A replay is stored for this score (see `replay`). */
    hasReplay?: boolean;
    /** Performance points when it was set (kosu's estimate; absent on older scores). */
    pp?: number;
}

/** Fields every stored score has had since the first version. */
const SCORE_TEXT_FIELDS = ["beatmapKey", "title", "artist", "version", "creator", "player"] as const;
const SCORE_NUMBER_FIELDS = [
    "beatmapId",
    "setId",
    "score",
    "accuracy",
    "maxCombo",
    "count300",
    "count100",
    "count50",
    "countMiss",
    "date",
] as const;
/** Fields added later: absent on older scores, typed when present. */
const SCORE_OPTIONAL_NUMBER_FIELDS = ["id", "countGeki", "countKatu", "pp"] as const;
const SCORE_OPTIONAL_FLAG_FIELDS = ["perfect", "legacy", "hasReplay"] as const;

/** A stored score row with every field a ScoreRecord promises. */
export function isScoreRecord(row: unknown): row is ScoreRecord {
    if (!isRecord(row)) return false;
    const optional = (field: string, check: (value: unknown) => boolean): boolean =>
        row[field] === undefined || check(row[field]);
    return (
        SCORE_TEXT_FIELDS.every((field) => typeof row[field] === "string") &&
        SCORE_NUMBER_FIELDS.every((field) => Number.isFinite(row[field])) &&
        SCORE_OPTIONAL_NUMBER_FIELDS.every((field) => optional(field, Number.isFinite)) &&
        SCORE_OPTIONAL_FLAG_FIELDS.every((field) => optional(field, (value) => typeof value === "boolean")) &&
        typeof row.passed === "boolean" &&
        typeof row.userId === "string" &&
        row.userId.length > 0 &&
        isOneOf(GRADES, row.grade) &&
        Array.isArray(row.mods) &&
        row.mods.every(isModAcronym) &&
        optional("mechanics", (value) => isOneOf(GAMEPLAY_MECHANICS, value)) &&
        optional("modSettings", isRecord)
    );
}

/**
 * Stable identity for a difficulty: the online beatmap id when known,
 * otherwise set + title + version (local imports of unsubmitted maps).
 */
export function beatmapKeyOf(b: { beatmapId: number; title: string; version: string; setId: number }): string {
    if (b.beatmapId > 0) return `bid:${b.beatmapId}`;
    return `t:${b.setId > 0 ? b.setId : 0}|${b.title}|${b.version}`.toLowerCase();
}

function num(v: unknown, fallback = 0): number {
    if (typeof v === "number") return Number.isFinite(v) ? v : fallback;
    if (typeof v === "string") {
        const n = parseFloat(v.replace(/[,%\s]/g, ""));
        return Number.isFinite(n) ? n : fallback;
    }
    return fallback;
}

function legacyGrade(g: unknown): Grade {
    const s = String(g ?? "")
        .trim()
        .toUpperCase();
    if (s === "SS") return "X";
    if (s === "SSH") return "XH";
    return isOneOf(GRADES, s) ? s : "D";
}

/** Old site's mod strings used "RL" for Relax. */
function legacyMods(s: unknown): ModAcronym[] {
    const str = String(s ?? "").replace(/\bRL\b/g, "RX");
    return sortedMods(parseLegacyModString(str));
}

/** Convert one old `playhistory1000` row for `userId`; null when unusable. */
export function migrateHistoryEntry(h: LegacyHistoryEntry, userId: UserId): ScoreRecord | null {
    const title = String(h.title ?? "").trim();
    const version = String(h.version ?? "").trim();
    if (!title && !h.bid) return null;
    const beatmapId = Math.max(0, Math.trunc(num(h.bid)));
    const setId = Math.max(0, Math.trunc(num(h.sid)));
    const grade = legacyGrade(h.grade);
    let acc = num(h.acc, 0);
    // "98.50%" strings and 0..100 numbers both mean percent.
    if (typeof h.acc === "string" || acc > 1) acc /= PERCENT_PER_UNIT;
    return {
        beatmapKey: beatmapKeyOf({ beatmapId, title, version, setId }),
        beatmapId,
        setId,
        title,
        artist: "",
        version,
        creator: "",
        mods: legacyMods(h.mods),
        score: Math.max(0, Math.round(num(h.score))),
        accuracy: clamp01(acc),
        maxCombo: Math.max(0, Math.round(num(h.combo))),
        count300: 0,
        count100: 0,
        count50: 0,
        countMiss: 0,
        grade,
        passed: grade !== "F",
        date: num(h.time, 0) || 0,
        player: DEFAULT_PLAYER_NAME,
        userId,
        legacy: true,
    };
}

/**
 * lazer's TopLocalRank: the grade of the best passed score (highest total
 * score; ties: the older one) on a difficulty, or null when it has none.
 */
export function topLocalGrade(
    records: readonly Pick<ScoreRecord, "score" | "date" | "grade" | "passed">[]
): Grade | null {
    let best: Pick<ScoreRecord, "score" | "date" | "grade" | "passed"> | null = null;
    for (const r of records) {
        if (!r.passed || r.grade === "F") continue;
        if (!best || r.score > best.score || (r.score === best.score && r.date < best.date)) best = r;
    }
    return best?.grade ?? null;
}

/** topLocalGrade for every difficulty at once (beatmapKey → grade). */
export function topLocalGrades(records: readonly ScoreRecord[]): Map<string, Grade> {
    const byKey = Map.groupBy(records, (r) => r.beatmapKey);
    const out = new Map<string, Grade>();
    for (const [key, list] of byKey) {
        const g = topLocalGrade(list);
        if (g) out.set(key, g);
    }
    return out;
}

/**
 * The mod settings worth storing with a score: only valid, non-default
 * settings of the score's own mods; null when none are left.
 */
export function storedModSettings(record: Pick<ScoreRecord, "mods" | "modSettings">): ModSettingsMap | null {
    if (!record.modSettings) return null;
    const settings = modSettingsOf(withSettings(record.mods, record.modSettings));
    return Object.keys(settings).length > 0 ? settings : null;
}

export interface ScoreStoreOptions {
    legacy?: LegacySource;
}

export class ScoreStore {
    readonly changed = new Signal<[record: ScoreRecord]>();
    /** Scores were deleted (one, a user's, or all). */
    readonly removed = new Signal<[]>();
    /** After {@link clear}: every user's scores, replays and play log are gone. */
    readonly cleared = new Signal<[]>();
    private records: ScoreRecord[] = [];
    private readonly legacySource: LegacySource;
    /** The database, once the stored scores are loaded from it (the first call loads them). */
    private readonly database = once(() => this.load());
    /** topLocalGrades of each user's records, rebuilt lazily after any change. */
    private grades = new Map<UserId, Map<string, Grade>>();
    private loaded = false;

    constructor(
        private readonly dbSource: AppDatabase | Promise<AppDatabase>,
        /** Who the old site's history belongs to when it is imported (the current user, once loaded). */
        private readonly owner: () => Promise<UserId>,
        options: ScoreStoreOptions = {}
    ) {
        this.legacySource = options.legacy ?? readLegacyData;
    }

    async init(): Promise<void> {
        await this.database();
    }

    private async load(): Promise<AppDatabase> {
        const database = await this.dbSource;
        const scores = database.store("scores");
        await this.readRecords(database);
        await migrateOnce(
            database.store("kv"),
            "scores",
            async (data) => {
                const userId = await this.owner();
                for (const h of data.history) {
                    const rec = migrateHistoryEntry(h, userId);
                    if (!rec) continue;
                    // Skip duplicates if a partial earlier run already wrote it.
                    if (this.records.some((r) => r.legacy && r.date === rec.date && r.beatmapKey === rec.beatmapKey))
                        continue;
                    rec.id = await scores.put(rec);
                    this.records.push(rec);
                }
            },
            this.legacySource
        );
        this.loaded = true;
        this.grades.clear();
        return database;
    }

    /** Replace the in-memory records with the stored rows (skipping any that fail the record check). */
    private async readRecords(database: AppDatabase): Promise<void> {
        try {
            const rows = await database.store("scores").getAll();
            this.records = rows.filter(isScoreRecord);
            const skipped = rows.length - this.records.length;
            if (skipped) console.warn(`[scores] skipping ${skipped} saved scores with missing fields`);
        } catch (error) {
            console.warn("[scores] load failed", error);
            this.records = [];
        }
    }

    /**
     * Re-read every score after something else wrote them (a user data
     * import, in one transaction with the users and plays).
     */
    async reload(): Promise<void> {
        const database = await this.database();
        await this.readRecords(database);
        this.grades.clear();
        this.removed.emit();
    }

    /**
     * The grade of the best local score on a difficulty (lazer's
     * TopLocalRank), synchronously for song select's panels; null until
     * the store has loaded. Kept current as scores are added or deleted.
     */
    topGrade(key: string, userId: UserId): Grade | null {
        if (!this.loaded) return null;
        let grades = this.grades.get(userId);
        if (!grades) {
            grades = topLocalGrades(this.records.filter((record) => record.userId === userId));
            this.grades.set(userId, grades);
        }
        return grades.get(key) ?? null;
    }

    /**
     * Persist a new record, with its encoded replay if any; resolves with it
     * (id assigned). Rejects a record that fails {@link isScoreRecord} (no
     * `userId`, say) without storing anything.
     */
    async add(record: ScoreRecord, replay: Uint8Array | undefined): Promise<ScoreRecord> {
        if (!isScoreRecord(record)) {
            console.error("[scores] refused a score that fails the record check", record);
            throw new Error("score record is incomplete");
        }
        const database = await this.database();
        const rec: ScoreRecord = { ...record, mods: [...record.mods] };
        delete rec.id;
        delete rec.hasReplay;
        const settings = storedModSettings(record);
        if (settings) rec.modSettings = settings;
        else delete rec.modSettings;
        if (replay) rec.hasReplay = true;
        try {
            // One transaction: the flag is stored exactly when the replay is.
            rec.id = await database.writeTogether(["scores", "replays"], async (transaction) => {
                const id = await transaction.store("scores").put(rec);
                if (replay) await transaction.store("replays").put(replay, id);
                return id;
            });
        } catch (e) {
            // Neither was stored; keep the score for this session anyway.
            delete rec.hasReplay;
            console.warn("[scores] save failed", e);
        }
        this.records.push(rec);
        this.grades.clear();
        this.changed.emit(rec);
        return rec;
    }

    /** Scores on one difficulty, best first (ties: older first). */
    async forBeatmap(key: string): Promise<ScoreRecord[]> {
        await this.database();
        return this.records.filter((r) => r.beatmapKey === key).sort((a, b) => b.score - a.score || a.date - b.date);
    }

    async best(key: string): Promise<ScoreRecord | null> {
        const list = await this.forBeatmap(key);
        return list.find((r) => r.passed) ?? list[0] ?? null;
    }

    async all(): Promise<ScoreRecord[]> {
        await this.database();
        return [...this.records];
    }

    /** One user's scores, oldest first. */
    async forUser(userId: UserId): Promise<ScoreRecord[]> {
        await this.database();
        return this.records.filter((record) => record.userId === userId);
    }

    /** Forget a removed user's scores (UserStore.remove has already deleted them from the database). */
    removeUser(userId: UserId): void {
        this.records = this.records.filter((record) => record.userId !== userId);
        this.grades.clear();
        this.removed.emit();
    }

    /** A score's encoded replay (see gameplay/replay), or null when it has none. */
    async replay(id: number): Promise<Uint8Array | null> {
        const database = await this.database();
        try {
            const stored = await database.store("replays").get(id);
            return stored instanceof Uint8Array ? stored : null;
        } catch (e) {
            console.warn("[scores] replay load failed", e);
            return null;
        }
    }

    async delete(id: number): Promise<void> {
        const database = await this.database();
        this.records = this.records.filter((r) => r.id !== id);
        this.grades.clear();
        try {
            await database.writeTogether(["scores", "replays"], async (transaction) => {
                await transaction.store("scores").delete(id);
                await transaction.store("replays").delete(id);
            });
        } catch (e) {
            console.warn("[scores] delete failed", e);
        }
        this.removed.emit();
    }

    /** Delete every user's scores, replays and play log. */
    async clear(): Promise<void> {
        const database = await this.database();
        this.records = [];
        this.grades.clear();
        try {
            await database.writeTogether(["scores", "replays", "plays"], async (transaction) => {
                await transaction.store("scores").clear();
                await transaction.store("replays").clear();
                await transaction.store("plays").clear();
            });
        } finally {
            this.removed.emit();
            this.cleared.emit();
        }
    }
}
