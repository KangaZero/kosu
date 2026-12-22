/**
 * 0xRRGGBB colours: reading their channels, building them, parsing and blending.
 * Every channel split in the game goes through here (except the skin
 * rasterizer's per-pixel helpers in skin/kosu/raster.ts).
 */
import { parseByte } from "@/core/csharpParse";
import { clamp } from "@/core/math";

/** The largest value of one 8-bit colour channel. */
export const CHANNEL_MAX = 255;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;

/** A colour's channels, 0–255 each. */
export function colorChannels(color: number): [red: number, green: number, blue: number] {
    return [(color >> RED_SHIFT) & CHANNEL_MAX, (color >> GREEN_SHIFT) & CHANNEL_MAX, color & CHANNEL_MAX];
}

/** A colour's channels as 0–1 fractions (what shaders and luma formulas take). */
export function normalizedChannels(color: number): [red: number, green: number, blue: number] {
    const [red, green, blue] = colorChannels(color);
    return [red / CHANNEL_MAX, green / CHANNEL_MAX, blue / CHANNEL_MAX];
}

const toChannel = (value: number): number => clamp(Math.round(value), 0, CHANNEL_MAX);

/** A colour from three 0–255 channels, each rounded and clamped (NaN → 0). */
export function packColor(red: number, green: number, blue: number): number {
    return (toChannel(red) << RED_SHIFT) | (toChannel(green) << GREEN_SHIFT) | toChannel(blue);
}

/** The red, green and blue bits of a packed colour (drops anything above them, such as an alpha byte). */
const RGB_BITS = 0xffffff;

/** `color` with only its 24 RGB bits kept: a Pixi tint read back as a number can carry more. */
export function rgbOf(color: number): number {
    return color & RGB_BITS;
}

/** CSS `rgba()` text for a colour at opacity `alpha` (0–1). */
export function cssRgba(color: number, alpha: number): string {
    const [red, green, blue] = colorChannels(color);
    return `rgba(${red},${green},${blue},${alpha})`;
}

/** Hexadecimal, and the six digits of an RGB colour written in it. */
const HEX_RADIX = 16;
const RGB_HEX_DIGITS = 6;

/** CSS `#rrggbb` text for a colour (markup outside Pixi, such as the SVG tab icon). */
export function cssHex(color: number): string {
    return `#${rgbOf(color).toString(HEX_RADIX).padStart(RGB_HEX_DIGITS, "0")}`;
}

/** The colour `progress` of the way from `start` to `end`, channel by channel (0 → start, 1 → end). */
export function lerpColor(start: number, end: number, progress: number): number {
    const [startRed, startGreen, startBlue] = colorChannels(start);
    const [endRed, endGreen, endBlue] = colorChannels(end);
    return packColor(
        startRed + (endRed - startRed) * progress,
        startGreen + (endGreen - startGreen) * progress,
        startBlue + (endBlue - startBlue) * progress
    );
}

/** Every channel multiplied by `factor` (0.5 darkens to half), rounded and clamped. */
export function scaleColor(color: number, factor: number): number {
    const [red, green, blue] = colorChannels(color);
    return packColor(red * factor, green * factor, blue * factor);
}

/** A colour line holds R,G,B or R,G,B,A. */
const RGB_PARTS = 3;
const RGBA_PARTS = 4;

/**
 * "r,g,b" text, as .osu and skin.ini files write colours, to a colour, as
 * lazer's LegacyDecoder.convertSettingStringToColor4 reads it (alpha not
 * allowed): three or four parts, the first three each a byte (0–255,
 * byte.Parse); the fourth is never read. null where lazer rejects the line.
 */
export function parseRgbTriplet(text: string): number | null {
    const parts = text.split(",");
    if (parts.length !== RGB_PARTS && parts.length !== RGBA_PARTS) return null;
    const [red, green, blue] = parts.map(parseByte);
    if (red == null || green == null || blue == null) return null;
    return packColor(red, green, blue);
}
