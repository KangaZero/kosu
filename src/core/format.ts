/** Display text for numbers shown in more than one place, so every screen agrees. */
import { clamp01 } from "@/core/math";
import {
    MILLISECONDS_PER_DAY,
    MILLISECONDS_PER_HOUR,
    MILLISECONDS_PER_MINUTE,
    MILLISECONDS_PER_SECOND,
    PERCENT_PER_UNIT,
} from "@/core/units";
import { strings } from "@/localisation";

/** Absorbs float error: 0.29 × 10 000 is 2899.9999…, which must still floor to 2900. */
const FLOAT_TOLERANCE = 1e-6;

/**
 * lazer's FloorToDecimalDigits: `value` floored to `decimals` places, so it
 * never reads rounded up. Unlike lazer, float error is absorbed first:
 * 2.01 × 100 is 200.9999…, and plain flooring would show 2.00.
 */
export function floorToDecimals(value: number, decimals: number): number {
    const scale = 10 ** decimals;
    return Math.floor(value * scale + FLOAT_TOLERANCE) / scale;
}

const ACCURACY_DECIMALS = 2;

/**
 * lazer's FormatAccuracy: a 0–1 accuracy as a percentage floored (never
 * rounded up) to 0.01%, so 99.996% reads 99.99%, never 100.00%.
 */
export function formatAccuracy(accuracy: number): string {
    const fraction = Number.isFinite(accuracy) ? clamp01(accuracy) : 0;
    return `${floorToDecimals(fraction * PERCENT_PER_UNIT, ACCURACY_DECIMALS).toFixed(ACCURACY_DECIMALS)}%`;
}

/** Star ratings show (and the song select filter compares them) at this many decimals. */
export const STAR_DECIMALS = 2;

/**
 * lazer's FormatStarRating: floored, never rounded up, so a 6.9999★ map
 * reads 6.99 (star medals cut off at whole numbers). "?" while unknown.
 */
export function formatStars(stars: number | null): string {
    return stars === null ? "?" : floorToDecimals(stars, STAR_DECIMALS).toFixed(STAR_DECIMALS);
}

/** A 0–1 fraction as a whole percentage: 0.456 → "46%". */
export function formatPercent(fraction: number): string {
    return `${Math.round(fraction * PERCENT_PER_UNIT)}%`;
}

const MULTIPLIER_DECIMALS = 2;

/** A rate or score multiplier: 1.3 → "1.30x". */
export function formatMultiplier(value: number, fractionDigits = MULTIPLIER_DECIMALS): string {
    return `${value.toFixed(fractionDigits)}x`;
}

/**
 * A signed millisecond offset: "+5 ms", "-2.5 ms". Zero (after rounding)
 * reads "0 ms", never "+0" or "-0".
 */
export function formatOffsetMs(milliseconds: number, fractionDigits = 0): string {
    const magnitude = Math.abs(milliseconds).toFixed(fractionDigits);
    if (Number(magnitude) === 0) return "0 ms";
    return `${milliseconds > 0 ? "+" : "-"}${magnitude} ms`;
}

const SECONDS_PER_MINUTE = 60;

/** A song position as "m:ss" ("-0:03" before the start). */
export function formatTime(milliseconds: number): string {
    const sign = milliseconds < 0 ? "-" : "";
    const totalSeconds = Math.floor(Math.abs(milliseconds) / MILLISECONDS_PER_SECOND);
    const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE);
    const seconds = totalSeconds % SECONDS_PER_MINUTE;
    return `${sign}${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** A whole number with thousands separators: 1234567 → "1,234,567". */
export function formatNumber(value: number): string {
    return Math.round(value).toLocaleString("en-US");
}

const THOUSAND = 1e3;
const MILLION = 1e6;
const BILLION = 1e9;
/** From this value on, a compact number drops its decimal ("123k", not "123.4k"). */
const COMPACT_WHOLE_FROM = 100;

/** Performance points as lazer shows them on a score: whole points with separators, "1,204pp". */
export function formatPerformance(pp: number): string {
    return `${formatNumber(pp)}pp`;
}

/** lazer's compact statistic: 1234 → "1.2k", 12345678 → "12.3M". */
export function formatCompactNumber(value: number): string {
    if (!Number.isFinite(value) || value < 0) return "0";
    if (value < THOUSAND) return String(Math.round(value));
    const [scaled, unit] =
        value < MILLION ? [value / THOUSAND, "k"] : value < BILLION ? [value / MILLION, "M"] : [value / BILLION, "B"];
    return `${scaled >= COMPACT_WHOLE_FROM ? Math.round(scaled) : scaled.toFixed(1).replace(/\.0$/, "")}${unit}`;
}

/** Binary size units: each unit is this many of the one below it. */
const BINARY_UNIT_FACTOR = 1024;
const BYTES_PER_KILOBYTE = BINARY_UNIT_FACTOR;
const BYTES_PER_MEGABYTE = BYTES_PER_KILOBYTE * BINARY_UNIT_FACTOR;
const BYTES_PER_GIGABYTE = BYTES_PER_MEGABYTE * BINARY_UNIT_FACTOR;

/** A file size in binary units: "0 KB", "1 KB" (the least a non-empty file shows), "3.4 MB", "1.25 GB". */
export function formatBytes(bytes: number): string {
    if (bytes < BYTES_PER_MEGABYTE) {
        const kilobytes = bytes > 0 ? Math.max(1, Math.round(bytes / BYTES_PER_KILOBYTE)) : 0;
        return `${kilobytes} KB`;
    }
    if (bytes < BYTES_PER_GIGABYTE) return `${(bytes / BYTES_PER_MEGABYTE).toFixed(1)} MB`;
    return `${(bytes / BYTES_PER_GIGABYTE).toFixed(2)} GB`;
}

const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;
/** Calendar lengths for "how long ago" text, in days: a 30-day month and a 365-day year. */
const DAYS_PER_MONTH = 30;
const DAYS_PER_YEAR = 365;
const SECONDS_PER_MONTH = SECONDS_PER_DAY * DAYS_PER_MONTH;
const SECONDS_PER_YEAR = SECONDS_PER_DAY * DAYS_PER_YEAR;

/** Total play time as osu-web's profile shows it: "5d 7h 42m" (whole minutes; days and hours only once reached). */
export function formatPlayTime(milliseconds: number): string {
    const units = strings().app.time;
    const played = Math.max(0, milliseconds);
    const days = Math.floor(played / MILLISECONDS_PER_DAY);
    const hours = Math.floor((played % MILLISECONDS_PER_DAY) / MILLISECONDS_PER_HOUR);
    const minutes = Math.floor((played % MILLISECONDS_PER_HOUR) / MILLISECONDS_PER_MINUTE);
    const parts = [
        days > 0 ? units.days(days) : "",
        days > 0 || hours > 0 ? units.hours(hours) : "",
        units.minutes(minutes),
    ];
    return parts.filter((part) => part !== "").join(" ");
}

/** The unit an age is counted in: the coarsest that fits. */
type AgeUnit = "minutes" | "hours" | "days" | "months" | "years";

/** How long ago, as a count of its coarsest unit, or null under a minute. */
function ageOf(elapsedMs: number): { readonly unit: AgeUnit; readonly count: number } | null {
    const seconds = Math.max(0, elapsedMs / MILLISECONDS_PER_SECOND);
    if (seconds < SECONDS_PER_MINUTE) return null;
    if (seconds < SECONDS_PER_HOUR) return { unit: "minutes", count: Math.floor(seconds / SECONDS_PER_MINUTE) };
    if (seconds < SECONDS_PER_DAY) return { unit: "hours", count: Math.floor(seconds / SECONDS_PER_HOUR) };
    if (seconds < SECONDS_PER_MONTH) return { unit: "days", count: Math.floor(seconds / SECONDS_PER_DAY) };
    if (seconds < SECONDS_PER_YEAR) return { unit: "months", count: Math.floor(seconds / SECONDS_PER_MONTH) };
    return { unit: "years", count: Math.floor(seconds / SECONDS_PER_YEAR) };
}

/** How long ago, compactly: "now", "5m", "3h", "2d", "4mo", "1y". */
export function formatAge(elapsedMs: number): string {
    const units = strings().app.time;
    const age = ageOf(elapsedMs);
    return age ? units[age.unit](age.count) : units.now;
}

/** How long ago, as a phrase: "just now", "5m ago", "2d ago". */
export function formatTimeAgo(elapsedMs: number): string {
    const units = strings().app.time;
    const age = ageOf(elapsedMs);
    return age ? units.ago(units[age.unit](age.count)) : units.justNow;
}
