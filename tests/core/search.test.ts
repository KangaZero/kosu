import { describe, expect, it } from "vitest";
import { firstIndexAfter, firstIndexAtOrAfter, lastIndexAtOrBefore, partitionPoint } from "@/core/search";

const timeline = [0, 100, 100, 200].map((time) => ({ time }));

describe("partitionPoint", () => {
    it("finds where a true prefix ends", () => {
        const values = [1, 3, 5, 7, 9];
        expect(partitionPoint(values.length, (index) => (values[index] ?? 0) < 6)).toBe(3);
    });

    it("returns 0 when nothing is before, and count when everything is", () => {
        expect(partitionPoint(4, () => false)).toBe(0);
        expect(partitionPoint(4, () => true)).toBe(4);
        expect(partitionPoint(0, () => true)).toBe(0);
    });
});

describe("timeline searches", () => {
    it("lower bound: the first item at or after the time", () => {
        expect(firstIndexAtOrAfter(timeline, 100)).toBe(1);
        expect(firstIndexAtOrAfter(timeline, 150)).toBe(3);
        expect(firstIndexAtOrAfter(timeline, 500)).toBe(4);
    });

    it("upper bound: the first item after the time", () => {
        expect(firstIndexAfter(timeline, 100)).toBe(3);
        expect(firstIndexAfter(timeline, -1)).toBe(0);
    });

    it("the last item at or before the time, or -1 before the first", () => {
        expect(lastIndexAtOrBefore(timeline, 100)).toBe(2);
        expect(lastIndexAtOrBefore(timeline, 199)).toBe(2);
        expect(lastIndexAtOrBefore(timeline, 200)).toBe(3);
        expect(lastIndexAtOrBefore(timeline, -1)).toBe(-1);
        expect(lastIndexAtOrBefore([], 0)).toBe(-1);
    });
});
