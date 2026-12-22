import { parseRgbTriplet } from "@/core/color";
import { parseBooleanWord, parseDecimalPoint, parseFloat32, parseInt32 } from "@/core/csharpParse";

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
 * lazer's LegacyDecoder.Section, in declaration order: a section header is
 * read with Enum.TryParse, so these names (case-sensitive) or their index.
 */
const SECTIONS = [
    "General",
    "Editor",
    "Metadata",
    "Difficulty",
    "Events",
    "TimingPoints",
    "Colours",
    "HitObjects",
    "Variables",
    "Fonts",
    "CatchTheBeat",
    "Mania",
] as const;
type Section = (typeof SECTIONS)[number];
/** The section a file starts in, and what an unknown header means (Enum.TryParse leaves its default). */
const DEFAULT_SECTION: Section = "General";
/** A section index Enum.TryParse accepts but SECTIONS doesn't name: not General, Colours or CatchTheBeat. */
const UNNAMED_SECTION = "unnamed";

const COMMENT = "//";
/** A colour key is "Combo" + 1–8 (lazer's MAX_COMBO_COLOUR_COUNT). */
const COMBO_KEY_PREFIX = "Combo";
const FIRST_COMBO_INDEX = 1;
/** What skin.ini's Version says for the latest version (case-sensitive in lazer). */
const LATEST_VERSION_WORD = "latest";

/** Something in a skin.ini that lazer would also skip or misread, with its 1-based line. */
export interface SkinIniWarning {
    line: number;
    message: string;
}

export interface SkinIniReading {
    config: SkinConfig;
    /** What was skipped and why, like lazer's "Failed to process line" logs (plus near-miss key names). */
    warnings: SkinIniWarning[];
}

/**
 * Reads skin.ini as lazer does (LegacyDecoder.ParseStreamInto and
 * LegacySkinDecoder.ParseLine), down to its edge cases:
 *
 * - The file starts in [General]. An unknown or miscased header ("[colours]")
 *   counts as [General], because Enum.TryParse leaves its default.
 * - Blank lines and lines starting with // are skipped; otherwise a comment
 *   starts at the first //. A header must start the line ("[" then "]" at
 *   the end, after trailing whitespace is cut).
 * - Keys and words are case-sensitive, as lazer's dictionaries are.
 * - Every key outside [Colours] and [CatchTheBeat] lands in one dictionary
 *   whatever its section, so a [Fonts] key written under [General] still
 *   counts. Name, Author and Version count in [General] only. A later line
 *   replaces an earlier one, even with a value that doesn't parse: then the
 *   setting is unset, as lazer's lookup fails and falls back to the default.
 * - Combo1–Combo8 are kept in the order they appear, not by number.
 *
 * Nothing here throws: what lazer would skip is skipped, and reported in
 * `warnings`. Callers decode with TextDecoder, which drops a UTF-8 BOM as
 * .NET's StreamReader does.
 */
export function readSkinIni(text: string): SkinIniReading {
    const config: SkinConfig = { version: SKIN_INI_DEFAULT_VERSION };
    const warnings: SkinIniWarning[] = [];
    const settings = new Map<string, { value: string; line: number }>();
    const comboColours: number[] = [];
    let section: Section | typeof UNNAMED_SECTION = DEFAULT_SECTION;
    // LineBufferedReader.ReadLine ends a line at \r\n, \n or a lone \r.
    for (const [index, raw] of text.split(/\r\n|\r|\n/).entries()) {
        const line = index + 1;
        const warn = (message: string) => warnings.push({ line, message });
        if (raw.trim() === "" || raw.trimStart().startsWith(COMMENT)) continue;
        const content = stripComment(raw).trimEnd();
        if (content.startsWith("[") && content.endsWith("]")) {
            const header = content.slice(1, -1).trim();
            section = sectionNamed(header);
            if (section === DEFAULT_SECTION && header !== DEFAULT_SECTION && parseInt32(header) === null)
                warn(`Unknown section [${header}], read as [General]${didYouMean(header, SECTIONS, "[", "]")}`);
            continue;
        }
        const [key, value] = splitKeyValue(content);
        if (section === "Colours") {
            const colour = parseRgbTriplet(value);
            if (colour === null) warn(`${key}: "${value}" isn't a colour (R,G,B with each part 0–255)`);
            else if (isComboKey(key)) comboColours.push(colour);
            else if (isKeyOf(COLOUR_SETTINGS, key)) config[COLOUR_SETTINGS[key]] = colour;
            else {
                const suggestion = didYouMean(key, [...COLOUR_KEYS, comboSpelling(key)]);
                if (suggestion) warn(`Unknown colour ${key}${suggestion}`);
            }
        } else if (section === "General" && isMetadataKey(key)) {
            if (!applyMetadata(config, key, value)) warn(`${key}: "${value}" isn't a version (a number or "latest")`);
        } else if (section !== "CatchTheBeat") {
            settings.set(key, { value, line });
        }
    }
    for (const [key, { value, line }] of settings) {
        const outcome = applySetting(config, key, value);
        if (outcome === "invalid")
            warnings.push({ line, message: `${key}: "${value}" can't be read, so the default applies` });
        if (outcome === "unknown") {
            const suggestion = didYouMean(key, SETTING_KEYS);
            if (suggestion) warnings.push({ line, message: `Unknown setting ${key}${suggestion}` });
        }
    }
    if (comboColours.length) config.comboColours = comboColours;
    return { config, warnings };
}

/** readSkinIni's config alone, for callers that don't report warnings. */
export const parseSkinIni = (text: string): SkinConfig => readSkinIni(text).config;

/**
 * A " (did you mean X?)" hint when `name` matches a known name in all but
 * case: lazer's keys are case-sensitive, so "cursorrotate" is ignored.
 * Empty when nothing matches.
 */
function didYouMean(name: string, known: readonly string[], before = "", after = ""): string {
    const lower = name.toLowerCase();
    const match = known.find((candidate) => candidate !== name && candidate.toLowerCase() === lower);
    return match ? ` (did you mean ${before}${match}${after}?)` : "";
}

/** LegacyDecoder.StripComments: everything from the first // on (a line starting with one is already skipped). */
function stripComment(line: string): string {
    const index = line.indexOf(COMMENT);
    return index > 0 ? line.slice(0, index) : line;
}

/** Enum.TryParse<Section>: a name (case-sensitive) or an index, surrounding whitespace allowed; else the default. */
function sectionNamed(header: string): Section | typeof UNNAMED_SECTION {
    const named = SECTIONS.find((section) => section === header);
    if (named) return named;
    const index = parseInt32(header);
    if (index === null) return DEFAULT_SECTION;
    return SECTIONS[index] ?? UNNAMED_SECTION;
}

/** LegacyDecoder.SplitKeyVal: split at the first colon, both sides trimmed; no colon means an empty value. */
function splitKeyValue(line: string): [key: string, value: string] {
    const colon = line.indexOf(":");
    return colon < 0 ? [line.trim(), ""] : [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
}

/** "Combo" + an int.TryParse of the rest within 1–8 (so "Combo 1" counts and "Combo9" is a custom colour). */
function isComboKey(key: string): boolean {
    if (!key.startsWith(COMBO_KEY_PREFIX)) return false;
    const index = parseInt32(key.slice(COMBO_KEY_PREFIX.length));
    return index !== null && index >= FIRST_COMBO_INDEX && index <= MAX_COMBO_COLOURS;
}

/** `key` with lazer's "Combo" spelling, when that would make it a combo key ("combo1" → "Combo1"). */
function comboSpelling(key: string): string {
    const spelled = COMBO_KEY_PREFIX + key.slice(COMBO_KEY_PREFIX.length);
    return isComboKey(spelled) ? spelled : "";
}

/** The keys LegacySkinDecoder reads from [General] itself rather than its dictionary. */
const METADATA_KEYS = ["Name", "Author", "Version"] as const;
type MetadataKey = (typeof METADATA_KEYS)[number];
const isMetadataKey = (key: string): key is MetadataKey => METADATA_KEYS.some((metadata) => metadata === key);

/** [General] Name, Author or Version; false when a Version doesn't parse (the previous one stays). */
function applyMetadata(config: SkinConfig, key: MetadataKey, value: string): boolean {
    switch (key) {
        case "Name":
            config.name = value;
            return true;
        case "Author":
            config.author = value;
            return true;
        case "Version": {
            const version = value === LATEST_VERSION_WORD ? LATEST_SKIN_VERSION : parseDecimalPoint(value);
            if (version === null) return false;
            config.version = version;
            return true;
        }
    }
}

/** The [Colours] keys kosu draws with, besides Combo1–Combo8 (lazer's CustomColours, by exact name). */
const COLOUR_SETTINGS = {
    SliderTrackOverride: "sliderTrackOverride",
    SliderBorder: "sliderBorder",
    SliderBall: "sliderBall",
    SpinnerBackground: "spinnerBackground",
    InputOverlayText: "inputOverlayText",
    StarBreakAdditive: "starBreakAdditive",
    MenuGlow: "menuGlow",
} as const satisfies Record<string, keyof SkinConfig>;

/** skin.ini's boolean keys (lazer reads them as bool). */
const BOOLEAN_SETTINGS = {
    AllowSliderBallTint: "allowSliderBallTint",
    SliderBallFlip: "sliderBallFlip",
    CursorRotate: "cursorRotate",
    CursorExpand: "cursorExpand",
    CursorCentre: "cursorCentre",
    CursorTrailRotate: "cursorTrailRotate",
    HitCircleOverlayAboveNumber: "hitCircleOverlayAboveNumber",
    // A typo lazer also accepts (OsuLegacySkinTransformer).
    HitCircleOverlayAboveNumer: "hitCircleOverlayAboveNumber",
    LayeredHitSounds: "layeredHitSounds",
    SpinnerFadePlayfield: "spinnerFadePlayfield",
    SpinnerNoBlink: "spinnerNoBlink",
    SpinnerFrequencyModulate: "spinnerFrequencyModulate",
    ComboBurstRandom: "comboBurstRandom",
} as const satisfies Record<string, keyof SkinConfig>;

/** skin.ini's float keys (lazer reads the overlaps as float). */
const FLOAT_SETTINGS = {
    HitCircleOverlap: "hitCircleOverlap",
    ScoreOverlap: "scoreOverlap",
    ComboOverlap: "comboOverlap",
} as const satisfies Record<string, keyof SkinConfig>;

/** skin.ini's font prefix keys (strings). */
const PREFIX_SETTINGS = {
    HitCirclePrefix: "hitCirclePrefix",
    ScorePrefix: "scorePrefix",
    ComboPrefix: "comboPrefix",
} as const satisfies Record<string, keyof SkinConfig>;

const ANIMATION_FRAMERATE_KEY = "AnimationFramerate";
const CUSTOM_COMBO_BURST_SOUNDS_KEY = "CustomComboBurstSounds";

/** Every key name kosu reads, for the case-only near-miss hint. */
const COLOUR_KEYS: readonly string[] = Object.keys(COLOUR_SETTINGS);
const SETTING_KEYS: readonly string[] = [
    ...METADATA_KEYS,
    ...Object.keys(BOOLEAN_SETTINGS),
    ...Object.keys(FLOAT_SETTINGS),
    ...Object.keys(PREFIX_SETTINGS),
    ANIMATION_FRAMERATE_KEY,
    CUSTOM_COMBO_BURST_SOUNDS_KEY,
];

function isKeyOf<Table extends Record<string, string>>(table: Table, key: string): key is Extract<keyof Table, string> {
    return Object.hasOwn(table, key);
}

/**
 * One dictionary entry, converted as lazer's genericLookup converts it for
 * its type: "invalid" when lazer's lookup would fail (the default then
 * applies), "unknown" for a key kosu doesn't read.
 */
function applySetting(config: SkinConfig, key: string, value: string): "applied" | "invalid" | "unknown" {
    if (isKeyOf(BOOLEAN_SETTINGS, key)) {
        const flag = parseBoolean(value);
        if (flag === undefined) return "invalid";
        config[BOOLEAN_SETTINGS[key]] = flag;
    } else if (isKeyOf(FLOAT_SETTINGS, key)) {
        const number = parseFloat32(value);
        if (number === null) return "invalid";
        config[FLOAT_SETTINGS[key]] = number;
    } else if (isKeyOf(PREFIX_SETTINGS, key)) {
        config[PREFIX_SETTINGS[key]] = prefixPath(value);
    } else if (key === ANIMATION_FRAMERATE_KEY) {
        // lazer reads it as int: "24.5" fails and the default applies.
        const framerate = parseInt32(value);
        if (framerate === null) return "invalid";
        config.animationFramerate = framerate;
    } else if (key === CUSTOM_COMBO_BURST_SOUNDS_KEY) {
        const combos = value
            .split(",")
            .map((entry) => parseInt32(entry))
            .filter((combo): combo is number => combo !== null && combo > 0);
        if (combos.length) config.customComboBurstSounds = combos;
    } else {
        return "unknown";
    }
    return "applied";
}

/**
 * lazer's genericLookup for a bool: bool.TryParse ("true"/"false" in any
 * case), else Convert.ToInt32 where anything but 0 is true ("2" turns a
 * setting on, osu!#18579). Anything else fails, leaving the setting unset.
 */
export function parseBoolean(value: string): boolean | undefined {
    const word = parseBooleanWord(value);
    if (word !== null) return word;
    const number = parseInt32(value);
    return number === null ? undefined : number !== 0;
}

/** Font prefixes are paths inside the skin ("fonts\\score" → "fonts/score"). */
function prefixPath(value: string): string {
    return value.replace(/\\/g, "/").replace(/^\/+/, "");
}
