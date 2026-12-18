import { describe, expect, it } from "vitest";
import { Easing, type EasingFn } from "@/core/easing";
import { shakeOffset } from "@/gameplay/drawables/DrawableHitCircle";

/** lazer's Shake(): MoveToX legs, each [target px, length in swings, easing]. */
const LAZER_LEGS: readonly (readonly [number, number, EasingFn])[] = [
    [8, 0.5, Easing.OutSine],
    [-8, 1, Easing.InOutSine],
    [8, 1, Easing.InOutSine],
    [-8, 1, Easing.InOutSine],
    [0, 0.5, Easing.InSine],
];
const SWING_MS = 30;

/** Where lazer's chained moves put the circle `elapsed` ms into the shake. */
function lazerShake(elapsed: number): number {
    let from = 0;
    let start = 0;
    for (const [target, swings, easing] of LAZER_LEGS) {
        const length = swings * SWING_MS;
        if (elapsed <= start + length) return from + (target - from) * easing((elapsed - start) / length);
        from = target;
        start += length;
    }
    return 0;
}

describe("shakeOffset", () => {
    it("matches lazer's chained sine-eased moves through the whole 120 ms", () => {
        for (let elapsed = 0; elapsed <= 120; elapsed += 0.5) {
            expect(shakeOffset(1000 + elapsed, 1000)).toBeCloseTo(lazerShake(elapsed), 9);
        }
    });

    it("peaks at the full 8 px on every swing and rests outside the shake", () => {
        expect(shakeOffset(15, 0)).toBeCloseTo(8, 9);
        expect(shakeOffset(105, 0)).toBeCloseTo(-8, 9);
        expect(shakeOffset(-1, 0)).toBe(0);
        expect(shakeOffset(121, 0)).toBe(0);
    });
});
