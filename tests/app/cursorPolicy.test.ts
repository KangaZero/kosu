import { describe, expect, it } from "vitest";
import { type CursorInputs, cursorVisibility } from "@/app/cursorPolicy";

/** A mouse in the main menu, game-drawn cursors. */
const menuWithMouse: CursorInputs = {
    pointerSeen: true,
    touch: false,
    gameplayProvides: false,
    gameplayActive: false,
    replayLoaded: false,
    overlayOpen: false,
    screenShowsMenuCursor: true,
    systemCursorInMenus: false,
    virtualPointer: false,
    gameplayCursorDuringTouch: false,
};

/** Playing a map with the mouse. */
const playing: CursorInputs = {
    ...menuWithMouse,
    gameplayProvides: true,
    gameplayActive: true,
    screenShowsMenuCursor: false,
};

describe("cursorVisibility", () => {
    it("shows the menu cursor in menus", () => {
        expect(cursorVisibility(menuWithMouse)).toEqual({ menuCursor: true, gameplayCursor: false, osCursor: false });
    });

    it("shows nothing until a pointer has moved", () => {
        expect(cursorVisibility({ ...menuWithMouse, pointerSeen: false })).toEqual({
            menuCursor: false,
            gameplayCursor: false,
            osCursor: false,
        });
    });

    it("puts the OS cursor in the menu cursor's place", () => {
        expect(cursorVisibility({ ...menuWithMouse, systemCursorInMenus: true })).toEqual({
            menuCursor: false,
            gameplayCursor: false,
            osCursor: true,
        });
    });

    it("keeps drawing the menu cursor while the pointer is locked", () => {
        const locked = cursorVisibility({ ...menuWithMouse, systemCursorInMenus: true, virtualPointer: true });
        expect(locked.menuCursor).toBe(true);
        expect(locked.osCursor).toBe(false);
    });

    it("hides the menu and OS cursors for touch", () => {
        const touched = cursorVisibility({ ...menuWithMouse, touch: true, systemCursorInMenus: true });
        expect(touched.menuCursor).toBe(false);
        expect(touched.osCursor).toBe(false);
    });

    it("shows only the gameplay cursor while playing", () => {
        expect(cursorVisibility(playing)).toEqual({ menuCursor: false, gameplayCursor: true, osCursor: false });
    });

    it("shows the menu cursor over gameplay when an overlay opens", () => {
        expect(cursorVisibility({ ...playing, overlayOpen: true })).toEqual({
            menuCursor: true,
            gameplayCursor: false,
            osCursor: false,
        });
    });

    it("shows the menu cursor on the pause menu", () => {
        expect(cursorVisibility({ ...playing, gameplayActive: false })).toEqual({
            menuCursor: true,
            gameplayCursor: false,
            osCursor: false,
        });
    });

    it("shows both cursors while a replay drives gameplay", () => {
        expect(cursorVisibility({ ...playing, replayLoaded: true, pointerSeen: false })).toEqual({
            menuCursor: false,
            gameplayCursor: true,
            osCursor: false,
        });
        expect(cursorVisibility({ ...playing, replayLoaded: true })).toEqual({
            menuCursor: true,
            gameplayCursor: true,
            osCursor: false,
        });
    });

    it("shows the gameplay cursor for touch only when the setting allows it", () => {
        expect(cursorVisibility({ ...playing, touch: true }).gameplayCursor).toBe(false);
        expect(cursorVisibility({ ...playing, touch: true, gameplayCursorDuringTouch: true }).gameplayCursor).toBe(
            true
        );
    });
});
