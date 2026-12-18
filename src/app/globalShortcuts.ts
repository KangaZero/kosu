import type { Action } from "@/input/bindings";

/**
 * Where a global shortcut works: everywhere, or only on screens that allow
 * overlays. There it either still takes the key, so gameplay never sees an
 * overlay key, or lets the key through to the screen (the music keys).
 */
export type ShortcutScope = "everywhere" | "overlayScreens" | "overlayScreensElsePassThrough";

export interface GlobalShortcut {
    readonly action: Action;
    readonly scope: ShortcutScope;
    readonly run: () => void;
}

/**
 * Run the first shortcut whose action the key matches (each action checks
 * its own bindings, so a key bound in another context still works here).
 * Returns whether the key was used.
 */
export function runGlobalShortcut(
    shortcuts: readonly GlobalShortcut[],
    matches: (action: Action) => boolean,
    overlaysAllowed: boolean
): boolean {
    const shortcut = shortcuts.find((candidate) => matches(candidate.action));
    if (!shortcut) return false;
    const allowed = shortcut.scope === "everywhere" || overlaysAllowed;
    if (allowed) shortcut.run();
    return allowed || shortcut.scope === "overlayScreens";
}
