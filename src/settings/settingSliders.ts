import { formatOffsetMs, formatPercent } from "@/core/format";
import { strings } from "@/localisation";
import type { GameSettings } from "@/settings/Settings";

/** How a number setting is named and how its value reads. */
export interface SliderDisplay {
    /** Read when a panel is built, so it follows the page's language (set at boot, after this module loads). */
    readonly caption: () => string;
    readonly format: (value: number) => string;
}

/**
 * Number settings that more than one panel shows (settings, the player
 * loader, replay settings): one caption and one format each, so the panels
 * can't drift apart.
 */
export const SETTING_SLIDERS = {
    backgroundDim: { caption: () => strings().sliders.backgroundDim, format: formatPercent },
    backgroundBlur: { caption: () => strings().sliders.backgroundBlur, format: formatPercent },
    audioOffset: { caption: () => strings().sliders.audioOffset, format: formatOffsetMs },
} as const satisfies Partial<Record<keyof GameSettings, SliderDisplay>>;
