import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import {
    describeLongFrames,
    isLongAnimationFrame,
    type LongAnimationFrame,
    type LongFrameScript,
    watchLongFrames,
} from "@/debug/longFrames";

const LONG_FRAME = "long-animation-frame";
/** The watch's report window (ms), mirrored here. */
const REPORT_WINDOW_MS = 1000;

function script(invoker: string, sourceFunctionName: string, sourceURL: string, duration: number): LongFrameScript {
    return { invoker, sourceFunctionName, sourceURL, duration };
}

function longFrame(
    duration: number,
    blockingDuration: number,
    scripts: readonly LongFrameScript[]
): LongAnimationFrame {
    return {
        name: LONG_FRAME,
        entryType: LONG_FRAME,
        startTime: 0,
        duration,
        blockingDuration,
        scripts,
        toJSON: () => ({}),
    };
}

/** Stands in for the browser's PerformanceObserver with long-animation-frame support: the test hands it entries. */
class FakePerformanceObserver {
    static readonly supportedEntryTypes: readonly string[] = [LONG_FRAME];
    static latest: FakePerformanceObserver | null = null;
    disconnected = false;

    constructor(private readonly callback: (list: { getEntries(): PerformanceEntry[] }) => void) {
        FakePerformanceObserver.latest = this;
    }

    observe(): void {
        // Entries arrive through deliver().
    }

    disconnect(): void {
        this.disconnected = true;
    }

    deliver(entries: PerformanceEntry[]): void {
        this.callback({ getEntries: () => entries });
    }
}

function watchingObserver(): FakePerformanceObserver {
    const observer = FakePerformanceObserver.latest;
    if (observer === null) throw new Error("the watch made no PerformanceObserver");
    return observer;
}

describe("isLongAnimationFrame", () => {
    it("accepts a long-animation-frame entry", () => {
        expect(isLongAnimationFrame(longFrame(60, 10, []))).toBe(true);
    });

    it("rejects other entry types and entries without the frame fields", () => {
        expect(isLongAnimationFrame({ ...longFrame(60, 10, []), entryType: "longtask" })).toBe(false);
        expect(
            isLongAnimationFrame({
                name: LONG_FRAME,
                entryType: LONG_FRAME,
                startTime: 0,
                duration: 60,
                toJSON: () => ({}),
            })
        ).toBe(false);
    });
});

describe("describeLongFrames", () => {
    it("names the slowest script of the worst frame, without the origin or Vite's query", () => {
        const worst = longFrame(120, 70, [
            script("FrameRequestCallback", "tick", "http://127.0.0.1:5173/src/app/FrameLoop.ts?t=1734", 95),
            script("DOMWindow.onmessage", "onMessage", "http://127.0.0.1:5173/src/audio/AudioEngine.ts", 10),
        ]);
        expect(describeLongFrames(3, worst, "SongSelectScreen")).toBe(
            "[stutter] 3 long frames on SongSelectScreen, worst 120 ms (70 ms blocking): tick /src/app/FrameLoop.ts ran 95 ms"
        );
    });

    it("names a module's top-level run by its path once (Chrome makes the invoker the module's URL)", () => {
        const moduleURL = "http://127.0.0.1:5173/src/main.ts";
        const worst = longFrame(165, 115, [script(moduleURL, "", moduleURL, 164)]);
        expect(describeLongFrames(4, worst, "IntroScreen")).toBe(
            "[stutter] 4 long frames on IntroScreen, worst 165 ms (115 ms blocking): /src/main.ts ran 164 ms"
        );
    });

    it("falls back to the invoker for an anonymous script with no URL", () => {
        const worst = longFrame(80.4, 30.6, [script("DOMWindow.onmessage", "", "", 79.6)]);
        expect(describeLongFrames(1, worst, "PlayerScreen")).toBe(
            "[stutter] 1 long frame on PlayerScreen, worst 80 ms (31 ms blocking): DOMWindow.onmessage ran 80 ms"
        );
    });

    it("says so when no script ran", () => {
        expect(describeLongFrames(1, longFrame(64, 14, []), "boot")).toBe(
            "[stutter] 1 long frame on boot, worst 64 ms (14 ms blocking): no script: style, layout or paint"
        );
    });
});

describe("watchLongFrames", () => {
    it("does nothing where the browser doesn't report long frames", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const stop = watchLongFrames(() => "MainMenuScreen");
        stop();
        expect(warn).not.toHaveBeenCalled();
        warn.mockRestore();
    });

    describe("with long-frame support", () => {
        let warn: MockInstance<Console["warn"]>;

        beforeEach(() => {
            vi.useFakeTimers();
            vi.stubGlobal("PerformanceObserver", FakePerformanceObserver);
            warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        });

        afterEach(() => {
            warn.mockRestore();
            vi.unstubAllGlobals();
            vi.useRealTimers();
            FakePerformanceObserver.latest = null;
        });

        it("reports a second's long frames as one line, naming the screen showing at report time", () => {
            let screen = "SongSelectScreen";
            watchLongFrames(() => screen);
            const notALongFrame = { ...longFrame(500, 0, []), entryType: "longtask" };
            watchingObserver().deliver([longFrame(60, 10, []), longFrame(150, 100, []), notALongFrame]);
            watchingObserver().deliver([longFrame(90, 40, [])]);
            vi.advanceTimersByTime(REPORT_WINDOW_MS - 1);
            expect(warn).not.toHaveBeenCalled();
            screen = "PlayerScreen";
            vi.advanceTimersByTime(1);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn).toHaveBeenLastCalledWith(
                "[stutter] 3 long frames on PlayerScreen, worst 150 ms (100 ms blocking): no script: style, layout or paint"
            );
        });

        it("starts a fresh window after each report", () => {
            watchLongFrames(() => "PlayerScreen");
            watchingObserver().deliver([longFrame(200, 150, []), longFrame(70, 20, [])]);
            vi.advanceTimersByTime(REPORT_WINDOW_MS);
            watchingObserver().deliver([longFrame(55, 5, [])]);
            vi.advanceTimersByTime(REPORT_WINDOW_MS);
            expect(warn).toHaveBeenCalledTimes(2);
            expect(warn).toHaveBeenLastCalledWith(
                "[stutter] 1 long frame on PlayerScreen, worst 55 ms (5 ms blocking): no script: style, layout or paint"
            );
        });

        it("stops observing and drops a pending report when stopped", () => {
            const stop = watchLongFrames(() => "PlayerScreen");
            watchingObserver().deliver([longFrame(120, 70, [])]);
            stop();
            vi.advanceTimersByTime(REPORT_WINDOW_MS);
            expect(watchingObserver().disconnected).toBe(true);
            expect(warn).not.toHaveBeenCalled();
        });
    });
});
