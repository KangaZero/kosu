import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Debounced } from "@/core/Debounced";

const DELAY_MS = 400;

describe("Debounced", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("runs once, after the last schedule has waited the delay", () => {
        const run = vi.fn();
        const debounced = new Debounced(run, DELAY_MS);
        debounced.schedule();
        vi.advanceTimersByTime(DELAY_MS - 1);
        debounced.schedule();
        vi.advanceTimersByTime(DELAY_MS - 1);
        expect(run).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("flushes a waiting call at once, and only a waiting one", () => {
        const run = vi.fn();
        const debounced = new Debounced(run, DELAY_MS);
        debounced.flush();
        expect(run).not.toHaveBeenCalled();
        debounced.schedule();
        debounced.flush();
        expect(run).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(DELAY_MS);
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("drops a cancelled call", () => {
        const run = vi.fn();
        const debounced = new Debounced(run, DELAY_MS);
        debounced.schedule();
        debounced.cancel();
        vi.advanceTimersByTime(DELAY_MS);
        expect(run).not.toHaveBeenCalled();
    });
});
