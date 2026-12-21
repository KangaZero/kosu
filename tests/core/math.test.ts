import { describe, expect, it } from "vitest";
import { snapToStep } from "@/core/math";

describe("snapToStep", () => {
    it.each([
        [10.12, 2, 10],
        [10.26, 2, 10.5],
        [10.74, 2, 10.5],
        [10.13, 4, 10.25],
        [-3.3, 2, -3.5],
        [7, 4, 7],
    ])("snaps %d to 1/%d → %d", (value, stepsPerUnit, expected) => {
        expect(snapToStep(value, stepsPerUnit)).toBe(expected);
    });

    it("gives the same value for changes smaller than half a step, so a redraw guard skips them", () => {
        expect(snapToStep(100.3, 2)).toBe(snapToStep(100.45, 2));
        expect(snapToStep(100.3, 2)).not.toBe(snapToStep(100.8, 2));
    });
});
