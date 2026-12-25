/**
 * The local beatmap library: every .osz the player imported or
 * downloaded, persisted in IndexedDB (osz blob + parsed metadata +
 * thumbnail) like osu!'s own song folder.
 *
 * Metadata for all sets lives in memory (song select filters/sorts it
 * every keystroke); archives are opened lazily and only the two most
 * recent stay cached, since a decoded .osz can be tens of megabytes.
 */

import { OszArchive } from "@/beatmap/archive";
import { parseOsu } from "@/beatmap/parser";
import { isDifficultySummary, summarizeDifficulty } from "@/beatmap/summary";
import type { BeatmapData, DifficultySummary } from "@/beatmap/types";
import { LruCache } from "@/core/LruCache";
import { once } from "@/core/once";
import { Signal } from "@/core/Signal";
import { elementAt, isRecord } from "@/core/typeHelpers";
import { strings } from "@/localisation";
import { english } from "@/localisation/en";
import { type AppDatabase, openAppDatabase } from "@/storage/idb";
import { type LegacySource, migrateOnce, readLegacyData } from "@/storage/legacy";
import { beatmapKeyOf } from "@/storage/ScoreStore";

/** Why a beatmap file couldn't be imported or opened. */
export type BeatmapFileProblem = "notArchive" | "noOsuFiles" | "noStandardDifficulties" | "filesMissing";

/**
 * A beatmap file problem the player can be told about. Its message stays
 * English for logs; {@link beatmapFileErrorText} words it in the active language.
 */
export class BeatmapFileError extends Error {
    override readonly name = "BeatmapFileError";

    constructor(readonly problem: BeatmapFileProblem) {
        super(english.app.import.problems[problem]);
    }
}

/** What to show for an import or load failure: a {@link BeatmapFileError} in the UI's language, else the error's own message. */
export function beatmapFileErrorText(error: unknown): string {
    if (error instanceof BeatmapFileError) return strings().app.import.problems[error.problem];
    return error instanceof Error ? error.message : String(error);
}

/** The library key of a set imported for an osu! beatmap set id. */
export const onlineSetKey = (onlineSetId: number): string => `osu-${onlineSetId}`;

export interface LibrarySet {
    /** 'osu-<sid>' for sets with an online id, else 'local-<hash>'. */
    key: string;
    onlineSetId: number | null;
    title: string;
    titleUnicode: string;
    artist: string;
    artistUnicode: string;
    creator: string;
    source: string;
    tags: string;
    /** osu!standard difficulties, sorted by stars (unknown last) then OD. */
    difficulties: DifficultySummary[];
    audioFile: string;
    backgroundFile: string | null;
    previewTime: number;
    hasVideo: boolean;
    addedAt: number;
    lastPlayedAt: number | null;
    sizeBytes: number;
    /**
     * Difficulties the player deleted from the set (lazer's "hide"): the
     * .osz keeps them, so they can be restored. Absent = none.
     */
    hidden?: DifficultySummary[];
}

const SET_TEXT_FIELDS = [
    "key",
    "title",
    "titleUnicode",
    "artist",
    "artistUnicode",
    "creator",
    "source",
    "tags",
    "audioFile",
] as const;
const SET_NUMBER_FIELDS = ["previewTime", "addedAt", "sizeBytes"] as const;
const SET_NULLABLE_NUMBER_FIELDS = ["onlineSetId", "lastPlayedAt"] as const;

function isDifficultyList(value: unknown): value is DifficultySummary[] {
    return Array.isArray(value) && value.every(isDifficultySummary);
}

/** A stored set row with every field a LibrarySet promises (all but `hidden` have existed since the first version). */
export function isLibrarySet(row: unknown): row is LibrarySet {
    return (
        isRecord(row) &&
        SET_TEXT_FIELDS.every((field) => typeof row[field] === "string") &&
        SET_NUMBER_FIELDS.every((field) => typeof row[field] === "number") &&
        SET_NULLABLE_NUMBER_FIELDS.every((field) => row[field] === null || typeof row[field] === "number") &&
        (row.backgroundFile === null || typeof row.backgroundFile === "string") &&
        typeof row.hasVideo === "boolean" &&
        isDifficultyList(row.difficulties) &&
        (row.hidden === undefined || isDifficultyList(row.hidden))
    );
}

export interface ImportOptions {
    onlineSetId?: number;
    filename?: string;
}

export interface LibraryOptions {
    legacy?: LegacySource;
    /** Thumbnail generator override (tests); null result = none. */
    makeThumbnail?: (image: Blob) => Promise<Blob | null>;
}

const THUMB_WIDTH = 320;
const ARCHIVE_CACHE = 2;

const IMAGE_MIME: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    bmp: "image/bmp",
    webp: "image/webp",
};

export function imageMime(name: string): string {
    const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
    return IMAGE_MIME[ext] ?? "image/jpeg";
}

/** Stable sort order for a set's difficulties. */
export function compareDifficulties(a: DifficultySummary, b: DifficultySummary): number {
    const sa = a.stars,
        sb = b.stars;
    if (sa !== null && sb !== null && sa !== sb) return sa - sb;
    if (sa === null && sb !== null) return 1;
    if (sa !== null && sb === null) return -1;
    return a.od - b.od || a.ar - b.ar || a.version.localeCompare(b.version);
}

function compareSets(a: LibrarySet, b: LibrarySet): number {
    return (
        a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) ||
        a.artist.localeCompare(b.artist, undefined, { sensitivity: "base" }) ||
        a.key.localeCompare(b.key)
    );
}

/** Leading set id in conventional .osz names ("123456 Artist - Title.osz"). */
export function setIdFromFilename(name: string | undefined): number | null {
    if (!name) return null;
    const m = /^(\d{1,9})(?:\s|$|[._-])/.exec(name.split(/[\\/]/).pop() ?? "");
    const n = m ? Number(m[1]) : NaN;
    return Number.isInteger(n) && n > 0 ? n : null;
}

/** fallbackHash's multipliers: the 32-bit FNV prime for the first half, a second odd constant for the other. */
const FNV_PRIME = 0x01000193;
const SECOND_HASH_MULTIPLIER = 0x5bd1e995;
/** The fallback hash is written as hex text, this many digits per 32-bit half. */
const HEX_RADIX = 16;
const HASH_HALF_HEX_DIGITS = 8;
/** Leading SHA-1 bytes kept as the content hash (64 bits, like the fallback). */
const CONTENT_HASH_BYTES = 8;

/** 64-bit FNV-1a-ish fallback when SubtleCrypto is unavailable (insecure origins). */
function fallbackHash(bytes: Uint8Array): string {
    let h1 = 0x811c9dc5,
        h2 = FNV_PRIME ^ SECOND_HASH_MULTIPLIER;
    for (const byte of bytes) {
        h1 = Math.imul(h1 ^ byte, FNV_PRIME);
        h2 = Math.imul(h2 ^ byte, SECOND_HASH_MULTIPLIER);
    }
    return (
        (h1 >>> 0).toString(HEX_RADIX).padStart(HASH_HALF_HEX_DIGITS, "0") +
        (h2 >>> 0).toString(HEX_RADIX).padStart(HASH_HALF_HEX_DIGITS, "0")
    );
}

async function contentHash(texts: string[]): Promise<string> {
    // Hash the .osu contents rather than the zip bytes: a re-zipped copy of
    // the same map maps to the same local key.
    const bytes = new TextEncoder().encode([...texts].sort().join("\u0000"));
    try {
        const subtle = (globalThis.crypto as Crypto | undefined)?.subtle;
        if (subtle) {
            const digest = new Uint8Array(await subtle.digest("SHA-1", bytes as BufferSource));
            return [...digest.slice(0, CONTENT_HASH_BYTES)].map((b) => b.toString(HEX_RADIX).padStart(2, "0")).join("");
        }
    } catch {
        /* fall through */
    }
    return fallbackHash(bytes);
}

/** Downscale a background image to a small JPEG (best-effort). */
export async function createThumbnail(image: Blob): Promise<Blob | null> {
    if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas === "undefined") return null;
    let bitmap: ImageBitmap | null = null;
    try {
        bitmap = await createImageBitmap(image);
        const scale = Math.min(1, THUMB_WIDTH / bitmap.width);
        const w = Math.max(1, Math.round(bitmap.width * scale));
        const h = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = new OffscreenCanvas(w, h);
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bitmap, 0, 0, w, h);
        return await canvas.convertToBlob({ type: "image/jpeg", quality: 0.82 });
    } catch {
        return null;
    } finally {
        bitmap?.close();
    }
}

/** The key a saved score on this difficulty carries (`ScoreRecord.beatmapKey`, see `beatmapKeyOf`). */
export function scoreKeyOf(set: LibrarySet, difficulty: DifficultySummary): string {
    return beatmapKeyOf({
        beatmapId: difficulty.beatmapId,
        title: set.title,
        version: difficulty.version,
        setId: set.onlineSetId ?? 0,
    });
}

export class BeatmapLibrary {
    readonly changed = new Signal<[]>();
    readonly imported = new Signal<[set: LibrarySet]>();
    /** Resolves when the background import of old-site .osz files ends. */
    legacyMigration: Promise<void> = Promise.resolve();

    private list: LibrarySet[] = [];
    private readonly byKey = new Map<string, LibrarySet>();
    /** The database, once the stored sets are loaded from it (the first call loads them). */
    private readonly database = once(() => this.load());
    private readonly archives = new LruCache<string, Promise<OszArchive>>(ARCHIVE_CACHE);
    private readonly legacySource: LegacySource;
    private readonly makeThumbnail: (image: Blob) => Promise<Blob | null>;

    constructor(
        private readonly dbSource: AppDatabase | Promise<AppDatabase> = openAppDatabase(),
        options: LibraryOptions = {}
    ) {
        this.legacySource = options.legacy ?? readLegacyData;
        this.makeThumbnail = options.makeThumbnail ?? createThumbnail;
    }

    get sets(): readonly LibrarySet[] {
        return this.list;
    }

    async init(): Promise<void> {
        await this.database();
    }

    private async load(): Promise<AppDatabase> {
        const database = await this.dbSource;
        try {
            const rows = await database.store("sets").getAll();
            const sets = rows.filter(isLibrarySet);
            for (const set of sets) this.byKey.set(set.key, set);
            const skipped = rows.length - sets.length;
            if (skipped) console.warn(`[library] skipping ${skipped} saved sets with missing fields`);
            this.resort();
        } catch (e) {
            console.warn("[library] load failed", e);
        }
        // Old-site imports can be large: run in the background so the
        // library is usable immediately; sets appear through `changed`.
        this.legacyMigration = migrateOnce(
            database.store("kv"),
            "library",
            async (data) => {
                for (const name of data.beatmapFileNames) {
                    try {
                        const blob = await data.readBeatmapFile(name);
                        if (blob) await this.importOsz(blob, { filename: name });
                    } catch (e) {
                        console.warn(`[library] legacy import of "${name}" failed`, e);
                    }
                }
            },
            this.legacySource
        ).then(() => undefined);
        return database;
    }

    get(key: string): LibrarySet | undefined {
        return this.byKey.get(key);
    }

    /** The set imported for an osu! beatmap set id. */
    getOnline(onlineSetId: number): LibrarySet | undefined {
        return this.byKey.get(onlineSetKey(onlineSetId));
    }

    has(onlineSetId: number): boolean {
        return this.byKey.has(onlineSetKey(onlineSetId));
    }

    findByBeatmapId(beatmapId: number): { set: LibrarySet; difficulty: DifficultySummary } | undefined {
        if (!(beatmapId > 0)) return undefined;
        for (const set of this.list) {
            const difficulty = set.difficulties.find((d) => d.beatmapId === beatmapId);
            if (difficulty) return { set, difficulty };
        }
        return undefined;
    }

    /**
     * Import one .osz. Re-importing a set (same online id or same
     * content) replaces it while keeping its history fields.
     */
    async importOsz(data: Blob, opts: ImportOptions): Promise<LibrarySet> {
        const database = await this.database();
        let archive: OszArchive;
        try {
            archive = await OszArchive.open(data);
        } catch {
            throw new BeatmapFileError("notArchive");
        }
        const osuFiles = archive.osuFiles();
        if (!osuFiles.length) throw new BeatmapFileError("noOsuFiles");

        const texts: string[] = [];
        const parsed: { file: string; data: BeatmapData }[] = [];
        for (const file of osuFiles) {
            try {
                const text = await archive.readText(file);
                texts.push(text);
                parsed.push({ file, data: parseOsu(text) });
            } catch (e) {
                console.warn(`[library] skipping unreadable "${file}"`, e);
            }
        }
        const std = parsed.filter((p) => p.data.general.mode === 0 && p.data.hitObjects.length > 0);
        if (!std.length) throw new BeatmapFileError("noStandardDifficulties");

        const first = elementAt(std, 0).data;
        const metaSetId = std.map((p) => p.data.metadata.beatmapSetId).find((id) => id > 0);
        const hinted = opts.onlineSetId !== undefined && opts.onlineSetId > 0 ? opts.onlineSetId : null;
        const onlineSetId: number | null = metaSetId ?? hinted ?? setIdFromFilename(opts.filename);
        const key = onlineSetId ? onlineSetKey(onlineSetId) : `local-${await contentHash(texts)}`;
        const previous = this.byKey.get(key);

        const previousDiffs = previous ? [...previous.difficulties, ...(previous.hidden ?? [])] : [];
        const allDifficulties = std
            .map((p) => {
                const summary = summarizeDifficulty(p.data, p.file);
                // Keep official star ratings learned earlier (online lookup) on re-import.
                const known = previousDiffs.find(
                    (d) => (summary.beatmapId > 0 && d.beatmapId === summary.beatmapId) || d.file === summary.file
                );
                if (known && known.stars !== null && (summary.stars === null || known.starSource === "online")) {
                    summary.stars = known.stars;
                    summary.starSource = known.starSource;
                }
                return summary;
            })
            .sort(compareDifficulties);
        // Difficulties deleted from this set stay deleted on re-import
        // (unless that would leave nothing to play).
        const hiddenFiles = new Set((previous?.hidden ?? []).map((d) => d.file));
        let hidden = allDifficulties.filter((d) => hiddenFiles.has(d.file));
        if (hidden.length === allDifficulties.length) hidden = [];
        const difficulties = hidden.length ? allDifficulties.filter((d) => !hidden.includes(d)) : allDifficulties;

        const backgroundFile = std.map((p) => p.data.events.backgroundFile).find((f): f is string => !!f) ?? null;
        const hasVideo = std.some((p) => {
            const v = p.data.events.video;
            return !!v && archive.find(v.filename) !== null;
        });

        const set: LibrarySet = {
            key,
            onlineSetId,
            title: first.metadata.title || first.metadata.titleUnicode || "Unknown title",
            titleUnicode: first.metadata.titleUnicode || first.metadata.title,
            artist: first.metadata.artist || first.metadata.artistUnicode || "Unknown artist",
            artistUnicode: first.metadata.artistUnicode || first.metadata.artist,
            creator: first.metadata.creator,
            source: first.metadata.source,
            tags: first.metadata.tags,
            difficulties,
            audioFile: first.general.audioFilename,
            backgroundFile,
            previewTime: first.general.previewTime,
            hasVideo,
            addedAt: previous?.addedAt ?? Date.now(),
            lastPlayedAt: previous?.lastPlayedAt ?? null,
            sizeBytes: data.size,
            ...(hidden.length ? { hidden } : {}),
        };

        let thumbnail: Blob | null = null;
        if (backgroundFile) {
            try {
                const name = archive.findImage(backgroundFile);
                if (name) thumbnail = await this.makeThumbnail(await archive.readBlob(name, imageMime(name)));
            } catch (e) {
                console.warn("[library] thumbnail failed", e);
            }
        }

        // One transaction: a set row without its files would be unplayable.
        await database.writeTogether(["blobs", "thumbs", "sets"], async (transaction) => {
            await transaction.store("blobs").put(data, key);
            if (thumbnail) await transaction.store("thumbs").put(thumbnail, key);
            else await transaction.store("thumbs").delete(key);
            await transaction.store("sets").put(set, key);
        });

        this.archives.delete(key);
        this.byKey.set(key, set);
        this.resort();
        this.changed.emit();
        this.imported.emit(set);
        return set;
    }

    /** Import several files sequentially, collecting per-file errors. */
    async importMany(files: File[]): Promise<{ ok: LibrarySet[]; failed: { name: string; error: string }[] }> {
        const ok: LibrarySet[] = [];
        const failed: { name: string; error: string }[] = [];
        for (const file of files) {
            if (!/\.(osz|zip)$/i.test(file.name)) {
                failed.push({ name: file.name, error: strings().app.import.notOsz });
                continue;
            }
            try {
                ok.push(await this.importOsz(file, { filename: file.name }));
            } catch (error) {
                failed.push({ name: file.name, error: beatmapFileErrorText(error) });
            }
        }
        return { ok, failed };
    }

    /** Open a set's archive (LRU-cached). */
    openArchive(key: string): Promise<OszArchive> {
        const hit = this.archives.get(key);
        if (hit) return hit;
        const p = (async () => {
            const database = await this.database();
            const blob = await database.store("blobs").get(key);
            if (!(blob instanceof Blob)) throw new BeatmapFileError("filesMissing");
            return OszArchive.open(blob);
        })();
        // Failed opens must not stay cached.
        p.catch(() => {
            if (this.archives.peek(key) === p) this.archives.delete(key);
        });
        this.archives.set(key, p);
        return p;
    }

    /**
     * The stored difficulty a saved score was set on (`ScoreRecord.beatmapKey`),
     * or null when the library doesn't hold it.
     */
    async beatmapForScoreKey(scoreKey: string): Promise<BeatmapData | null> {
        for (const set of this.list)
            for (const difficulty of set.difficulties)
                if (scoreKeyOf(set, difficulty) === scoreKey) return this.loadBeatmap(set.key, difficulty.file);
        return null;
    }

    async loadBeatmap(key: string, file: string): Promise<BeatmapData> {
        const archive = await this.openArchive(key);
        const name = archive.find(file) ?? file;
        return parseOsu(await archive.readText(name));
    }

    async getThumbnail(key: string): Promise<Blob | null> {
        const database = await this.database();
        try {
            const thumbnail = await database.store("thumbs").get(key);
            return thumbnail instanceof Blob ? thumbnail : null;
        } catch {
            return null;
        }
    }

    /**
     * Full-size background for a set; with `file`, the difficulty's own
     * background (difficulties may use different images).
     */
    async getBackground(key: string, file?: string): Promise<Blob | null> {
        const set = this.get(key);
        if (!set) return null;
        try {
            let bg = set.backgroundFile;
            if (file) bg = (await this.loadBeatmap(key, file)).events.backgroundFile ?? bg;
            if (!bg) return null;
            const archive = await this.openArchive(key);
            const name = archive.findImage(bg);
            return name ? await archive.readBlob(name, imageMime(name)) : null;
        } catch (e) {
            console.warn("[library] background load failed", e);
            return null;
        }
    }

    async delete(key: string): Promise<void> {
        const database = await this.database();
        this.archives.delete(key);
        if (this.byKey.delete(key)) {
            this.resort();
            this.changed.emit();
        }
        await database.writeTogether(["sets", "blobs", "thumbs"], (transaction) =>
            Promise.all([
                transaction.store("sets").delete(key),
                transaction.store("blobs").delete(key),
                transaction.store("thumbs").delete(key),
            ])
        );
    }

    /** lazer's CanHide: a set always keeps at least one playable difficulty. */
    canDeleteDifficulty(key: string): boolean {
        return (this.byKey.get(key)?.difficulties.length ?? 0) > 1;
    }

    /**
     * Delete one difficulty from a set (lazer's "hide"): it disappears
     * from the library but stays in the stored .osz, so
     * `restoreDifficulties` can bring it back. The set object is replaced
     * (like a re-import) so caches keyed by it refresh.
     */
    async deleteDifficulty(key: string, file: string): Promise<boolean> {
        await this.init();
        const set = this.byKey.get(key);
        if (!set || !this.canDeleteDifficulty(key)) return false;
        const diff = set.difficulties.find((d) => d.file === file);
        if (!diff) return false;
        const next: LibrarySet = {
            ...set,
            difficulties: set.difficulties.filter((d) => d !== diff),
            hidden: [...(set.hidden ?? []), diff],
        };
        this.byKey.set(key, next);
        this.resort();
        this.changed.emit();
        await this.save(next);
        return true;
    }

    /** Bring back every deleted difficulty of a set (lazer's "Restore all hidden"). */
    async restoreDifficulties(key: string): Promise<number> {
        await this.init();
        const set = this.byKey.get(key);
        const hidden = set?.hidden ?? [];
        if (!set || !hidden.length) return 0;
        const next: LibrarySet = { ...set, difficulties: [...set.difficulties, ...hidden].sort(compareDifficulties) };
        delete next.hidden;
        this.byKey.set(key, next);
        this.resort();
        this.changed.emit();
        await this.save(next);
        return hidden.length;
    }

    markPlayed(key: string): void {
        const set = this.byKey.get(key);
        if (!set) return;
        set.lastPlayedAt = Date.now();
        this.changed.emit();
        void this.save(set);
    }

    /** Record star ratings (by beatmap id) learned from an online lookup. */
    async setStars(key: string, stars: Map<number, number>): Promise<void> {
        const set = this.byKey.get(key);
        if (!set) return;
        let touched = false;
        for (const d of set.difficulties) {
            const s = stars.get(d.beatmapId);
            if (s !== undefined && Number.isFinite(s) && (d.stars !== s || d.starSource !== "online")) {
                d.stars = s;
                d.starSource = "online";
                touched = true;
            }
        }
        if (!touched) return;
        set.difficulties.sort(compareDifficulties);
        this.changed.emit();
        await this.save(set);
    }

    private async save(set: LibrarySet): Promise<void> {
        try {
            // The raw source, not database(): a save never waits on (or starts) the load.
            const database = await this.dbSource;
            await database.store("sets").put(set, set.key);
        } catch (e) {
            console.warn("[library] save failed", e);
        }
    }

    private resort(): void {
        this.list = [...this.byKey.values()].sort(compareSets);
    }
}
