import { describe, expect, it } from "vitest";
import { KeyTracker } from "@/gameplay/hud/KeyCounter";
import type { GameplayButton } from "@/gameplay/input/GameplayInput";

type ButtonCounts = Record<GameplayButton, number>;
type ButtonsDown = Record<GameplayButton, boolean>;

const NONE_DOWN: ButtonsDown = { K1: false, K2: false, M1: false, M2: false };
const NO_COUNTS: ButtonCounts = { K1: 0, K2: 0, M1: 0, M2: 0 };

/** lazer's layout: K1 and M1 drive one counter, K2 and M2 the other. */
const combinedTracker = (): KeyTracker =>
    new KeyTracker([
        { name: "K1", buttons: ["K1", "M1"], color: 0 },
        { name: "K2", buttons: ["K2", "M2"], color: 0 },
    ]);

describe("KeyTracker", () => {
    it("starts from the highest total of each counter's buttons when built mid-play", () => {
        const tracker = combinedTracker();
        tracker.update(NONE_DOWN, { K1: 3, K2: 1, M1: 5, M2: 0 });
        expect(tracker.counts).toEqual([5, 1]);
    });

    it("counts a press of either button once", () => {
        const tracker = combinedTracker();
        tracker.update(NONE_DOWN, NO_COUNTS);
        tracker.update({ ...NONE_DOWN, K1: true }, { ...NO_COUNTS, K1: 1 });
        tracker.update(NONE_DOWN, { ...NO_COUNTS, K1: 1 });
        tracker.update({ ...NONE_DOWN, M1: true }, { ...NO_COUNTS, K1: 1, M1: 1 });
        expect(tracker.counts).toEqual([2, 0]);
    });

    it("doesn't count a second button pressed while the counter is already held", () => {
        const tracker = combinedTracker();
        tracker.update(NONE_DOWN, NO_COUNTS);
        tracker.update({ ...NONE_DOWN, K1: true }, { ...NO_COUNTS, K1: 1 });
        tracker.update({ ...NONE_DOWN, K1: true, M1: true }, { ...NO_COUNTS, K1: 1, M1: 1 });
        expect(tracker.counts).toEqual([1, 0]);
    });

    it("reports a counter down while any of its buttons is", () => {
        const tracker = combinedTracker();
        expect(tracker.isDown(0, { ...NONE_DOWN, M1: true })).toBe(true);
        expect(tracker.isDown(1, { ...NONE_DOWN, M1: true })).toBe(false);
    });
});
