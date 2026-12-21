/**
 * Dev-only stutter watch: reports main-thread frames that run past the
 * browser's 50 ms long-animation-frame threshold (a 60 Hz frame has 16.7 ms).
 * It catches freezes such as GC pauses, shader compiles or big uploads, not
 * micro-stutter: the FPS counter's worst gap shows those. Frames are gathered
 * for a second and reported as one line, so a bad spell doesn't flood the
 * console. Chromium only (Chrome / Edge 123+); elsewhere it does nothing.
 *
 * https://developer.mozilla.org/en-US/docs/Web/API/Performance_API/Long_animation_frame_timing
 */

/** One script that ran in a long frame. TypeScript's DOM types don't include these entries yet. */
export interface LongFrameScript {
    /** What called the script, e.g. "FrameRequestCallback" or "DOMWindow.onmessage". */
    readonly invoker: string;
    readonly sourceFunctionName: string;
    readonly sourceURL: string;
    /** How long it ran (ms). */
    readonly duration: number;
}

/** A long-animation-frame entry: the fields read here. */
export interface LongAnimationFrame extends PerformanceEntry {
    /** How long (ms) the frame kept input waiting: its duration past 50 ms, summed over its long tasks. */
    readonly blockingDuration: number;
    readonly scripts: readonly LongFrameScript[];
}

const LONG_FRAME_ENTRY_TYPE = "long-animation-frame";
/** Long frames are gathered for this long (ms) after the first one, then reported as one line. */
const REPORT_WINDOW_MS = 1000;

export function isLongAnimationFrame(entry: PerformanceEntry): entry is LongAnimationFrame {
    return entry.entryType === LONG_FRAME_ENTRY_TYPE && "scripts" in entry && "blockingDuration" in entry;
}

/** A script's URL without the origin and Vite's cache-busting query, e.g. "/src/app/FrameLoop.ts". */
function scriptPath(sourceURL: string): string {
    return sourceURL.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "").replace(/\?.*$/, "");
}

/** The script that ran longest in a frame, or null when the time went to style, layout and paint. */
function slowestScript(frame: LongAnimationFrame): LongFrameScript | null {
    let slowest: LongFrameScript | null = null;
    for (const script of frame.scripts) if (slowest === null || script.duration > slowest.duration) slowest = script;
    return slowest;
}

/** "tick /src/app/FrameLoop.ts ran 95 ms": the function (its invoker when anonymous), its file, and how long it ran. */
function describeScript(script: LongFrameScript): string {
    // A module's top-level run has no function and is invoked by its own URL: name it by path, once.
    const name = script.sourceFunctionName || scriptPath(script.invoker);
    const path = scriptPath(script.sourceURL);
    return [name, path === name ? "" : path, `ran ${Math.round(script.duration)} ms`]
        .filter((part) => part !== "")
        .join(" ");
}

/** One report line for `count` long frames, `worst` the longest of them, while `screen` was showing. */
export function describeLongFrames(count: number, worst: LongAnimationFrame, screen: string): string {
    const frames = count === 1 ? "1 long frame" : `${count} long frames`;
    const script = slowestScript(worst);
    const cause = script === null ? "no script: style, layout or paint" : describeScript(script);
    return `[stutter] ${frames} on ${screen}, worst ${Math.round(worst.duration)} ms (${Math.round(worst.blockingDuration)} ms blocking): ${cause}`;
}

/**
 * Starts the watch: `currentScreen` names what was showing when a report goes
 * out. Returns a function that stops it.
 */
export function watchLongFrames(currentScreen: () => string): () => void {
    if (!PerformanceObserver.supportedEntryTypes.includes(LONG_FRAME_ENTRY_TYPE)) return () => {};
    let count = 0;
    let worst: LongAnimationFrame | null = null;
    let reportTimer: ReturnType<typeof setTimeout> | undefined;
    const report = (): void => {
        if (worst !== null) console.warn(describeLongFrames(count, worst, currentScreen()));
        count = 0;
        worst = null;
        reportTimer = undefined;
    };
    const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
            if (!isLongAnimationFrame(entry)) continue;
            count++;
            if (worst === null || entry.duration > worst.duration) worst = entry;
            reportTimer ??= setTimeout(report, REPORT_WINDOW_MS);
        }
    });
    // buffered: also replays the long frames from before the watch started (page load, boot).
    observer.observe({ type: LONG_FRAME_ENTRY_TYPE, buffered: true });
    return () => {
        observer.disconnect();
        clearTimeout(reportTimer);
    };
}
