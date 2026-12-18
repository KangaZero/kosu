/** What decides which cursor shows (the inputs of lazer's GlobalCursorDisplay). */
export interface CursorInputs {
    /** A mouse, pen or finger has moved since the game started. */
    readonly pointerSeen: boolean;
    /** The last pointer was a finger. */
    readonly touch: boolean;
    /** A gameplay screen provides its own cursor. */
    readonly gameplayProvides: boolean;
    /** Gameplay's cursor is live: playing, not on the pause or fail menu. */
    readonly gameplayActive: boolean;
    /** Autoplay or a replay drives the gameplay cursor. */
    readonly replayLoaded: boolean;
    readonly overlayOpen: boolean;
    /** The current screen shows the menu cursor (true with no screen). */
    readonly screenShowsMenuCursor: boolean;
    /** "Use system cursor in menus". */
    readonly systemCursorInMenus: boolean;
    /** The pointer is locked and the mouse drives the virtual cursor, so the browser hides the OS cursor. */
    readonly virtualPointer: boolean;
    /** "Show gameplay cursor during touch input". */
    readonly gameplayCursorDuringTouch: boolean;
}

export interface CursorVisibility {
    readonly menuCursor: boolean;
    readonly gameplayCursor: boolean;
    /** The OS cursor, which only ever stands in for the menu cursor. */
    readonly osCursor: boolean;
}

/**
 * Which cursors show. lazer hides cursors until a mouse has been seen, and
 * for touch. Gameplay provides the cursor unless its pause or fail menu or
 * an overlay is up, or a replay drives it. "Use system cursor in menus"
 * puts the OS cursor in the menu cursor's place, except while the pointer
 * is locked (the browser hides it then, so the game keeps drawing its own).
 */
export function cursorVisibility(inputs: CursorInputs): CursorVisibility {
    const mouseInput = inputs.pointerSeen && !inputs.touch;
    const overlayOverGameplay = inputs.gameplayProvides && inputs.overlayOpen;
    const menuProvided = inputs.gameplayProvides
        ? !inputs.gameplayActive || inputs.replayLoaded || overlayOverGameplay
        : inputs.screenShowsMenuCursor;
    const systemCursor = inputs.systemCursorInMenus && !inputs.virtualPointer;
    const playerDrives = inputs.pointerSeen && (!inputs.touch || inputs.gameplayCursorDuringTouch);
    return {
        menuCursor: mouseInput && menuProvided && !systemCursor,
        gameplayCursor: inputs.gameplayActive && !overlayOverGameplay && (inputs.replayLoaded || playerDrives),
        osCursor: systemCursor && menuProvided && !inputs.touch,
    };
}
