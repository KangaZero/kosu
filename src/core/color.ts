/**
 * 0xRRGGBB colours: reading their channels, building them, parsing and blending.
 * Every channel split in the game goes through here (except the skin
 * rasterizer's per-pixel helpers in skin/kosu/raster.ts).
 */
import { clamp } from "@/core/math";

/** The largest value of one 8-bit colour channel. */
export const CHANNEL_MAX = 255;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const DEGREES_PER_TURN = 360;
/** HSL → RGB: the red and blue channels read the hue ramp a third of a turn either side of green. */
const THIRDS_PER_TURN = 3;
const RED_HUE_OFFSET = 1 / THIRDS_PER_TURN;
const BLUE_HUE_OFFSET = -1 / THIRDS_PER_TURN;
/** HSL → RGB hue ramp, in turns: rises over the first sixth, holds until half, falls until two thirds. */
const SIXTHS_PER_TURN = 6;
const RAMP_UP_END = 1 / SIXTHS_PER_TURN;
const PLATEAU_END = 1 / 2;
const RAMP_DOWN_END = 2 / THIRDS_PER_TURN;
const HALF_LIGHTNESS = 0.5;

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

/** HSL (hue in degrees, saturation and lightness 0–1) to a colour. */
export function hslColor(hueDegrees: number, saturation: number, lightness: number): number {
    const hueTurns = (((hueDegrees % DEGREES_PER_TURN) + DEGREES_PER_TURN) % DEGREES_PER_TURN) / DEGREES_PER_TURN;
    const upper =
        lightness < HALF_LIGHTNESS ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation;
    const lower = 2 * lightness - upper;
    const channelAt = (rawTurns: number): number => {
        const turns = rawTurns < 0 ? rawTurns + 1 : rawTurns > 1 ? rawTurns - 1 : rawTurns;
        if (turns < RAMP_UP_END) return lower + (upper - lower) * SIXTHS_PER_TURN * turns;
        if (turns < PLATEAU_END) return upper;
        if (turns < RAMP_DOWN_END) return lower + (upper - lower) * (RAMP_DOWN_END - turns) * SIXTHS_PER_TURN;
        return lower;
    };
    return packColor(
        channelAt(hueTurns + RED_HUE_OFFSET) * CHANNEL_MAX,
        channelAt(hueTurns) * CHANNEL_MAX,
        channelAt(hueTurns + BLUE_HUE_OFFSET) * CHANNEL_MAX
    );
}

/**
 * "r,g,b" text, as .osu and skin.ini files write colours (a fourth alpha
 * value is ignored), to a colour; null when a channel is missing or not a number.
 */
export function parseRgbTriplet(text: string): number | null {
    const [red, green, blue] = text.split(",").map((part) => Number(part.trim()));
    if (red === undefined || green === undefined || blue === undefined) return null;
    if (![red, green, blue].every(Number.isFinite)) return null;
    return packColor(red, green, blue);
}
