import { describe, expect, it, vi } from "vitest";
import { DANGEROUS_HOLD_ACTIVATION_DELAY_MS, HoldToConfirm } from "@/ui/holdToConfirm";

/** One 60 fps frame, ms. */
const FRAME_MS = 1000 / 60;

/** Step `hold` frame by frame for `totalMs`. */
function run(hold: HoldToConfirm, totalMs: number): void {
    for (let elapsed = 0; elapsed < totalMs; elapsed += FRAME_MS) hold.update(FRAME_MS);
}

describe("HoldToConfirm", () => {
    it("confirms once, after the full activation delay of holding", () => {
        const confirm = vi.fn();
        const hold = new HoldToConfirm(confirm);
        hold.begin();
        run(hold, DANGEROUS_HOLD_ACTIVATION_DELAY_MS - 2 * FRAME_MS);
        expect(confirm).not.toHaveBeenCalled();
        expect(hold.progress).toBeGreaterThan(0.9);
        run(hold, 3 * FRAME_MS);
        expect(confirm).toHaveBeenCalledTimes(1);
        expect(hold.progress).toBe(1);
        hold.begin();
        run(hold, DANGEROUS_HOLD_ACTIVATION_DELAY_MS);
        expect(confirm).toHaveBeenCalledTimes(1);
    });

    it("fills with Easing.Out: past half way at half time", () => {
        const hold = new HoldToConfirm(() => {});
        hold.begin();
        hold.update(DANGEROUS_HOLD_ACTIVATION_DELAY_MS / 2);
        expect(hold.progress).toBeCloseTo(0.75);
    });

    it("keeps the fill for 200 ms after an early release, then drains it within 200 ms more", () => {
        const confirm = vi.fn();
        const hold = new HoldToConfirm(confirm);
        hold.begin();
        hold.update(DANGEROUS_HOLD_ACTIVATION_DELAY_MS / 2);
        hold.abort();
        hold.update(199);
        expect(hold.progress).toBeCloseTo(0.75);
        hold.update(101);
        expect(hold.progress).toBeGreaterThan(0);
        expect(hold.progress).toBeLessThan(0.75);
        hold.update(100);
        expect(hold.progress).toBe(0);
        expect(hold.holding).toBe(false);
        expect(confirm).not.toHaveBeenCalled();
    });

    it("resumes from the current fill, taking only the remaining share of the delay", () => {
        const confirm = vi.fn();
        const hold = new HoldToConfirm(confirm);
        hold.begin();
        hold.update(DANGEROUS_HOLD_ACTIVATION_DELAY_MS / 2);
        hold.abort();
        hold.update(50);
        hold.begin();
        // A quarter is left, so a quarter of the delay finishes it.
        hold.update(DANGEROUS_HOLD_ACTIVATION_DELAY_MS / 4 - 1);
        expect(confirm).not.toHaveBeenCalled();
        hold.update(1);
        expect(confirm).toHaveBeenCalledTimes(1);
    });
});
