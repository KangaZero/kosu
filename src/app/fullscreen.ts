/**
 * Fullscreen that never leaves a rejected promise behind. The browser
 * refuses without a click or key press, in a frame without
 * allowfullscreen, and where the API is missing (iPhone Safari); the
 * request is made synchronously, so it still counts as part of the
 * gesture that called it.
 */
const FULLSCREEN_OPTIONS: FullscreenOptions = { navigationUI: "hide" };

async function attempt(change: () => Promise<void>): Promise<boolean> {
    try {
        await change();
        return true;
    } catch (error) {
        console.warn("[fullscreen] the browser refused", error);
        return false;
    }
}

/** Resolves false when the browser refused. */
export function enterDocumentFullscreen(): Promise<boolean> {
    return attempt(() => document.documentElement.requestFullscreen(FULLSCREEN_OPTIONS));
}

/** Resolves false when the browser refused. */
export function toggleDocumentFullscreen(): Promise<boolean> {
    return attempt(() =>
        document.fullscreenElement
            ? document.exitFullscreen()
            : document.documentElement.requestFullscreen(FULLSCREEN_OPTIONS)
    );
}
