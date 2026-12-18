import { colorChannels } from "@/core/color";
import { SKIN_DEFAULTS, type SkinConfig } from "@/skin/SkinIni";
import { generateWosuSkin } from "@/skin/wosu/elements";
import type { WosuSkinOptions } from "@/skin/wosu/options";
import { encodePng } from "@/skin/wosu/png";

/** The scale a generated @2x image carries. */
const HIGH_RES_SCALE = 0.5;

/** skin.ini's "r,g,b" colour text. */
const skinIniRgb = (color: number): string => colorChannels(color).join(",");
const flag = (enabled: boolean): string => (enabled ? "1" : "0");

/**
 * A skin.ini for a generated skin's config (what osu! would read from it).
 * A value the config leaves out is written as the default the skin chain
 * uses for it, so osu! shows the skin the way wosu! does.
 */
export function skinIniText(config: SkinConfig): string {
    const resolved = { ...SKIN_DEFAULTS, ...config };
    const lines = [
        "[General]",
        `Name: ${resolved.name}`,
        `Author: ${resolved.author}`,
        `Version: ${resolved.version}`,
        `AnimationFramerate: ${resolved.animationFramerate}`,
        `AllowSliderBallTint: ${flag(resolved.allowSliderBallTint)}`,
        `SliderBallFlip: ${flag(resolved.sliderBallFlip)}`,
        `CursorRotate: ${flag(resolved.cursorRotate)}`,
        `CursorExpand: ${flag(resolved.cursorExpand)}`,
        `CursorCentre: ${flag(resolved.cursorCentre)}`,
        `HitCircleOverlayAboveNumber: ${flag(resolved.hitCircleOverlayAboveNumber)}`,
        "",
        "[Colours]",
        ...resolved.comboColours.map((colour, index) => `Combo${index + 1}: ${skinIniRgb(colour)}`),
        ...(resolved.sliderBorder !== undefined ? [`SliderBorder: ${skinIniRgb(resolved.sliderBorder)}`] : []),
        ...(resolved.sliderTrackOverride !== undefined
            ? [`SliderTrackOverride: ${skinIniRgb(resolved.sliderTrackOverride)}`]
            : []),
        "",
        "[Fonts]",
        `HitCirclePrefix: ${resolved.hitCirclePrefix}`,
        `HitCircleOverlap: ${resolved.hitCircleOverlap}`,
        `ScorePrefix: ${resolved.scorePrefix}`,
        `ScoreOverlap: ${resolved.scoreOverlap}`,
        `ComboPrefix: ${resolved.comboPrefix}`,
        `ComboOverlap: ${resolved.comboOverlap}`,
        "",
    ];
    return lines.join("\n");
}

/**
 * The generated skin as osu!-format files (name → bytes): every image as
 * a PNG (@2x, or normal resolution for the big soft spinner layers) plus
 * skin.ini. Hitsounds aren't included (they're files in
 * public/assets/skins/default).
 */
export function wosuSkinFiles(o: WosuSkinOptions): Record<string, Uint8Array> {
    const skin = generateWosuSkin(o);
    const out: Record<string, Uint8Array> = {};
    for (const [name, r] of skin.images) {
        out[r.scale === HIGH_RES_SCALE ? `${name}@2x.png` : `${name}.png`] = encodePng(r);
    }
    out["skin.ini"] = new TextEncoder().encode(skinIniText(skin.config));
    return out;
}
