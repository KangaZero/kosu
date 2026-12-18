/**
 * Per-beatmap offsets (lazer's BeatmapInfo.UserSettings.Offset) and the
 * last play's timing on each difficulty for the loader's calibration.
 * Offsets persist in localStorage (they're read synchronously when a play
 * starts); last plays live for the session, like lazer's reference score.
 */
import { Signal } from "@/core/Signal";
import { isRecord } from "@/core/typeHelpers";
import { clampBeatmapOffset, type PlayTiming } from "@/gameplay/offsetCalibration";
import { beatmapKeyOf } from "@/storage/ScoreStore";
import { type SafeStorage, safeLocalStorage } from "@/storage/safeStorage";

const STORAGE_KEY = "kosu.beatmapOffsets.v1";

/** Saved offsets: finite, non-zero numbers only (clamped); anything else is dropped. */
function parseOffsets(raw: unknown): Record<string, number> | null {
    if (!isRecord(raw)) return null;
    const offsets: Record<string, number> = {};
    for (const [key, offset] of Object.entries(raw)) {
        if (typeof offset === "number" && Number.isFinite(offset) && offset !== 0) {
            offsets[key] = clampBeatmapOffset(offset);
        }
    }
    return offsets;
}

export class BeatmapOffsetStore {
    /** An offset changed (key = beatmapKeyOf). */
    readonly changed = new Signal<[key: string, offset: number]>();
    /** A play's timing was recorded (or cleared) for a difficulty. */
    readonly played = new Signal<[key: string]>();
    private offsets: Record<string, number> | null = null;
    private readonly lastPlays = new Map<string, PlayTiming | null>();

    constructor(private readonly storage: Pick<SafeStorage, "getJson" | "setJson"> = safeLocalStorage) {}

    private load(): Record<string, number> {
        this.offsets ??= this.storage.getJson(STORAGE_KEY, {}, parseOffsets);
        return this.offsets;
    }

    get(key: string): number {
        return this.load()[key] ?? 0;
    }

    set(key: string, value: number): void {
        const offset = clampBeatmapOffset(value);
        const offsets = this.load();
        if ((offsets[key] ?? 0) === offset) return;
        if (offset === 0) delete offsets[key];
        else offsets[key] = offset;
        this.storage.setJson(STORAGE_KEY, offsets);
        this.changed.emit(key, offset);
    }

    /** The difficulty's last play timing this session (null: too few hits / not timed). */
    lastPlay(key: string): PlayTiming | null {
        return this.lastPlays.get(key) ?? null;
    }

    recordPlay(key: string, play: PlayTiming | null): void {
        this.lastPlays.set(key, play);
        this.played.emit(key);
    }
}

let instance: BeatmapOffsetStore | null = null;

export function beatmapOffsets(): BeatmapOffsetStore {
    instance ??= new BeatmapOffsetStore();
    return instance;
}

/** Offsets are keyed like local scores (beatmapKeyOf): the online id when known. */
export function offsetKeyFor(
    set: { title: string; onlineSetId?: number | null },
    diff: { beatmapId: number; version: string }
): string {
    return beatmapKeyOf({
        beatmapId: diff.beatmapId,
        title: set.title,
        version: diff.version,
        setId: set.onlineSetId ?? 0,
    });
}
