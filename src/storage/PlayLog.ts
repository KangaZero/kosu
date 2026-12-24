import { Signal } from "@/core/Signal";
import { isOneOf, isRecord } from "@/core/typeHelpers";
import { isModAcronym, type ModAcronym } from "@/gameplay/mods";
import type { AppDatabase } from "@/storage/idb";
import { GRADES, type Grade, type ScoreRecord } from "@/storage/ScoreStore";
import type { UserId } from "@/storage/users";

/**
 * How an attempt ended. lazer submits all three (SubmittingPlayer's
 * submitFromFailOrQuit), so the statistics count fails and quits as plays.
 */
export const PLAY_OUTCOMES = ["passed", "failed", "quit"] as const;
export type PlayOutcome = (typeof PLAY_OUTCOMES)[number];

/**
 * One attempt in the play log: a pass, a fail, or a quit or retry. The
 * leaderboard keeps passed scores only; this keeps every attempt, which
 * lazer's play count, total score, total hits, play history and most
 * played are counted from.
 */
export interface PlayEntry {
    /** Assigned by the store. */
    id?: number;
    userId: UserId;
    beatmapKey: string;
    title: string;
    artist: string;
    version: string;
    /** When the attempt ended, epoch ms. */
    date: number;
    outcome: PlayOutcome;
    /** {@link PlayTimer}'s time: playing only, pauses excluded (ms). Zero for a seeded entry. */
    playTimeMs: number;
    /** Standardised score; the classic display score is derived when the statistics are computed. */
    score: number;
    /** 0..1 */
    accuracy: number;
    count300: number;
    count100: number;
    count50: number;
    countMiss: number;
    maxCombo: number;
    /** Hit objects judged when the attempt ended, and in the whole beatmap. */
    judgedObjects: number;
    totalObjects: number;
    mods: ModAcronym[];
    /** The grade the attempt ended with ("F" for a fail or quit); absent on entries logged before grades were kept. */
    grade?: Grade;
    /** Performance points of a pass (kosu's estimate); absent on fails, quits and passes without pp. */
    pp?: number;
    /** Made from a score saved before the play log existed (round 7: seed from scores); its play time is unknown. */
    seeded?: boolean;
}

const PLAY_TEXT_FIELDS = ["userId", "beatmapKey", "title", "artist", "version"] as const;
const PLAY_NUMBER_FIELDS = [
    "date",
    "playTimeMs",
    "score",
    "accuracy",
    "count300",
    "count100",
    "count50",
    "countMiss",
    "maxCombo",
    "judgedObjects",
    "totalObjects",
] as const;

/** A stored play-log row with every field a PlayEntry promises. */
export function isPlayEntry(row: unknown): row is PlayEntry {
    if (!isRecord(row)) return false;
    return (
        PLAY_TEXT_FIELDS.every((field) => typeof row[field] === "string" && row[field] !== "") &&
        PLAY_NUMBER_FIELDS.every((field) => Number.isFinite(row[field])) &&
        (row.id === undefined || Number.isFinite(row.id)) &&
        (row.seeded === undefined || typeof row.seeded === "boolean") &&
        (row.grade === undefined || isOneOf(GRADES, row.grade)) &&
        (row.pp === undefined || Number.isFinite(row.pp)) &&
        isOneOf(PLAY_OUTCOMES, row.outcome) &&
        Array.isArray(row.mods) &&
        row.mods.every(isModAcronym)
    );
}

/**
 * The play-log entry a saved score stands for: a passed attempt whose
 * play time is unknown. Every judgement in a passed score was made, so
 * its judged and total object counts are both its hit-count sum.
 */
export function seededPlayOf(score: ScoreRecord): PlayEntry {
    const judged = score.count300 + score.count100 + score.count50 + score.countMiss;
    return {
        userId: score.userId,
        beatmapKey: score.beatmapKey,
        title: score.title,
        artist: score.artist,
        version: score.version,
        date: score.date,
        outcome: "passed",
        playTimeMs: 0,
        score: score.score,
        accuracy: score.accuracy,
        count300: score.count300,
        count100: score.count100,
        count50: score.count50,
        countMiss: score.countMiss,
        maxCombo: score.maxCombo,
        judgedObjects: judged,
        totalObjects: judged,
        mods: [...score.mods],
        grade: score.grade,
        ...(score.pp !== undefined && { pp: score.pp }),
        seeded: true,
    };
}

/**
 * Every local user's attempts, mirrored in memory like {@link ScoreStore}.
 * Rows that fail {@link isPlayEntry} (no user, say) are skipped on load and
 * refused on write. A removed user's rows are deleted by
 * {@link UserStore.remove} and every row by
 * {@link ScoreStore.clear}; {@link removeUser} and {@link forgetAll} only update memory.
 */
export class PlayLog {
    /** After every change: an entry added, a user removed, or the log cleared. */
    readonly changed = new Signal<[]>();
    private entries: PlayEntry[] = [];
    private loading: Promise<AppDatabase> | null = null;

    constructor(private readonly dbSource: AppDatabase | Promise<AppDatabase>) {}

    init(): Promise<AppDatabase> {
        this.loading ??= this.load();
        return this.loading;
    }

    private async load(): Promise<AppDatabase> {
        const database = await this.dbSource;
        await this.readEntries(database);
        return database;
    }

    /** Re-read every attempt after something else wrote them (a user data import). */
    async reload(): Promise<void> {
        await this.readEntries(await this.init());
        this.changed.emit();
    }

    private async readEntries(database: AppDatabase): Promise<void> {
        try {
            const rows = await database.store("plays").getAll();
            this.entries = rows.filter(isPlayEntry);
            const skipped = rows.length - this.entries.length;
            if (skipped) console.warn(`[plays] skipping ${skipped} saved plays with missing fields`);
        } catch (error) {
            console.error("[plays] load failed", error);
            this.entries = [];
        }
    }

    /** A user's attempts, oldest first. */
    forUser(userId: UserId): readonly PlayEntry[] {
        return this.entries.filter((entry) => entry.userId === userId);
    }

    /** Store one attempt; resolves with it (id assigned). Rejects an incomplete entry without storing anything. */
    async add(entry: PlayEntry): Promise<PlayEntry> {
        if (!isPlayEntry(entry)) {
            console.error("[plays] refused a play that fails the entry check", entry);
            throw new Error("play entry is incomplete");
        }
        const database = await this.init();
        const stored: PlayEntry = { ...entry, mods: [...entry.mods] };
        delete stored.id;
        const id = await database.store("plays").add(stored);
        const saved = { ...stored, id };
        this.entries.push(saved);
        this.changed.emit();
        return saved;
    }

    /**
     * Round 7's seeding: a user with no attempts yet gets one passed entry
     * per saved score, so their statistics don't start from zero. Does
     * nothing once the user has any attempt. Resolves with how many were added.
     */
    async seedFromScores(userId: UserId, scores: readonly ScoreRecord[]): Promise<number> {
        await this.init();
        if (this.entries.some((entry) => entry.userId === userId)) return 0;
        let added = 0;
        for (const score of scores) {
            if (score.userId !== userId || !score.passed) continue;
            await this.add(seededPlayOf(score));
            added++;
        }
        return added;
    }

    /** Drop a removed user's attempts from memory (their rows are already deleted). */
    removeUser(userId: UserId): void {
        const before = this.entries.length;
        this.entries = this.entries.filter((entry) => entry.userId !== userId);
        if (this.entries.length !== before) this.changed.emit();
    }

    /** Forget every attempt after {@link ScoreStore.clear}, which deletes the rows in the same transaction as the scores. */
    forgetAll(): void {
        this.entries = [];
        this.changed.emit();
    }
}
