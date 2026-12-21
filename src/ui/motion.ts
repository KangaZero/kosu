import { Bindable, type ReadonlyBindable } from "@/core/Bindable";
import type { ReduceMotionMode } from "@/settings/Settings";

/** The media query for the system's "reduce motion" accessibility setting. */
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/**
 * Whether decorative motion is reduced right now (Settings → Graphics →
 * Reduce motion, where "auto" follows the system setting). Game keeps it
 * in sync; animated menu components read it each frame or follow its
 * changes. Gameplay animations ignore it: approach circles and hit
 * animations are the game itself.
 */
export const reducedMotion = new Bindable(false);

/** The effective state: "auto" follows the system, "on" and "off" override it. */
export function resolveReducedMotion(mode: ReduceMotionMode, systemPrefersReduced: boolean): boolean {
    return mode === "auto" ? systemPrefersReduced : mode === "on";
}

/**
 * Keep `target` resolved from the setting and the system query, which
 * fires `change` when the user flips the OS setting while the game runs.
 * Returns the unsubscribe.
 */
export function syncReducedMotion(
    mode: ReadonlyBindable<ReduceMotionMode>,
    system: Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener">,
    target: Bindable<boolean>
): () => void {
    const update = (): void => {
        target.value = resolveReducedMotion(mode.value, system.matches);
    };
    const unbindMode = mode.bind(update, true);
    system.addEventListener("change", update);
    return () => {
        unbindMode();
        system.removeEventListener("change", update);
    };
}
