/**
 * Binary search, written once. Every search in the game asks the same
 * question: in a sorted list, where does "before the target" stop?
 */
import { elementAt } from "@/core/typeHelpers";

/** Anything placed on a timeline (control points, hit objects, samples…). */
export interface Timed {
    readonly time: number;
}

/**
 * The first index in `[0, count)` where `isBefore` is false, given that it
 * is true for a prefix and false for the rest (C++ `std::partition_point`).
 * `count` when it is never false, `0` when it is never true.
 */
export function partitionPoint(count: number, isBefore: (index: number) => boolean): number {
    let low = 0;
    let high = count;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (isBefore(middle)) low = middle + 1;
        else high = middle;
    }
    return low;
}

/** First index whose time is at or after `time` (C++ `lower_bound`). `items` must be sorted by time. */
export function firstIndexAtOrAfter(items: readonly Timed[], time: number): number {
    return partitionPoint(items.length, (index) => elementAt(items, index).time < time);
}

/** First index whose time is after `time` (C++ `upper_bound`). `items` must be sorted by time. */
export function firstIndexAfter(items: readonly Timed[], time: number): number {
    return partitionPoint(items.length, (index) => elementAt(items, index).time <= time);
}

/**
 * Last index whose time is at or before `time`, or `-1` when every item is
 * later (osu!'s ControlPointAt / TimingPointAt). `items` must be sorted by time.
 */
export function lastIndexAtOrBefore(items: readonly Timed[], time: number): number {
    return firstIndexAfter(items, time) - 1;
}
