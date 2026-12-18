import { describe, expect, it, type Mock, vi } from "vitest";
import { type GlobalShortcut, runGlobalShortcut, type ShortcutScope } from "@/app/globalShortcuts";
import type { Action } from "@/input/bindings";

interface SpyShortcut extends GlobalShortcut {
    readonly run: Mock<() => void>;
}

function shortcutFor(action: Action, scope: ShortcutScope): SpyShortcut {
    return { action, scope, run: vi.fn<() => void>() };
}

const pressing =
    (pressed: Action) =>
    (action: Action): boolean =>
        action === pressed;

describe("runGlobalShortcut", () => {
    it("ignores keys no shortcut matches", () => {
        const settings = shortcutFor("toggleSettings", "overlayScreens");
        expect(runGlobalShortcut([settings], pressing("fullscreen"), true)).toBe(false);
        expect(settings.run).not.toHaveBeenCalled();
    });

    it("runs everywhere shortcuts on any screen", () => {
        const volumeUp = shortcutFor("volumeUp", "everywhere");
        expect(runGlobalShortcut([volumeUp], pressing("volumeUp"), false)).toBe(true);
        expect(volumeUp.run).toHaveBeenCalledOnce();
    });

    it("keeps overlay keys from gameplay without opening the overlay", () => {
        const settings = shortcutFor("toggleSettings", "overlayScreens");
        expect(runGlobalShortcut([settings], pressing("toggleSettings"), false)).toBe(true);
        expect(settings.run).not.toHaveBeenCalled();
        expect(runGlobalShortcut([settings], pressing("toggleSettings"), true)).toBe(true);
        expect(settings.run).toHaveBeenCalledOnce();
    });

    it("lets music keys through to screens without overlays", () => {
        const musicPlay = shortcutFor("musicPlay", "overlayScreensElsePassThrough");
        expect(runGlobalShortcut([musicPlay], pressing("musicPlay"), false)).toBe(false);
        expect(musicPlay.run).not.toHaveBeenCalled();
        expect(runGlobalShortcut([musicPlay], pressing("musicPlay"), true)).toBe(true);
        expect(musicPlay.run).toHaveBeenCalledOnce();
    });

    it("runs only the first matching shortcut", () => {
        const first = shortcutFor("screenshot", "everywhere");
        const second = shortcutFor("fullscreen", "everywhere");
        const bothMatch = (): boolean => true;
        runGlobalShortcut([first, second], bothMatch, true);
        expect(first.run).toHaveBeenCalledOnce();
        expect(second.run).not.toHaveBeenCalled();
    });
});
