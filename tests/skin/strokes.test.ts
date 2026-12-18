import { describe, expect, it } from "vitest";
import { segmentDistance, strokes } from "@/skin/kosu/raster";

describe("strokes", () => {
    it("treats a single point as a dot", () => {
        // 3-4-5 triangle: 5 px from the dot, minus half the 4 px width.
        expect(strokes([[10, 10]], 4)(13, 14)).toBe(3);
    });

    it("measures to the nearest piece, whatever the path order", () => {
        const segment = [0, 0, 10, 0];
        const arc = { cx: 0, cy: 20, r: 5, a0: 0, a1: Math.PI };
        expect(strokes([segment, arc], 2)(5, 3)).toBe(2);
        expect(strokes([arc, segment], 2)(5, 3)).toBe(2);
        expect(strokes([arc], 2)(0, 25)).toBe(-1);
    });

    it("uses the nearer end point outside an arc's angles", () => {
        // A half circle below its centre (y grows downwards); (0, 10) is straight above it.
        const halfCircle = { cx: 0, cy: 0, r: 5, a0: 0, a1: Math.PI };
        expect(strokes([halfCircle], 0)(0, -10)).toBeCloseTo(Math.hypot(5, 10), 12);
    });

    it("matches segmentDistance along a polyline", () => {
        const polyline = [0, 0, 10, 0, 10, 10];
        const sdf = strokes([polyline], 6);
        for (const [x, y] of [
            [4, 7],
            [12, 5],
            [-3, -4],
        ] as const) {
            const nearest = Math.min(segmentDistance(x, y, 0, 0, 10, 0), segmentDistance(x, y, 10, 0, 10, 10));
            expect(sdf(x, y)).toBe(nearest - 3);
        }
    });

    it("rejects a polyline without whole points when the stroke is built, not per pixel", () => {
        expect(() => strokes([[1, 2, 3]], 2)).toThrow(RangeError);
        expect(() => strokes([[]], 2)).toThrow(RangeError);
    });
});
