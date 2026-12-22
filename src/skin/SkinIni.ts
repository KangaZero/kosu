import { parseRgbTriplet } from "@/core/color";

/** skin.ini holds at most this many combo colours (Combo1–Combo8). */
export const MAX_COMBO_COLOURS = 8;
/** osu!'s default skin combo colours, in order. */
const DEFAULT_COMBO_AMBER = 0xffc000;
const DEFAULT_COMBO_GREEN = 0x00ca00;
const DEFAULT_COMBO_BLUE = 0x127cff;
const DEFAULT_COMBO_RED = 0xf21839;
/**
 * osu!'s skin.ini (the osu!standard parts lazer's LegacySkinDecoder reads):
 * [General], [Colours] and [Fonts]. Values a skin leaves out stay
 * undefined so a skin chain can fall through to the next layer.
 */
/** What skin.ini's `Version: latest` means. */
export const LATEST_SKIN_VERSION = 2.7;

export interface SkinConfig {
    name?: string;
    author?: string;
    /** skin.ini Version ("latest" = LATEST_SKIN_VERSION); below 2.0 means old-style spinners and health bar. */
    version?: number;
    /** Combo1..Combo8, in order. */
    comboColours?: number[];
    sliderTrackOverride?: number | undefined;
    sliderBorder?: number | undefined;
    /** Slider ball tint (only used when allowSliderBallTint is false). */
    sliderBall?: number;
    spinnerBackground?: number;
    /** Key overlay counter text ([Colours] InputOverlayText; osu!'s default is black). */
    inputOverlayText?: number;
    /** Tint of the star2 cursor particles during breaks ([Colours] StarBreakAdditive). */
    starBreakAdditive?: number;
    /** Main menu glow ([Colours] MenuGlow): lazer's logo visualiser and menu side flashes. */
    menuGlow?: number;
    /** Combo number font prefix ("default" → default-0.png). */
    hitCirclePrefix?: string;
    hitCircleOverlap?: number;
    scorePrefix?: string;
    scoreOverlap?: number;
    comboPrefix?: string;
    comboOverlap?: number;
    /** Frames per second for animations; -1 = the whole animation plays over a second. */
    animationFramerate?: number;
    allowSliderBallTint?: boolean;
    sliderBallFlip?: boolean;
    cursorRotate?: boolean;
    cursorExpand?: boolean;
    cursorCentre?: boolean;
    cursorTrailRotate?: boolean;
    hitCircleOverlayAboveNumber?: boolean;
    layeredHitSounds?: boolean;
    spinnerFadePlayfield?: boolean;
    spinnerNoBlink?: boolean;
    /** The spinner spin sound rises in pitch with spin progress (stable's default). */
    spinnerFrequencyModulate?: boolean;
    /** Combo burst images in a random order instead of in turn. */
    comboBurstRandom?: boolean;
    /** Combos at which the comboburst sounds play instead of at the burst milestones. */
    customComboBurstSounds?: number[];
}

/** What a skin chain falls back to when no layer sets a value (osu!'s defaults). */
type OptionalKeys = "sliderTrackOverride" | "sliderBorder" | "sliderBall" | "spinnerBackground" | "menuGlow";
export const SKIN_DEFAULTS: Required<Omit<SkinConfig, OptionalKeys>> & Pick<SkinConfig, OptionalKeys> = {
    name: "Unnamed",
    author: "",
    version: 1,
    comboColours: [DEFAULT_COMBO_AMBER, DEFAULT_COMBO_GREEN, DEFAULT_COMBO_BLUE, DEFAULT_COMBO_RED],
    sliderBorder: 0xffffff,
    inputOverlayText: 0x000000,
    starBreakAdditive: 0xffb6c1,
    hitCirclePrefix: "default",
    hitCircleOverlap: -2,
    scorePrefix: "score",
    scoreOverlap: 0,
    comboPrefix: "score",
    comboOverlap: 0,
    animationFramerate: -1,
    allowSliderBallTint: false,
    sliderBallFlip: true,
    cursorRotate: true,
    cursorExpand: true,
    cursorCentre: true,
    cursorTrailRotate: true,
    hitCircleOverlayAboveNumber: true,
    layeredHitSounds: true,
    spinnerFadePlayfield: false,
    spinnerNoBlink: false,
    spinnerFrequencyModulate: true,
    comboBurstRandom: false,
    customComboBurstSounds: [],
};

/**
 * The Version a skin.ini without a Version line means (lazer's
 * LegacySkinDecoder.CreateTemplateObject). A skin with no skin.ini at all
 * is the latest version instead (see layerVersion).
 */
export const SKIN_INI_DEFAULT_VERSION = 1;

/**
 * Like lazer's LegacySkinDecoder, every key outside [Colours] lands in one
 * dictionary whatever its section, so a [Fonts] key written under
 * [General] still counts. Name, Author and Version are read from [General]
 * only, and [CatchTheBeat] holds colours, not settings.
 */
export function parseSkinIni(text: string): SkinConfig {
    const config: SkinConfig = { version: SKIN_INI_DEFAULT_VERSION };
    const combos: [number, number][] = [];
    let section = "";
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/\/\/.*$/, "").trim();
        if (!line) continue;
        if (line.startsWith("[") && line.endsWith("]")) {
            section = line.slice(1, -1).trim().toLowerCase();
            continue;
        }
        const colon = line.indexOf(":");
        if (colon < 0) continue;
        const key = line.slice(0, colon).trim().toLowerCase();
        const value = line.slice(colon + 1).trim();
        if (section === "colours") {
            const colour = parseRgbTriplet(value);
            if (colour === null) continue;
            const combo = /^combo(\d+)$/.exec(key);
            if (combo) combos.push([Number(combo[1]), colour]);
            else applyColour(config, key, colour);
        } else if (section !== "catchthebeat" && !(section === "general" && applyMetadata(config, key, value))) {
            applySetting(config, key, value);
        }
    }
    if (combos.length)
        config.comboColours = combos
            .sort((first, second) => first[0] - second[0])
            .slice(0, MAX_COMBO_COLOURS)
            .map(([, colour]) => colour);
    return config;
}

/** [General] Name, Author and Version; false when `key` is none of them. */
function applyMetadata(config: SkinConfig, key: string, value: string): boolean {
    switch (key) {
        case "name":
            config.name = value;
            return true;
        case "author":
            config.author = value;
            return true;
        case "version": {
            const version = value.toLowerCase() === "latest" ? LATEST_SKIN_VERSION : Number(value);
            if (Number.isFinite(version)) config.version = version;
            return true;
        }
        default:
            return false;
    }
}

/** A [Colours] key other than Combo1–Combo8. */
function applyColour(config: SkinConfig, key: string, colour: number): void {
    switch (key) {
        case "slidertrackoverride":
            config.sliderTrackOverride = colour;
            break;
        case "sliderborder":
            config.sliderBorder = colour;
            break;
        case "sliderball":
            config.sliderBall = colour;
            break;
        case "spinnerbackground":
            config.spinnerBackground = colour;
            break;
        case "inputoverlaytext":
            config.inputOverlayText = colour;
            break;
        case "starbreakadditive":
            config.starBreakAdditive = colour;
            break;
        case "menuglow":
            config.menuGlow = colour;
            break;
    }
}

/** skin.ini's boolean keys, by their lower-case name. */
const BOOLEAN_SETTINGS = {
    allowsliderballtint: "allowSliderBallTint",
    sliderballflip: "sliderBallFlip",
    cursorrotate: "cursorRotate",
    cursorexpand: "cursorExpand",
    cursorcentre: "cursorCentre",
    cursortrailrotate: "cursorTrailRotate",
    hitcircleoverlayabovenumber: "hitCircleOverlayAboveNumber",
    // A typo osu! also accepts.
    hitcircleoverlayabovenumer: "hitCircleOverlayAboveNumber",
    layeredhitsounds: "layeredHitSounds",
    spinnerfadeplayfield: "spinnerFadePlayfield",
    spinnernoblink: "spinnerNoBlink",
    spinnerfrequencymodulate: "spinnerFrequencyModulate",
    comboburstrandom: "comboBurstRandom",
} as const satisfies Record<string, keyof SkinConfig>;

/** skin.ini's numeric keys, by their lower-case name. */
const NUMBER_SETTINGS = {
    animationframerate: "animationFramerate",
    hitcircleoverlap: "hitCircleOverlap",
    scoreoverlap: "scoreOverlap",
    combooverlap: "comboOverlap",
} as const satisfies Record<string, keyof SkinConfig>;

/** skin.ini's font prefix keys, by their lower-case name. */
const PREFIX_SETTINGS = {
    hitcircleprefix: "hitCirclePrefix",
    scoreprefix: "scorePrefix",
    comboprefix: "comboPrefix",
} as const satisfies Record<string, keyof SkinConfig>;

const isKeyOf = <Table extends Record<string, string>>(
    table: Table,
    key: string
): key is Extract<keyof Table, string> => Object.hasOwn(table, key);

/** A setting from any section but [Colours] (lazer's ConfigDictionary). */
function applySetting(config: SkinConfig, key: string, value: string): void {
    if (isKeyOf(BOOLEAN_SETTINGS, key)) {
        const flag = parseBoolean(value);
        if (flag !== undefined) config[BOOLEAN_SETTINGS[key]] = flag;
    } else if (isKeyOf(NUMBER_SETTINGS, key)) {
        const number = Number(value);
        if (value !== "" && Number.isFinite(number)) config[NUMBER_SETTINGS[key]] = number;
    } else if (isKeyOf(PREFIX_SETTINGS, key)) {
        config[PREFIX_SETTINGS[key]] = prefixPath(value);
    } else if (key === "customcomboburstsounds") {
        const combos = value
            .split(",")
            .map((entry) => Number(entry.trim()))
            .filter((combo) => Number.isInteger(combo) && combo > 0);
        if (combos.length) config.customComboBurstSounds = combos;
    }
}

/**
 * lazer's LegacySkin boolean lookup: "true"/"false" in any case, else an
 * integer where anything but 0 is true ("2" turns a setting on).
 * Anything else leaves the setting unset.
 */
export function parseBoolean(value: string): boolean | undefined {
    const lower = value.toLowerCase();
    if (lower === "true") return true;
    if (lower === "false") return false;
    const number = Number(value);
    return value !== "" && Number.isInteger(number) ? number !== 0 : undefined;
}

/** Font prefixes are paths inside the skin ("fonts\\score" → "fonts/score"). */
function prefixPath(value: string): string {
    return value.replace(/\\/g, "/").replace(/^\/+/, "");
}
