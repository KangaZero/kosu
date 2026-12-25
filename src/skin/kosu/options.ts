/**
 * kosu's default skin is generated from these options (Settings → Skin →
 * kosu skin), so it can look like what players pick skins for: flat
 * readable circles, a thin approach circle, small numbers, a dot cursor,
 * no 300s… or a classic osu! look. Presets set them all at once.
 */

import { isRecord, type LiteralKeys, typedKeys } from "@/core/typeHelpers";
import { MAX_COMBO_COLOURS } from "@/skin/SkinIni";

export const CIRCLE_STYLES = ["flat", "ring", "outline", "glossy", "neon"] as const;
export type CircleStyle = (typeof CIRCLE_STYLES)[number];
export const PALETTE_IDS = ["kosu", "classic", "pastel", "neon", "mono", "custom"] as const;
export type PaletteId = (typeof PALETTE_IDS)[number];
/** Slider body: combo colour, near-black, osu!'s gradient, or nearly see-through. */
export const SLIDER_BODY_STYLES = ["combo", "dark", "gradient", "hollow"] as const;
export type SliderBodyStyle = (typeof SLIDER_BODY_STYLES)[number];
export const SLIDER_BORDER_COLOURS = ["white", "combo", "accent"] as const;
export type SliderBorderColour = (typeof SLIDER_BORDER_COLOURS)[number];
export const FOLLOW_POINT_STYLES = ["dots", "arrows", "off"] as const;
export type FollowPointStyle = (typeof FOLLOW_POINT_STYLES)[number];
export const CURSOR_STYLES = ["dot", "ring", "classic"] as const;
export type CursorStyle = (typeof CURSOR_STYLES)[number];
export const TRAIL_LENGTHS = ["short", "long", "off"] as const;
export type TrailLength = (typeof TRAIL_LENGTHS)[number];
/** Judgements: 100 / 50 / ✕, lazer's words (GREAT, OK, MEH, MISS), or small marks and only the miss spelled out. */
export const JUDGEMENT_STYLES = ["numbers", "words", "minimal"] as const;
export type JudgementStyle = (typeof JUDGEMENT_STYLES)[number];
export const PRESET_IDS = ["clean", "classic", "neon", "minimal"] as const;
export type PresetId = (typeof PRESET_IDS)[number];

export interface KosuSkinOptions {
    circleStyle: CircleStyle;
    palette: PaletteId;
    /** Hex colours for the custom palette ("#ff66aa, #66ccff, …"). */
    customColours: string;
    comboNumbers: boolean;
    /** Combo number size (1 = a third of the circle). */
    numberSize: number;
    /** Approach circle line width in osu! pixels at circle size 4-ish (a 128px circle). */
    approachWidth: number;
    sliderBody: SliderBodyStyle;
    sliderBorder: SliderBorderColour;
    /** Slider border width as a fraction of the slider's radius. */
    sliderBorderWidth: number;
    followPoints: FollowPointStyle;
    cursorStyle: CursorStyle;
    /** Cursor (and HUD accent) colour, 0xRRGGBB. */
    cursorColour: number;
    trail: TrailLength;
    show300: boolean;
    hitLighting: boolean;
    judgements: JudgementStyle;
}

// biome-ignore-start lint/style/noMagicNumbers: the presets' combo colour palettes, a data table.
export const PALETTES: Record<Exclude<PaletteId, "custom">, readonly number[]> = {
    kosu: [0xff66aa, 0x66ccff, 0xb388ff, 0xffcc22],
    classic: [0xffc000, 0x00ca00, 0x127cff, 0xf21839],
    pastel: [0xffaacc, 0xa8e0ff, 0xd2bfff, 0xbff0a8],
    neon: [0xff2e97, 0x00e5ff, 0xa64dff, 0xb6ff00],
    mono: [0xf0f0f0, 0xa8a8a8],
};
// biome-ignore-end lint/style/noMagicNumbers: end of the palette table.

/** The cursor colours, each named by an id the dictionary (`@/localisation`) words per language. */
export type CursorColourName = "pink" | "white" | "sky" | "yellow" | "lavender" | "lime" | "red";

export const CURSOR_COLOURS: readonly { value: number; name: CursorColourName }[] = [
    { value: 0xff66aa, name: "pink" },
    { value: 0xffffff, name: "white" },
    { value: 0x66ccff, name: "sky" },
    { value: 0xffcc22, name: "yellow" },
    { value: 0xb388ff, name: "lavender" },
    { value: 0x88ff66, name: "lime" },
    { value: 0xff4455, name: "red" },
];

export const PRESETS: Record<PresetId, KosuSkinOptions> = {
    // Readable and modern: flat circles with a white rim, thin approach circles,
    // no 300s or hit lighting, a dot cursor with a short trail.
    clean: {
        circleStyle: "flat",
        palette: "kosu",
        customColours: "",
        comboNumbers: true,
        numberSize: 0.85,
        approachWidth: 3,
        sliderBody: "combo",
        sliderBorder: "white",
        sliderBorderWidth: 0.14,
        followPoints: "dots",
        cursorStyle: "dot",
        cursorColour: 0xff66aa,
        trail: "short",
        show300: false,
        hitLighting: false,
        judgements: "numbers",
    },
    // osu!'s look: shaded circles, osu!'s combo colours, gradient sliders, arrows, everything shown.
    classic: {
        circleStyle: "glossy",
        palette: "classic",
        customColours: "",
        comboNumbers: true,
        numberSize: 1,
        approachWidth: 5,
        sliderBody: "gradient",
        sliderBorder: "white",
        sliderBorderWidth: 0.128,
        followPoints: "arrows",
        cursorStyle: "classic",
        cursorColour: 0xffcc22,
        trail: "long",
        show300: true,
        hitLighting: true,
        judgements: "words",
    },
    // Glowing combo-coloured rings on dark sliders.
    neon: {
        circleStyle: "neon",
        palette: "neon",
        customColours: "",
        comboNumbers: true,
        numberSize: 0.85,
        approachWidth: 3,
        sliderBody: "dark",
        sliderBorder: "combo",
        sliderBorderWidth: 0.16,
        followPoints: "dots",
        cursorStyle: "ring",
        cursorColour: 0x00e5ff,
        trail: "long",
        show300: false,
        hitLighting: true,
        judgements: "minimal",
    },
    // What many top players use: outlines, no numbers, near-black sliders, nothing extra on screen.
    minimal: {
        circleStyle: "outline",
        palette: "mono",
        customColours: "",
        comboNumbers: false,
        numberSize: 0.85,
        approachWidth: 2,
        sliderBody: "dark",
        sliderBorder: "white",
        sliderBorderWidth: 0.1,
        followPoints: "off",
        cursorStyle: "dot",
        cursorColour: 0xffffff,
        trail: "short",
        show300: false,
        hitLighting: false,
        judgements: "minimal",
    },
};

/** The preset a fresh install uses. */
export const DEFAULT_PRESET: PresetId = "clean";
export const DEFAULT_KOSU_SKIN: KosuSkinOptions = PRESETS[DEFAULT_PRESET];

/** Allowed values of every literal-union option: a new option without an entry fails the build. */
const ENUMS: { readonly [K in LiteralKeys<KosuSkinOptions>]: readonly KosuSkinOptions[K][] } = {
    circleStyle: CIRCLE_STYLES,
    palette: PALETTE_IDS,
    sliderBody: SLIDER_BODY_STYLES,
    sliderBorder: SLIDER_BORDER_COLOURS,
    followPoints: FOLLOW_POINT_STYLES,
    cursorStyle: CURSOR_STYLES,
    trail: TRAIL_LENGTHS,
    judgements: JUDGEMENT_STYLES,
};

/** Ranges of the numeric options. */
export const RANGES = {
    numberSize: { min: 0.6, max: 1.3, step: 0.05 },
    approachWidth: { min: 1, max: 8, step: 0.5 },
    sliderBorderWidth: { min: 0.04, max: 0.3, step: 0.01 },
} as const;

/** RANGES by option name, for keys read from storage (a plain object lookup would also find `toString`). */
const RANGE_BY_KEY: ReadonlyMap<string, { readonly min: number; readonly max: number }> = new Map(
    Object.entries(RANGES)
);

/** Options from stored settings: unknown keys dropped, bad values replaced by the default's. */
export function sanitizeKosuSkin(raw: unknown): KosuSkinOptions {
    const src: Record<string, unknown> = isRecord(raw) ? raw : {};
    const out = { ...DEFAULT_KOSU_SKIN } as Record<string, unknown>;
    for (const [key, def] of Object.entries(DEFAULT_KOSU_SKIN)) {
        const v = src[key];
        if (v === undefined || typeof v !== typeof def) continue;
        const allowed: readonly string[] | undefined = Object.hasOwn(ENUMS, key)
            ? ENUMS[key as LiteralKeys<KosuSkinOptions>]
            : undefined;
        if (allowed && (typeof v !== "string" || !allowed.includes(v))) continue;
        if (typeof v === "number") {
            if (!Number.isFinite(v)) continue;
            const range = RANGE_BY_KEY.get(key);
            out[key] = range ? Math.min(range.max, Math.max(range.min, v)) : key === "cursorColour" ? v & 0xffffff : v;
        } else {
            out[key] = v;
        }
    }
    return out as unknown as KosuSkinOptions;
}

/** The preset these options are (custom colours typed in but not used don't count), or null (customised). */
export function matchPreset(options: KosuSkinOptions): PresetId | null {
    const matches = (id: PresetId): boolean => {
        const preset = PRESETS[id];
        return typedKeys(preset).every((key) => key === "customColours" || preset[key] === options[key]);
    };
    return PRESET_IDS.find(matches) ?? null;
}

/** "#f6a, 66ccff, …" → colours (bad entries skipped, at most 8 like skin.ini's Combo1–8). */
export function parseColours(text: string): number[] {
    const out: number[] = [];
    for (const part of text.split(/[\s,;]+/)) {
        let hex = part.trim().replace(/^#/, "");
        if (/^[0-9a-f]{3}$/i.test(hex))
            hex = hex
                .split("")
                .map((c) => c + c)
                .join("");
        if (/^[0-9a-f]{6}$/i.test(hex)) out.push(parseInt(hex, 16));
        if (out.length === MAX_COMBO_COLOURS) break;
    }
    return out;
}

/** The combo colours the options give (a custom palette without valid colours uses kosu's). */
export function comboColours(o: KosuSkinOptions): number[] {
    if (o.palette === "custom") {
        const c = parseColours(o.customColours);
        return c.length ? c : [...PALETTES.kosu];
    }
    return [...PALETTES[o.palette]];
}

/** Cursor trail fade time (ms) for lazer's default trail. */
export const TRAIL_FADE: Record<TrailLength, number> = { off: 0, short: 180, long: 450 };
