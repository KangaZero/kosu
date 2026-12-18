import { formatOffsetMs, formatPercent } from "@/core/format";
import type { GameSettings } from "@/settings/Settings";

/** How a number setting is named and how its value reads. */
export interface SliderDisplay {
    readonly caption: string;
    readonly format: (value: number) => string;
}

/**
 * Number settings that more than one panel shows (settings, the player
 * loader, replay settings): one caption and one format each, so the panels
 * can't drift apart.
 */
export const SETTING_SLIDERS = {
    backgroundDim: { caption: "Background dim", format: formatPercent },
    backgroundBlur: { caption: "Background blur", format: formatPercent },
    audioOffset: { caption: "Audio offset", format: formatOffsetMs },
} as const satisfies Partial<Record<keyof GameSettings, SliderDisplay>>;
