import { Bindable, BindableNumber } from "@/core/Bindable";
import { jsonEqual } from "@/core/jsonEqual";
import { clamp01 } from "@/core/math";
import { isOneOf, isRecord } from "@/core/typeHelpers";
import { PERCENT_PER_UNIT } from "@/core/units";
import { isModAcronym, type ModAcronym, sanitizeMods, sortedMods } from "@/gameplay/mods";
import { DEFAULT_MECHANICS, GAMEPLAY_MECHANICS, type GameplayMechanics } from "@/gameplay/scoring/mechanics";
import { SENSITIVITY_MAX, SENSITIVITY_MIN } from "@/input/RelativePointer";
import { LOCALES, type Locale } from "@/localisation";
import { DEFAULT_BROWSE, DEFAULT_DOWNLOAD, PROVIDER_IDS, type ProviderId } from "@/online/providers";
import { DEFAULT_KOSU_SKIN, type KosuSkinOptions, sanitizeKosuSkin } from "@/skin/kosu/options";
import { readLegacySettings } from "@/storage/legacy";
import { safeLocalStorage } from "@/storage/safeStorage";

/** Which renderer to ask for: "auto" tries WebGPU, then WebGL. */
export const RENDERER_PREFERENCES = ["auto", "webgl", "webgpu"] as const;
export type RendererPreference = (typeof RENDERER_PREFERENCES)[number];
export const SONG_SORTS = [
    "title",
    "artist",
    "creator",
    "difficulty",
    "length",
    "bpm",
    "dateAdded",
    "lastPlayed",
] as const;
export type SongSort = (typeof SONG_SORTS)[number];
export const HUD_VISIBILITIES = ["always", "hideDuringGameplay", "never"] as const;
/** lazer's HUDVisibilityMode. */
export type HudVisibility = (typeof HUD_VISIBILITIES)[number];
/** lazer: one counter per action (keyboard + mouse combined); stable: K1 K2 M1 M2. */
export type KeyOverlayStyle = (typeof KEY_OVERLAY_STYLES)[number];
export const KEY_OVERLAY_STYLES = ["lazer", "stable"] as const;
/**
 * lazer's OsuConfineMouseMode. A browser can only confine through pointer
 * lock: the game then draws the cursor and steers its menus itself.
 */
export type ConfineMouseMode = (typeof CONFINE_MOUSE_MODES)[number];
export const CONFINE_MOUSE_MODES = ["never", "duringGameplay", "always"] as const;
/** Settings → Graphics → Reduce motion: follow the system's prefers-reduced-motion, or force it on or off. */
export type ReduceMotionMode = (typeof REDUCE_MOTION_MODES)[number];
export const REDUCE_MOTION_MODES = ["auto", "on", "off"] as const;

/** String settings restricted to a fixed set of values. */
const ENUM_VALUES = {
    renderer: RENDERER_PREFERENCES,
    songSort: SONG_SORTS,
    hudVisibility: HUD_VISIBILITIES,
    keyOverlayStyle: KEY_OVERLAY_STYLES,
    gameplayMechanics: GAMEPLAY_MECHANICS,
    confineMouse: CONFINE_MOUSE_MODES,
    reduceMotion: REDUCE_MOTION_MODES,
    browseProvider: PROVIDER_IDS,
    downloadProvider: PROVIDER_IDS,
    language: LOCALES,
} as const satisfies Partial<Record<keyof GameSettings, readonly string[]>>;

/** Saved JSON that must be an object; anything else (null, a number, an array) is corrupt. */
function parseRecord(raw: string): Record<string, unknown> {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) throw new TypeError("saved settings are not an object");
    return parsed;
}

/** The allowed values when `key` is an enum setting. */
function enumValues(key: string): readonly string[] | undefined {
    return Object.hasOwn(ENUM_VALUES, key) ? ENUM_VALUES[key as keyof typeof ENUM_VALUES] : undefined;
}

const isStringList = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((entry) => typeof entry === "string");
const isNumberList = (value: unknown): value is number[] =>
    Array.isArray(value) && value.every((entry) => typeof entry === "number");

/**
 * Settings holding a list or a record, each with the check its shape needs:
 * `typeof` says "object" for both, so it can't tell them apart.
 */
const STRUCTURED_SHAPES = {
    keyBindings: (value: unknown) => isRecord(value) && Object.values(value).every(isStringList),
    modSettings: isRecord,
    bundledSeen: isNumberList,
} as const satisfies Partial<Record<keyof GameSettings, (value: unknown) => boolean>>;

/** The shape check when `key` is a list or record setting. */
function structuredShape(key: string): ((value: unknown) => boolean) | undefined {
    return Object.hasOwn(STRUCTURED_SHAPES, key) ? STRUCTURED_SHAPES[key as keyof typeof STRUCTURED_SHAPES] : undefined;
}

/** {@link sanitizedValue}'s answer for a value of the wrong type or outside an enum: the setting keeps its value. */
const REJECTED: unique symbol = Symbol("rejected setting value");

/** The value `candidate` becomes for setting `key` (whose default is `defaultValue`), or REJECTED. */
function sanitizedValue(key: string, defaultValue: unknown, candidate: unknown): unknown {
    const allowed = enumValues(key);
    if (allowed) return isOneOf(allowed, candidate) ? candidate : REJECTED;
    const hasValidShape = structuredShape(key);
    if (key === "kosuSkin") return sanitizeKosuSkin(candidate);
    if (key === "selectedMods")
        return Array.isArray(candidate) ? sortedMods(sanitizeMods(candidate.filter(isModAcronym))) : REJECTED;
    if (hasValidShape) return hasValidShape(candidate) ? candidate : REJECTED;
    if (typeof defaultValue === "number") {
        const number = Number(candidate);
        return Number.isFinite(number) ? number : REJECTED;
    }
    if (typeof defaultValue !== "object" && typeof candidate === typeof defaultValue) return candidate;
    return REJECTED;
}

const STORAGE_KEY = "kosu.settings.v2";
/** Settings are written this long after the last change (ms), so a dragged slider saves once. */
const SAVE_DEBOUNCE_MS = 300;

/** Steps of the number settings: scales move by 5%, fractions and fine multipliers by 1%. */
const SCALE_STEP = 0.05;
const PERCENT_STEP = 0.01;
/** Scale setting ranges (1 is 100%). */
const MIN_RESOLUTION_SCALE = 0.5;
const MIN_UI_SCALE = 0.8;
const MAX_UI_SCALE = 1.6;
const MIN_HUD_SCALE = 0.5;
const MAX_HUD_SCALE = 1.6;
/** Default background dim (0–1). */
const DEFAULT_BACKGROUND_DIM = 0.7;
/** Hold-to-confirm activation time: default, maximum and step (ms). */
const DEFAULT_HOLD_TO_CONFIRM_MS = 200;
const MAX_HOLD_TO_CONFIRM_MS = 1000;
const HOLD_TO_CONFIRM_STEP_MS = 50;
/** Default master volume (0–1). */
const DEFAULT_MASTER_VOLUME = 0.6;
/** The audio offset runs this far either way (ms). */
const MAX_AUDIO_OFFSET_MS = 300;
/** Smallest menu and gameplay cursor sizes (multipliers; both go up to 2). */
const MIN_MENU_CURSOR_SIZE = 0.5;
const MIN_CURSOR_SIZE = 0.1;

/** The old site's blur setting ran from 0 to this. */
const LEGACY_MAX_BLUR = 8;
/** Legacy KeyboardEvent.keyCode ranges: letters A–Z, digits 0–9, and numpad 0–9. */
const KEY_CODE_A = 65;
const KEY_CODE_Z = 90;
const KEY_CODE_DIGIT_0 = 48;
const KEY_CODE_DIGIT_9 = 57;
const KEY_CODE_NUMPAD_0 = 96;
const KEY_CODE_NUMPAD_9 = 105;

/**
 * Every user preference as a Bindable. UI controls bind to these and game
 * systems subscribe to them, so changes apply live without either side
 * knowing about the other. Values persist to localStorage (debounced).
 */
/**
 * Settings that record this browser's state rather than a preference: who
 * played last, the last selected map, what was downloaded, which audio
 * clock fix ran. They stay out of a user data export, and an import never
 * overwrites them.
 */
export const BROWSER_STATE_SETTINGS: ReadonlySet<string> = new Set([
    "currentUserId",
    "lastBeatmap",
    "bundledBeatmapsFetched",
    "bundledSeen",
    "audioClockVersion",
]);

/** What "Reset all settings" leaves alone: this browser's state and the current mod selection. */
const KEPT_ON_RESET: ReadonlySet<string> = new Set([...BROWSER_STATE_SETTINGS, "selectedMods", "modSettings"]);

/** `values` without {@link BROWSER_STATE_SETTINGS}: the preferences one browser can hand to another. */
export function transferableSettings(values: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(Object.entries(values).filter(([key]) => !BROWSER_STATE_SETTINGS.has(key)));
}

export class GameSettings {
    // Graphics
    readonly renderer = new Bindable<RendererPreference>("auto");
    readonly resolutionScale = new BindableNumber(1, MIN_RESOLUTION_SCALE, 1, SCALE_STEP);
    readonly uiScale = new BindableNumber(1, MIN_UI_SCALE, MAX_UI_SCALE, SCALE_STEP);
    /** 0 = VSync, > 0 a fixed fps, < 0 a mode (2× / 4× / 8× refresh, unlimited); see app/frameLimit. */
    readonly frameLimit = new Bindable<number>(0);
    /** Let the frame limiter go above the refresh rate in menus too (else only during gameplay). */
    readonly uncappedInMenus = new Bindable(false);
    /** Desynchronized (low latency) WebGL canvas; needs a restart. */
    readonly lowLatency = new Bindable(false);
    readonly showFps = new Bindable(false);
    readonly antialias = new Bindable(true);
    readonly parallax = new Bindable(true);
    /** The tab icon pulses on the song's bar downbeats while music plays (app/TabIcon). */
    readonly animatedTabIcon = new Bindable(true);
    readonly reduceMotion = new Bindable<ReduceMotionMode>("auto");

    // Language
    /** The UI language the player picked, or null when they never picked one (see resolveLocale); applies on reload. */
    readonly language = new Bindable<Locale | null>(null);

    // Gameplay
    readonly backgroundDim = new BindableNumber(DEFAULT_BACKGROUND_DIM, 0, 1, PERCENT_STEP);
    /** lazer's "Hold-to-confirm activation time" (ms): hold to pause / quick retry. */
    readonly holdToConfirmMs = new BindableNumber(
        DEFAULT_HOLD_TO_CONFIRM_MS,
        0,
        MAX_HOLD_TO_CONFIRM_MS,
        HOLD_TO_CONFIRM_STEP_MS
    );
    readonly backgroundBlur = new BindableNumber(0, 0, 1, PERCENT_STEP);
    readonly snakingIn = new Bindable(true);
    readonly snakingOut = new Bindable(true);
    readonly kiaiFlash = new Bindable(false);
    /** Hit circles and slider head / repeat / tail circles vanish the moment they're hit (neosu's instafade). */
    readonly instafadeCircles = new Bindable(false);
    /** Sliders vanish the moment they end, without fading out (neosu's instafade_sliders). */
    readonly instafadeSliders = new Bindable(false);
    /** osu!stable's combo bursts at combo milestones (skins with comboburst images / sounds). */
    readonly comboBursts = new Bindable(true);
    /** Note lock, slider, spinner and health rules: osu!lazer's (default) or osu!stable's. */
    readonly gameplayMechanics = new Bindable<GameplayMechanics>(DEFAULT_MECHANICS);

    // HUD (lazer's HUD settings, plus per-element toggles)
    readonly hudVisibility = new Bindable<HudVisibility>("always");
    readonly hudScale = new BindableNumber(1, MIN_HUD_SCALE, MAX_HUD_SCALE, SCALE_STEP);
    readonly hudScore = new Bindable(true);
    readonly hudAccuracy = new Bindable(true);
    readonly hudCombo = new Bindable(true);
    readonly hudHealthBar = new Bindable(true);
    readonly hudHealthWhenCantFail = new Bindable(true);
    readonly hudBreakOverlay = new Bindable(true);
    readonly hitErrorMeter = new Bindable(true);
    readonly keyOverlay = new Bindable(true);
    readonly keyOverlayStyle = new Bindable<KeyOverlayStyle>("lazer");
    readonly progressBar = new Bindable(true);
    readonly progressGraph = new Bindable(false);
    /** lazer's OsuSetting.GameplayLeaderboard ("Always show gameplay leaderboard"; Tab in game). */
    readonly gameplayLeaderboard = new Bindable(true);
    readonly hitLighting = new Bindable(true);
    readonly hideNumbers = new Bindable(false);
    readonly hideGreat = new Bindable(false);
    readonly hideFollowPoints = new Bindable(false);
    readonly backgroundVideo = new Bindable(false);
    readonly storyboard = new Bindable(true);
    /** Use a beatmap's own skin elements and colours (lazer's "Beatmap skins"). */
    readonly beatmapSkin = new Bindable(true);
    /** Use a beatmap's own combo and slider colours (lazer's "Beatmap colours"). */
    readonly beatmapColours = new Bindable(true);
    /** osu!stable's ranking screen when the skin has a ranking-panel (else kosu's lazer-style results). */
    readonly skinResultsScreen = new Bindable(true);
    readonly fullscreenOnPlay = new Bindable(false);

    // Audio
    readonly masterVolume = new BindableNumber(DEFAULT_MASTER_VOLUME, 0, 1, PERCENT_STEP);
    readonly musicVolume = new BindableNumber(1, 0, 1, PERCENT_STEP);
    readonly effectsVolume = new BindableNumber(1, 0, 1, PERCENT_STEP);
    readonly audioOffset = new BindableNumber(0, -MAX_AUDIO_OFFSET_MS, MAX_AUDIO_OFFSET_MS, 1);
    /** The audio clock `audioOffset` was set against (audio/offsetMigration; 0 = before the 2026-11 sync fix). */
    readonly audioClockVersion = new Bindable<number>(0);
    readonly uiSounds = new Bindable(true);
    readonly menuMusic = new Bindable(true);
    readonly beatmapHitsounds = new Bindable(true);

    // Input
    readonly keyLeft = new Bindable("KeyZ");
    readonly keyRight = new Bindable("KeyX");
    /** lazer's OsuAction.Smoke: hold to draw cursor smoke. */
    readonly keySmoke = new Bindable("KeyC");
    readonly mouseButtons = new Bindable(true);
    readonly wheelVolumeInGameplay = new Bindable(true);
    /** lazer's "High precision mouse": pointer lock with raw (unaccelerated) movement, menus included. */
    readonly highPrecisionMouse = new Bindable(false);
    /** lazer's "Cursor sensitivity" (only applies with high precision mouse). */
    /** High precision mouse ignores OS mouse acceleration (osu!stable's "Raw input"). */
    readonly rawInput = new Bindable(true);
    readonly cursorSensitivity = new BindableNumber(1, SENSITIVITY_MIN, SENSITIVITY_MAX, PERCENT_STEP);
    /** lazer's "Confine mouse cursor to window" (pointer lock while playing, or always). */
    readonly confineMouse = new Bindable<ConfineMouseMode>("never");
    /** Changed global action bindings only (`{ action: ["Ctrl+KeyO", …] }`; see input/bindings resolveBindings). */
    readonly keyBindings = new Bindable<Readonly<Record<string, readonly string[]>>>({});

    // Skin / cursor (defaults and ranges are lazer's)
    /** Selected imported skin's id ('' = kosu's default skin); lazer's OsuSetting.Skin. */
    readonly skin = new Bindable<string>("");
    readonly menuCursorSize = new BindableNumber(1, MIN_MENU_CURSOR_SIZE, 2, PERCENT_STEP);
    /** Gameplay cursor size (lazer's GameplayCursorSize). */
    readonly cursorSize = new BindableNumber(1, MIN_CURSOR_SIZE, 2, PERCENT_STEP);
    readonly autoCursorSize = new Bindable(false);
    readonly cursorTrail = new Bindable(true);
    /** lazer's ShowCursorRipples: a ripple under the cursor on every gameplay press. */
    readonly cursorRipples = new Bindable(false);
    readonly cursorExpand = new Bindable(true);
    readonly cursorRotation = new Bindable(true);
    readonly gameplayCursorDuringTouch = new Bindable(false);
    /**
     * "Use system cursor in menus": the OS draws the menu cursor (a
     * hardware cursor, no frame of lag) instead of the game. Old site key
     * `showhwmouse`. Gameplay always draws the skin's cursor.
     */
    readonly hardwareCursor = new Bindable(false);
    /** osu!stable-style: the selected skin's cursor, sounds, menu background, glow and mod icons in menus too. */
    readonly skinInMenus = new Bindable(true);
    /** How kosu's own (generated) skin looks: Settings → Skin → kosu skin. */
    readonly kosuSkin = new Bindable<Readonly<KosuSkinOptions>>(DEFAULT_KOSU_SKIN);

    // Online
    readonly browseProvider = new Bindable<ProviderId>(DEFAULT_BROWSE);
    readonly downloadProvider = new Bindable<ProviderId>(DEFAULT_DOWNLOAD);

    // Session state worth remembering
    readonly selectedMods = new Bindable<readonly ModAcronym[]>([]);
    /** Customised settings of the selected mods (sanitized by Game when applied). */
    readonly modSettings = new Bindable<Readonly<Record<string, unknown>>>({});
    /** The local user who played last (a UserStore id; empty until the first user exists). */
    readonly currentUserId = new Bindable("");
    readonly songSort = new Bindable<SongSort>("title");
    readonly lastBeatmap = new Bindable<string>("");
    /** First-launch beatmaps were downloaded (lazer's bundled beatmaps). */
    readonly bundledBeatmapsFetched = new Bindable(false);
    /** Always-included first-launch maps already offered (set ids). */
    readonly bundledSeen = new Bindable<number[]>([]);

    private readonly registry = new Map<string, Bindable<unknown>>();
    private saveTimer: ReturnType<typeof setTimeout> | null = null;
    /** True when a renderer change needs a reload to apply. */
    readonly restartRequired = new Bindable(false);

    constructor() {
        for (const [key, value] of Object.entries(this)) {
            if (value instanceof Bindable && key !== "restartRequired") {
                this.registry.set(key, value as Bindable<unknown>);
                value.changed.add(() => this.queueSave());
            }
        }
    }

    /** Load persisted values (or migrate the old site's settings once). */
    load(): void {
        const raw = safeLocalStorage.getItem(STORAGE_KEY);
        if (raw) {
            try {
                this.apply(parseRecord(raw));
                return;
            } catch (error) {
                console.warn("settings: corrupt saved settings, using defaults", error);
            }
        }
        const legacy = readLegacySettings();
        if (legacy) {
            try {
                this.apply(migrateLegacySettings(legacy));
                this.saveNow();
            } catch (error) {
                console.warn("settings: legacy migration failed", error);
            }
        }
    }

    /** Apply a plain object of values; unknown keys and bad types are ignored. */
    apply(input: Record<string, unknown>): void {
        for (const { bindable, value } of this.sanitized(input)) bindable.value = value;
    }

    /**
     * The keys `apply(input)` would really change: the same checks, and each
     * result compared with the current value after the setting's own range
     * and precision rules, so a value equal to what's set (a reordered
     * record, an out-of-range number that clamps to the current one) isn't
     * a change.
     */
    changesFrom(input: Record<string, unknown>): string[] {
        return this.sanitized(input)
            .filter(({ bindable, value }) => !jsonEqual(bindable.coerced(value), bindable.value))
            .map(({ key }) => key);
    }

    /** The values `apply(input)` sets, key by key: unknown keys and bad types are left out. */
    private sanitized(
        input: Record<string, unknown>
    ): { readonly key: string; readonly bindable: Bindable<unknown>; readonly value: unknown }[] {
        // "Show HUD" became lazer's HUD visibility mode.
        const values =
            input.showHud === false && input.hudVisibility === undefined ? { ...input, hudVisibility: "never" } : input;
        const accepted: { key: string; bindable: Bindable<unknown>; value: unknown }[] = [];
        for (const [key, candidate] of Object.entries(values)) {
            const bindable = this.registry.get(key);
            if (!bindable || candidate === undefined || candidate === null) continue;
            const value = sanitizedValue(key, bindable.defaultValue, candidate);
            if (value !== REJECTED) accepted.push({ key, bindable, value });
        }
        return accepted;
    }

    toJSON(): Record<string, unknown> {
        const out: Record<string, unknown> = {};
        for (const [k, b] of this.registry) out[k] = b.value;
        return out;
    }

    resetAll(): void {
        for (const [key, bindable] of this.registry) {
            if (KEPT_ON_RESET.has(key)) continue;
            bindable.setDefault();
        }
    }

    private queueSave(): void {
        if (this.saveTimer) return;
        this.saveTimer = setTimeout(() => this.saveNow(), SAVE_DEBOUNCE_MS);
    }

    saveNow(): void {
        if (this.saveTimer) clearTimeout(this.saveTimer);
        this.saveTimer = null;
        safeLocalStorage.setJson(STORAGE_KEY, this.toJSON());
    }
}

/**
 * Map the old site's `osugamesettings` object onto the new schema. Old
 * values were percentages/keyCodes stored as strings or numbers.
 */
export function migrateLegacySettings(s: Record<string, unknown>): Record<string, unknown> {
    const num = (k: string): number | undefined => {
        const n = parseFloat(String(s[k]));
        return Number.isFinite(n) ? n : undefined;
    };
    const bool = (k: string): boolean | undefined => (typeof s[k] === "boolean" ? (s[k] as boolean) : undefined);
    const out: Record<string, unknown> = {};
    const pct = (k: string, dst: string) => {
        const n = num(k);
        if (n !== undefined) out[dst] = clamp01(n / PERCENT_PER_UNIT);
    };
    pct("dim", "backgroundDim");
    const blur = num("blur");
    if (blur !== undefined) out.backgroundBlur = clamp01(blur / LEGACY_MAX_BLUR);
    const cs = num("cursorsize");
    if (cs !== undefined) out.cursorSize = cs;
    pct("mastervolume", "masterVolume");
    pct("musicvolume", "musicVolume");
    pct("effectvolume", "effectsVolume");
    const off = num("audiooffset");
    if (off !== undefined) out.audioOffset = off;
    const map: [string, string][] = [
        ["showhwmouse", "hardwareCursor"],
        ["snakein", "snakingIn"],
        ["snakeout", "snakingOut"],
        ["cursortrail", "cursorTrail"],
        ["cursorpulse", "cursorExpand"],
        ["autofullscreen", "fullscreenOnPlay"],
        ["backgroundVideo", "backgroundVideo"],
        ["hideNumbers", "hideNumbers"],
        ["hideGreat", "hideGreat"],
        ["hideFollowPoints", "hideFollowPoints"],
        ["beatmapHitsound", "beatmapHitsounds"],
    ];
    for (const [from, to] of map) {
        const b = bool(from);
        if (b !== undefined) out[to] = b;
    }
    if (bool("disableButton") !== undefined) out.mouseButtons = !s.disableButton;
    if (bool("disableWheel") !== undefined) out.wheelVolumeInGameplay = !s.disableWheel;
    const k1 = keyCodeToCode(num("K1keycode"));
    const k2 = keyCodeToCode(num("K2keycode"));
    if (k1) out.keyLeft = k1;
    if (k2) out.keyRight = k2;
    if (typeof s.apiBrowsing === "string") out.browseProvider = s.apiBrowsing;
    if (typeof s.apiDownload === "string") out.downloadProvider = s.apiDownload;
    const legacyMods: [string, ModAcronym][] = [
        ["easy", "EZ"],
        ["halftime", "HT"],
        ["daycore", "DC"],
        ["hardrock", "HR"],
        ["doubletime", "DT"],
        ["nightcore", "NC"],
        ["hidden", "HD"],
        ["relax", "RX"],
        ["autopilot", "AP"],
        ["autoplay", "AT"],
    ];
    out.selectedMods = sortedMods(sanitizeMods(legacyMods.filter(([k]) => s[k] === true).map(([, m]) => m)));
    return out;
}

/** Legacy keyCode → KeyboardEvent.code for the keys people bind. */
export function keyCodeToCode(keyCode: number | undefined): string | null {
    if (keyCode === undefined) return null;
    if (keyCode >= KEY_CODE_A && keyCode <= KEY_CODE_Z) return `Key${String.fromCharCode(keyCode)}`;
    if (keyCode >= KEY_CODE_DIGIT_0 && keyCode <= KEY_CODE_DIGIT_9) return `Digit${String.fromCharCode(keyCode)}`;
    if (keyCode >= KEY_CODE_NUMPAD_0 && keyCode <= KEY_CODE_NUMPAD_9) return `Numpad${keyCode - KEY_CODE_NUMPAD_0}`;
    const special: Record<number, string> = {
        32: "Space",
        16: "ShiftLeft",
        17: "ControlLeft",
        18: "AltLeft",
        13: "Enter",
        9: "Tab",
        186: "Semicolon",
        188: "Comma",
        190: "Period",
        191: "Slash",
        219: "BracketLeft",
        221: "BracketRight",
        222: "Quote",
        220: "Backslash",
        192: "Backquote",
        189: "Minus",
        187: "Equal",
        37: "ArrowLeft",
        38: "ArrowUp",
        39: "ArrowRight",
        40: "ArrowDown",
    };
    return special[keyCode] ?? null;
}
