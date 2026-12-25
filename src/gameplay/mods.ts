import type { MusicRate } from "@/audio/musicRate";
import { formatMultiplier } from "@/core/format";
import { elementAt, isOneOf } from "@/core/typeHelpers";
import { type Strings, strings } from "@/localisation";
/**
 * osu!standard mod catalogue, combination rules and per-mod settings.
 *
 * A selection is a ReadonlySet of acronyms that may also carry the
 * selected mods' customised settings (`ModSet.settings`, lazer's
 * [SettingSource] values). Every mutation goes through `toggleMod`,
 * `withModSetting` or `sanitizeMods`, which enforce the incompatibility
 * rules and keep only non-default settings of selected mods, so persisted
 * or UI state can never hold a nonsense combination (e.g. DT+HT, EZ+HR).
 * Like lazer, deselecting a mod resets its settings to their defaults.
 */
export type ModAcronym =
    "EZ" | "NF" | "HT" | "DC" | "HR" | "SD" | "PF" | "DT" | "NC" | "HD" | "FL" | "DA" | "RX" | "AP" | "SO" | "AT";

export type ModCategory = "reduction" | "increase" | "conversion" | "automation";

export interface ModInfo {
    acronym: ModAcronym;
    /** lazer's Mod.Name: kept in English in every language, as lazer does. */
    name: string;
    category: ModCategory;
    /** ScoreV1 multiplier at the mod's default configuration (see `scoreMultiplier`). */
    scoreMultiplier: number;
    incompatible: readonly ModAcronym[];
    /** Default playback rate for rate-changing mods (customisable: "Speed increase/decrease"). */
    rate?: number;
    /** Excluded from score submission-ish features (history ranking). */
    unranked?: boolean;
    /** lazer's RequiresConfiguration: selecting it opens its settings. */
    requiresConfiguration?: boolean;
}

/** The mods that change the song's rate (with or without pitch). */
export const RATE_MODS = ["HT", "DC", "DT", "NC"] as const;
type RateMod = (typeof RATE_MODS)[number];
/**
 * lazer's ModType.Automation mods kosu has (Relax, Autopilot, Autoplay; no Cinema): the game plays part or all
 * of the map, so they are left out of pp, maximum combo and grade counts.
 */
export const AUTOMATION_MODS = ["RX", "AP", "AT"] as const;

export const MODS: readonly ModInfo[] = [
    {
        acronym: "EZ",
        name: "Easy",
        category: "reduction",
        scoreMultiplier: 0.5,
        incompatible: ["HR", "DA"],
    },
    {
        acronym: "NF",
        name: "No Fail",
        category: "reduction",
        scoreMultiplier: 0.5,
        incompatible: ["SD", "PF", "RX", "AP", "AT"],
    },
    {
        acronym: "HT",
        name: "Half Time",
        category: "reduction",
        scoreMultiplier: 0.3,
        incompatible: ["DC", "DT", "NC"],
        rate: 0.75,
    },
    {
        acronym: "DC",
        name: "Daycore",
        category: "reduction",
        scoreMultiplier: 0.3,
        incompatible: ["HT", "DT", "NC"],
        rate: 0.75,
    },
    {
        acronym: "HR",
        name: "Hard Rock",
        category: "increase",
        scoreMultiplier: 1.06,
        incompatible: ["EZ", "DA"],
    },
    {
        acronym: "SD",
        name: "Sudden Death",
        category: "increase",
        scoreMultiplier: 1,
        incompatible: ["NF", "PF", "RX", "AP", "AT"],
    },
    {
        acronym: "PF",
        name: "Perfect",
        category: "increase",
        scoreMultiplier: 1,
        incompatible: ["NF", "SD", "RX", "AP", "AT"],
    },
    {
        acronym: "DT",
        name: "Double Time",
        category: "increase",
        scoreMultiplier: 1.1,
        incompatible: ["HT", "DC", "NC"],
        rate: 1.5,
    },
    {
        acronym: "NC",
        name: "Nightcore",
        category: "increase",
        scoreMultiplier: 1.1,
        incompatible: ["HT", "DC", "DT"],
        rate: 1.5,
    },
    {
        acronym: "HD",
        name: "Hidden",
        category: "increase",
        scoreMultiplier: 1.06,
        incompatible: [],
    },
    {
        acronym: "FL",
        name: "Flashlight",
        category: "increase",
        scoreMultiplier: 1.12,
        incompatible: [],
    },
    {
        acronym: "DA",
        name: "Difficulty Adjust",
        category: "conversion",
        scoreMultiplier: 0.5,
        incompatible: ["EZ", "HR"],
        unranked: true,
        requiresConfiguration: true,
    },
    {
        acronym: "RX",
        name: "Relax",
        category: "automation",
        scoreMultiplier: 0.1,
        incompatible: ["NF", "SD", "PF", "AP", "AT"],
        unranked: true,
    },
    {
        acronym: "AP",
        name: "Autopilot",
        category: "automation",
        scoreMultiplier: 0.1,
        incompatible: ["NF", "SD", "PF", "RX", "AT", "SO"],
        unranked: true,
    },
    {
        acronym: "SO",
        name: "Spun Out",
        category: "automation",
        scoreMultiplier: 0.9,
        incompatible: ["AP", "AT"],
    },
    {
        acronym: "AT",
        name: "Autoplay",
        category: "automation",
        scoreMultiplier: 1,
        incompatible: ["NF", "SD", "PF", "RX", "AP", "SO"],
        unranked: true,
    },
];

const BY_ACRONYM = new Map<ModAcronym, ModInfo>(MODS.map((m) => [m.acronym, m]));

export function modInfo(acronym: ModAcronym): ModInfo {
    const m = BY_ACRONYM.get(acronym);
    if (!m) throw new Error(`unknown mod ${acronym}`);
    return m;
}

/** lazer's Mod.Description, in the active language. */
export function modDescription(acronym: ModAcronym): string {
    return strings().mods.descriptions[acronym];
}

export function isModAcronym(s: unknown): s is ModAcronym {
    return typeof s === "string" && BY_ACRONYM.has(s as ModAcronym);
}

// ----------------------------------------------------------------------
// Settings (lazer's [SettingSource] properties)
// ----------------------------------------------------------------------

export type ModSettingValue = number | boolean;

/** A beatmap difficulty value a setting can override. */
export type DifficultyStat = "cs" | "ar" | "od" | "hp";

/** Which dictionary entry words a setting (`strings().mods.settings`). */
export type ModSettingTextId = keyof Strings["mods"]["settings"];

interface SettingBase {
    key: string;
    /** Its caption and description, looked up when shown ({@link modSettingText}). */
    text: ModSettingTextId;
}

export interface NumberSettingDef extends SettingBase {
    kind: "number";
    default: number;
    min: number;
    max: number;
    precision: number;
    /** How the value reads: "1.50x", "120 ms" or a plain number. */
    unit: "multiplier" | "ms" | "none";
}

export interface ToggleSettingDef extends SettingBase {
    kind: "toggle";
    default: boolean;
}

/**
 * lazer's DifficultyBindable: a number that is unset ("use the beatmap's
 * value", null) until changed, with a wider range under the mod's
 * "Extended limits".
 */
export interface DifficultySettingDef extends SettingBase {
    kind: "difficulty";
    default: null;
    /** The beatmap value it overrides. */
    stat: DifficultyStat;
    min: number;
    max: number;
    extendedMin: number;
    extendedMax: number;
    precision: number;
}

export type ModSettingDef = NumberSettingDef | ToggleSettingDef | DifficultySettingDef;

/** Settings of one mod, keyed by setting key. */
export type ModSettingValues = Readonly<Record<string, ModSettingValue>>;
/** Customised (non-default) settings of the selected mods. */
export type ModSettingsMap = Readonly<Partial<Record<ModAcronym, ModSettingValues>>>;

const speedIncrease: NumberSettingDef = {
    kind: "number",
    key: "speedChange",
    text: "speedIncrease",
    default: 1.5,
    min: 1.01,
    max: 2,
    precision: 0.01,
    unit: "multiplier",
};
const speedDecrease: NumberSettingDef = {
    kind: "number",
    key: "speedChange",
    text: "speedDecrease",
    default: 0.75,
    min: 0.5,
    max: 0.99,
    precision: 0.01,
    unit: "multiplier",
};
const adjustPitch: ToggleSettingDef = {
    kind: "toggle",
    key: "adjustPitch",
    text: "adjustPitch",
    default: false,
};
const restart = (defaultValue: boolean): ToggleSettingDef => ({
    kind: "toggle",
    key: "restart",
    text: "restart",
    default: defaultValue,
});
const difficulty = (stat: DifficultyStat, extendedMin = 0): DifficultySettingDef => ({
    kind: "difficulty",
    key: stat,
    text: stat,
    default: null,
    stat,
    min: 0,
    max: 10,
    extendedMin,
    extendedMax: 11,
    precision: 0.1,
});

/**
 * lazer's settings for the mods kosu has: ModDoubleTime / ModHalfTime
 * (speed + adjust pitch), ModNightcore / ModDaycore (speed), ModFailCondition
 * (restart; ModPerfect defaults it on), OsuModFlashlight (size, combo-based
 * size, follow delay), ModEasyWithExtraLives (extra lives), OsuModHidden
 * (only fade approach circles) and OsuModDifficultyAdjust (CS, HP, OD
 * and AR overrides plus extended limits, in lazer's order).
 */
const SETTINGS: Partial<Record<ModAcronym, readonly ModSettingDef[]>> = {
    EZ: [
        {
            kind: "number",
            key: "retries",
            text: "retries",
            default: 2,
            min: 0,
            max: 10,
            precision: 1,
            unit: "none",
        },
    ],
    HT: [speedDecrease, adjustPitch],
    DC: [speedDecrease],
    SD: [restart(false)],
    PF: [restart(true)],
    DT: [speedIncrease, adjustPitch],
    NC: [speedIncrease],
    HD: [
        {
            kind: "toggle",
            key: "onlyFadeApproachCircles",
            text: "onlyFadeApproachCircles",
            default: false,
        },
    ],
    DA: [
        difficulty("cs"),
        difficulty("hp"),
        difficulty("od"),
        difficulty("ar", -10),
        {
            kind: "toggle",
            key: "extendedLimits",
            text: "extendedLimits",
            default: false,
        },
    ],
    FL: [
        {
            kind: "number",
            key: "sizeMultiplier",
            text: "sizeMultiplier",
            default: 1,
            min: 0.5,
            max: 2,
            precision: 0.1,
            unit: "multiplier",
        },
        {
            kind: "toggle",
            key: "comboBasedSize",
            text: "comboBasedSize",
            default: true,
        },
        {
            kind: "number",
            key: "followDelay",
            text: "followDelay",
            default: 120,
            min: 120,
            max: 1200,
            precision: 120,
            unit: "ms",
        },
    ],
};

export function modSettingDefs(acronym: ModAcronym): readonly ModSettingDef[] {
    return SETTINGS[acronym] ?? [];
}

/** A setting's caption and description, in the active language. */
export function modSettingText(setting: ModSettingDef): { readonly caption: string; readonly description: string } {
    return strings().mods.settings[setting.text];
}

export function hasSettings(acronym: ModAcronym): boolean {
    return modSettingDefs(acronym).length > 0;
}

function settingDef(acronym: ModAcronym, key: string): ModSettingDef | undefined {
    return modSettingDefs(acronym).find((d) => d.key === key);
}

/**
 * The range a number setting allows: a difficulty override's widens with
 * the mod's "Extended limits" (`extended`).
 */
export function settingRange(
    def: NumberSettingDef | DifficultySettingDef,
    extended: boolean
): { min: number; max: number } {
    if (def.kind === "difficulty" && extended) return { min: def.extendedMin, max: def.extendedMax };
    return { min: def.min, max: def.max };
}

/** Clamp and snap a number to a setting's range and precision (null when unusable). */
function coerceSetting(def: ModSettingDef, v: unknown, extended: boolean): ModSettingValue | null {
    if (def.kind === "toggle") return typeof v === "boolean" ? v : null;
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    if (!Number.isFinite(n)) return null;
    const range = settingRange(def, extended);
    const clamped = Math.min(range.max, Math.max(range.min, n));
    const snapped = Math.round((clamped - range.min) / def.precision) * def.precision + range.min;
    // Keep canonical decimals (1.3, not 1.2999999999999998).
    const decimals = Math.max(0, -Math.floor(Math.log10(def.precision)) + 1);
    return Math.min(range.max, Number(snapped.toFixed(decimals)));
}

/** Multiplier settings with a step finer than this show two decimals, others one. */
const ONE_DECIMAL_PRECISION = 0.1;

export function formatSetting(setting: ModSettingDef, value: ModSettingValue): string {
    if (setting.kind === "toggle") return value ? strings().mods.toggle.on : strings().mods.toggle.off;
    const number = Number(value);
    if (setting.kind === "difficulty") return number.toFixed(1);
    switch (setting.unit) {
        case "multiplier":
            return formatMultiplier(number, setting.precision < ONE_DECIMAL_PRECISION ? 2 : 1);
        case "ms":
            return `${Math.round(number)} ms`;
        default:
            return String(number);
    }
}

/**
 * A mod selection; `settings` holds the selected mods' non-default
 * settings (absent when every selected mod uses its defaults).
 */
export interface ModSet extends ReadonlySet<ModAcronym> {
    readonly settings?: ModSettingsMap;
}

export const NO_MODS: ModSet = new Set();

/**
 * Valid, non-default settings of `mods` only (unknown keys and junk
 * dropped). Difficulty overrides are clamped to the range their mod's
 * "Extended limits" allows (lazer's DifficultyBindable clamps them when
 * the limits are turned off).
 */
export function sanitizeModSettings(raw: unknown, mods: Iterable<ModAcronym>): ModSettingsMap {
    const out: Partial<Record<ModAcronym, Record<string, ModSettingValue>>> = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    const src = raw as Record<string, unknown>;
    for (const a of mods) {
        const values = src[a];
        if (!values || typeof values !== "object" || Array.isArray(values)) continue;
        const extended =
            (values as Record<string, unknown>).extendedLimits === true && !!settingDef(a, "extendedLimits");
        for (const [key, v] of Object.entries(values as Record<string, unknown>)) {
            const def = settingDef(a, key);
            if (!def) continue;
            const value = coerceSetting(def, v, extended);
            if (value === null || value === def.default) continue;
            out[a] ??= {};
            out[a][key] = value;
        }
    }
    return out;
}

function makeSet(acronyms: Iterable<ModAcronym>, settings: unknown): ModSet {
    const set = new Set(acronyms);
    const clean = settings === undefined ? {} : sanitizeModSettings(settings, set);
    if (Object.keys(clean).length) (set as Set<ModAcronym> & { settings?: ModSettingsMap }).settings = clean;
    return set;
}

/** Is `acronym`'s "Extended limits" on (lazer's ModDifficultyAdjust.ExtendedLimits)? */
export function extendedLimitsOn(mods: ModSet, acronym: ModAcronym): boolean {
    return !!settingDef(acronym, "extendedLimits") && mods.settings?.[acronym]?.extendedLimits === true;
}

/**
 * The value of one setting (its default when not customised or the mod
 * isn't selected); null for a difficulty override left at the beatmap's value.
 */
export function modSetting(mods: ModSet, acronym: ModAcronym, key: string): ModSettingValue | null {
    const def = settingDef(acronym, key);
    if (!def) throw new Error(`unknown setting ${acronym}.${key}`);
    return mods.settings?.[acronym]?.[key] ?? def.default;
}

function numberSetting(mods: ModSet, acronym: ModAcronym, key: string): number {
    return Number(modSetting(mods, acronym, key));
}

function toggleSetting(mods: ModSet, acronym: ModAcronym, key: string): boolean {
    return modSetting(mods, acronym, key) === true;
}

/**
 * Change one setting of a selected mod (unselected mods can't be
 * customised, like lazer); null puts a difficulty override back to the
 * beatmap's value.
 */
export function withModSetting(mods: ModSet, acronym: ModAcronym, key: string, value: ModSettingValue | null): ModSet {
    const def = settingDef(acronym, key);
    if (!def || !mods.has(acronym)) return mods;
    if (value === null) {
        if (def.kind !== "difficulty" || mods.settings?.[acronym]?.[key] === undefined) return mods;
        const values: Record<string, ModSettingValue> = { ...mods.settings[acronym] };
        delete values[key];
        return makeSet(mods, { ...mods.settings, [acronym]: values });
    }
    const v = coerceSetting(def, value, extendedLimitsOn(mods, acronym));
    if (v === null || v === modSetting(mods, acronym, key)) return mods;
    const settings = { ...(mods.settings ?? {}), [acronym]: { ...(mods.settings?.[acronym] ?? {}), [key]: v } };
    return makeSet(mods, settings);
}

/** Every setting of `acronym` back to its default. */
export function resetModSettings(mods: ModSet, acronym: ModAcronym): ModSet {
    if (!mods.settings?.[acronym]) return mods;
    const settings: Partial<Record<ModAcronym, ModSettingValues>> = { ...mods.settings };
    delete settings[acronym];
    return makeSet(mods, settings);
}

/** lazer's UsesDefaultConfiguration for one mod. */
export function usesDefaultConfiguration(mods: ModSet, acronym: ModAcronym): boolean {
    return !mods.settings?.[acronym];
}

/** The customised settings to persist or record with a score (a plain copy). */
export function modSettingsOf(mods: ModSet): ModSettingsMap {
    const out: Partial<Record<ModAcronym, ModSettingValues>> = {};
    for (const [a, values] of Object.entries(mods.settings ?? {}) as [ModAcronym, ModSettingValues][]) {
        if (mods.has(a)) out[a] = { ...values };
    }
    return out;
}

/** The same selection with `settings` (e.g. from a stored score) applied. */
export function withSettings(mods: Iterable<ModAcronym>, settings: unknown): ModSet {
    return makeSet(mods, settings);
}

/**
 * lazer's ExtendedIconInformation, shown beside the acronym on mod icons
 * and pills: the speed of a rate mod when it isn't the default ("1.30x"),
 * or Difficulty Adjust's one changed value ("AR11"; nothing when several
 * are changed, as OsuModDifficultyAdjust).
 */
export function extendedModInfo(acronym: ModAcronym, settings: ModSettingsMap | undefined): string {
    if (acronym === "DA") {
        const changed = (["cs", "ar", "od", "hp"] as const).filter((k) => typeof settings?.DA?.[k] === "number");
        if (changed.length !== 1) return "";
        const changedKey = elementAt(changed, 0);
        const v = Number(settings?.DA?.[changedKey]);
        return `${changedKey.toUpperCase()}${Number(v.toFixed(1))}`;
    }
    if (!isOneOf(RATE_MODS, acronym)) return "";
    const speedChange = settings?.[acronym]?.speedChange;
    return typeof speedChange === "number" ? formatMultiplier(speedChange) : "";
}

/** Identity of a selection including its settings (cache keys). */
export function modsKey(mods: ModSet): string {
    const s = modSettingsOf(mods);
    return modsString(mods) + (Object.keys(s).length ? JSON.stringify(s) : "");
}

// ----------------------------------------------------------------------
// Selection
// ----------------------------------------------------------------------

/** Toggle a mod, dropping anything incompatible with it when enabling. */
export function toggleMod(mods: ModSet, acronym: ModAcronym): ModSet {
    const next = new Set(mods);
    if (next.has(acronym)) {
        next.delete(acronym);
        return makeSet(next, mods.settings);
    }
    for (const other of modInfo(acronym).incompatible) next.delete(other);
    // Incompatibility is declared on both sides, but be defensive.
    for (const m of [...next]) if (modInfo(m).incompatible.includes(acronym)) next.delete(m);
    next.add(acronym);
    return makeSet(next, mods.settings);
}

/**
 * Normalize an arbitrary list (persisted state, URL) into a valid set,
 * applying the earliest-listed mod first so the result is deterministic.
 * `settings` (persisted / stored) are sanitized against the result.
 */
export function sanitizeMods(list: Iterable<unknown>, settings?: unknown): ModSet {
    let set: ModSet = NO_MODS;
    for (const a of list) {
        if (isModAcronym(a) && !set.has(a)) set = toggleMod(set, a);
    }
    return settings === undefined ? set : makeSet(set, settings);
}

/** Canonical display order (osu! style: "HDHRDT"). */
export function sortedMods(mods: ModSet): ModAcronym[] {
    return MODS.filter((m) => mods.has(m.acronym)).map((m) => m.acronym);
}

export function modsString(mods: ModSet, separator = ""): string {
    return sortedMods(mods).join(separator);
}

// ----------------------------------------------------------------------
// Effects
// ----------------------------------------------------------------------

/** Nudges a speed onto its own 0.1 step before flooring (1.3 is stored as 1.2999…). */
const RATE_STEP_EPSILON = 1e-9;
/** Above 1× the multiplier rises by the speed change over this (+0.02 per 0.1). */
const SPEED_UP_MULTIPLIER_DIVISOR = 5;
/** Below 1× the multiplier is this plus the (negative) speed change (HT 0.75x = 0.30). */
const SLOW_DOWN_MULTIPLIER_BASE = 0.6;

/**
 * lazer's OsuScoreMultiplierCalculatorV1.rateAdjustMultiplier (formerly
 * ModDoubleTime / ModHalfTime.ScoreMultiplier): +0.02 per 0.1 of speed
 * above 1 (DT 1.5x = 1.10), 0.6 − 0.1 per 0.1 below (HT 0.75x = 0.30),
 * the speed floored to a multiple of 0.1.
 */
export function rateAdjustMultiplier(speedChange: number): number {
    // The epsilon keeps 1.3 (stored as 1.2999…) on its own 0.1 step.
    const value = Math.trunc(speedChange * 10 + RATE_STEP_EPSILON) / 10 - 1;
    return speedChange >= 1 ? 1 + value / SPEED_UP_MULTIPLIER_DIVISOR : SLOW_DOWN_MULTIPLIER_BASE + value;
}

/**
 * ScoreV1 multiplier, as lazer's OsuScoreMultiplierCalculatorV1: rate mods
 * scale with their speed, and Hidden / Flashlight only give their bonus
 * at the default configuration.
 */
export function scoreMultiplier(mods: ModSet): number {
    let multiplier = 1;
    for (const acronym of mods) {
        if (isOneOf(RATE_MODS, acronym))
            multiplier *= rateAdjustMultiplier(numberSetting(mods, acronym, "speedChange"));
        else if (acronym === "FL" || acronym === "HD" || acronym === "HR")
            multiplier *= usesDefaultConfiguration(mods, acronym) ? modInfo(acronym).scoreMultiplier : 1;
        else multiplier *= modInfo(acronym).scoreMultiplier;
    }
    return multiplier;
}

function rateMod(mods: ModSet): RateMod | null {
    for (const acronym of RATE_MODS) if (mods.has(acronym)) return acronym;
    return null;
}

/** Overall speed of the song and gameplay (the rate mod's "Speed change"). */
export function playbackRate(mods: ModSet): number {
    const a = rateMod(mods);
    return a ? numberSetting(mods, a, "speedChange") : 1;
}

/**
 * Frequency (pitch) ratio of the music, 1 = untouched. DT/HT keep pitch
 * unless "Adjust pitch" is on (then it follows the speed, RateAdjustModHelper).
 * NC/DC fix the frequency at their default speed and time-stretch the rest
 * (ModNightcore / ModDaycore: freq = SpeedChange.Default, tempo = speed / default),
 * so a 1.2x Nightcore is still nightcore-pitched.
 */
export function audioPitch(mods: ModSet): number {
    const a = rateMod(mods);
    if (!a) return 1;
    if (a === "NC" || a === "DC") return modInfo(a).rate ?? 1;
    return toggleSetting(mods, a, "adjustPitch") ? numberSetting(mods, a, "speedChange") : 1;
}

/** The speed and pitch the music plays at under `mods`. */
export function musicRate(mods: ModSet): MusicRate {
    return { rate: playbackRate(mods), pitch: audioPitch(mods) };
}

/** True when the music keeps its pitch at the mod's rate. */
export function preservesPitch(mods: ModSet): boolean {
    return audioPitch(mods) === 1;
}

/** lazer's IApplicableFailOverride.RestartOnFail (SD / PF "Restart on fail"). */
export function restartOnFail(mods: ModSet): boolean {
    if (mods.has("SD")) return toggleSetting(mods, "SD", "restart");
    if (mods.has("PF")) return toggleSetting(mods, "PF", "restart");
    return false;
}

/** Easy's extra lives (ModEasyWithExtraLives.Retries); 0 without EZ. */
export function extraLives(mods: ModSet): number {
    return mods.has("EZ") ? numberSetting(mods, "EZ", "retries") : 0;
}

export interface HiddenSettings {
    /** OsuModHidden.OnlyFadeApproachCircles: hide approach circles, but don't fade the objects. */
    onlyFadeApproachCircles: boolean;
}

export function hiddenSettings(mods: ModSet): HiddenSettings {
    return { onlyFadeApproachCircles: toggleSetting(mods, "HD", "onlyFadeApproachCircles") };
}

/**
 * Difficulty Adjust's overrides (OsuModDifficultyAdjust.ApplySettings):
 * the values set, each null while it uses the beatmap's. Empty without DA.
 */
export function difficultyOverrides(mods: ModSet): Partial<Record<DifficultyStat, number>> {
    const out: Partial<Record<DifficultyStat, number>> = {};
    if (!mods.has("DA")) return out;
    for (const k of ["cs", "ar", "od", "hp"] as const) {
        const v = modSetting(mods, "DA", k);
        if (typeof v === "number") out[k] = v;
    }
    return out;
}

export interface FlashlightSettings {
    sizeMultiplier: number;
    comboBasedSize: boolean;
    followDelay: number;
}

export function flashlightSettings(mods: ModSet): FlashlightSettings {
    return {
        sizeMultiplier: numberSetting(mods, "FL", "sizeMultiplier"),
        comboBasedSize: toggleSetting(mods, "FL", "comboBasedSize"),
        followDelay: numberSetting(mods, "FL", "followDelay"),
    };
}

export type InputMode = "normal" | "relax" | "autopilot" | "autoplay";

export function inputMode(mods: ModSet): InputMode {
    if (mods.has("AT")) return "autoplay";
    if (mods.has("RX")) return "relax";
    if (mods.has("AP")) return "autopilot";
    return "normal";
}

/** lazer's ModHidden and ModFlashlight adjust the rank: SS and S become their silver versions. */
export function hasSilverGrades(mods: ModSet): boolean {
    return mods.has("HD") || mods.has("FL");
}

export function isAutomated(mods: ModSet): boolean {
    return AUTOMATION_MODS.some((acronym) => mods.has(acronym));
}

/** Hard Rock's stat multipliers (CS, and AR / OD / HP) and the cap it never pushes a stat past. */
const HARD_ROCK_CS_MULTIPLIER = 1.3;
const HARD_ROCK_MULTIPLIER = 1.4;
const HARD_ROCK_STAT_MAX = 10;
/** Easy's multiplier on every stat. */
const EASY_MULTIPLIER = 0.5;

/**
 * The beatmap difficulty the mods play: Difficulty Adjust's overrides
 * (which may go past 10, or below 0 for AR, with extended limits) or the
 * multipliers of EZ/HR (stable rules); DA is incompatible with both.
 */
export function adjustDifficulty(
    d: { cs: number; ar: number; od: number; hp: number },
    mods: ModSet
): { cs: number; ar: number; od: number; hp: number } {
    let { cs, ar, od, hp } = d;
    if (mods.has("DA")) {
        const o = difficultyOverrides(mods);
        cs = o.cs ?? cs;
        ar = o.ar ?? ar;
        od = o.od ?? od;
        hp = o.hp ?? hp;
    } else if (mods.has("HR")) {
        cs = Math.min(cs * HARD_ROCK_CS_MULTIPLIER, HARD_ROCK_STAT_MAX);
        ar = Math.min(ar * HARD_ROCK_MULTIPLIER, HARD_ROCK_STAT_MAX);
        od = Math.min(od * HARD_ROCK_MULTIPLIER, HARD_ROCK_STAT_MAX);
        hp = Math.min(hp * HARD_ROCK_MULTIPLIER, HARD_ROCK_STAT_MAX);
    } else if (mods.has("EZ")) {
        cs *= EASY_MULTIPLIER;
        ar *= EASY_MULTIPLIER;
        od *= EASY_MULTIPLIER;
        hp *= EASY_MULTIPLIER;
    }
    return { cs, ar, od, hp };
}

/** Parse the legacy history format ("EZ+HD", "DT", "") into a set. */
export function parseLegacyModString(s: string): ModSet {
    if (!s) return NO_MODS;
    return sanitizeMods(s.split(/[+,\s]+/).filter(Boolean));
}
