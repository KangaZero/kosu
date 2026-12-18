/**
 * osu!'s 1024×768 reference screen: stable's skin space and lazer's legacy
 * HUD units are laid out in it, then scaled to the real screen.
 */
export const REFERENCE_WIDTH = 1024;
export const REFERENCE_HEIGHT = 768;

/** Pixels per reference unit when only the height counts (stable's 768-high skin space). */
export function scaleToReferenceHeight(screenHeight: number): number {
    return screenHeight / REFERENCE_HEIGHT;
}

/** Pixels per reference unit with the whole 1024×768 space fitted inside the screen. */
export function scaleToReferenceScreen(screenWidth: number, screenHeight: number): number {
    return Math.min(screenWidth / REFERENCE_WIDTH, screenHeight / REFERENCE_HEIGHT);
}
