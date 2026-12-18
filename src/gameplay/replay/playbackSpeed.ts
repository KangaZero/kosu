import { formatMultiplier } from "@/core/format";
import { clamp, clamp01 } from "@/core/math";
/**
 * lazer's ReplayPlayer playback speed (PlaybackSettings): the viewer's
 * speed multiplies the mods' rate on the track's tempo (pitch is kept), so
 * a DT replay at 0.5x plays at 0.75x of the song. Only the clock's rate
 * changes: the replay's events are still applied in their recorded order
 * at their recorded times, so judgement is identical at any speed.
 */

export const REPLAY_SPEED_MIN = 0.25;
export const REPLAY_SPEED_MAX = 2;
export const REPLAY_SPEED_STEP = 0.05;
export const REPLAY_SPEED_DEFAULT = 1;
/** Decimal places a snapped speed is rounded to, dropping float noise from the step multiple. */
const SNAPPED_SPEED_DECIMALS = 6;

/** A speed the slider can hold: within range and on its step. */
export function clampReplaySpeed(speed: number): number {
    if (!Number.isFinite(speed)) return REPLAY_SPEED_DEFAULT;
    const s = clamp(speed, REPLAY_SPEED_MIN, REPLAY_SPEED_MAX);
    return Number((Math.round(s / REPLAY_SPEED_STEP) * REPLAY_SPEED_STEP).toFixed(SNAPPED_SPEED_DECIMALS));
}

/** The track's rate for a replay: the mods' rate times the viewer's speed. */
export function replayTrackRate(modRate: number, speed: number): number {
    const base = modRate > 0 && Number.isFinite(modRate) ? modRate : 1;
    return base * clampReplaySpeed(speed);
}

/** lazer shows the speed as "1.00x". */
export function formatReplaySpeed(speed: number): string {
    return formatMultiplier(clampReplaySpeed(speed));
}

/** Where `time` sits between `start` and `end` (0–1). */
export function seekFraction(time: number, start: number, end: number): number {
    if (!(end > start)) return 0;
    return clamp01((time - start) / (end - start));
}

/** The song time at `fraction` of the way from `start` to `end`. */
export function seekTimeAt(fraction: number, start: number, end: number): number {
    const f = Number.isFinite(fraction) ? clamp01(fraction) : 0;
    return start + (end - start) * f;
}
