import type { Action, BindingScope } from "@/input/bindings";
import type { CursorColourName } from "@/skin/kosu/options";

/** What the renderer line reports: each language words the whole sentence. */
export interface RendererStatus {
    readonly renderer: "WebGL" | "WebGPU";
    /** WebGPU was asked for but this browser fell back to WebGL. */
    readonly fellBack: boolean;
    /** Low latency mode is running, off, or asked for where the browser can't do it. */
    readonly lowLatency: "on" | "off" | "unsupported";
}

/** English plural categories: "one" for 1, "other" for everything else (CLDR). */
const englishPlurals = new Intl.PluralRules("en");
const englishNumbers = new Intl.NumberFormat("en");
/** "A, B, and C": English joins a list with commas and a final ", and" (CLDR `conjunction`). */
const englishList = new Intl.ListFormat("en", { type: "conjunction" });

/** `count` with the noun in the form English uses for it: "1 beatmap set", "2 beatmap sets". */
function counted(count: number, one: string, other: string): string {
    return `${englishNumbers.format(count)} ${englishPlurals.select(count) === "one" ? one : other}`;
}

/**
 * English, kosu's source language: its shape is the key surface every other
 * locale must match (`satisfies Strings` in each, see `@/localisation`).
 * `as const` keeps the nested literals so the shape can be inferred. Strings
 * that take values are functions, so each language orders its own words and
 * handles its own plurals. Product names (osu!lazer, WebGL, kosu) stay in
 * code, not here.
 */
export const english = {
    settings: {
        header: {
            title: "settings",
            subtitle: "change the way kosu behaves",
            searchPlaceholder: "type to search",
            noMatches: "no matching settings",
        },
        language: {
            title: "Language",
            caption: "Language",
            reloadNotice: "Reload to switch the language.",
            reload: "Reload",
        },
        sections: {
            general: { title: "General", about: "About", shortcuts: "Shortcuts" },
            graphics: { title: "Graphics", renderer: "Renderer", layout: "Layout" },
            gameplay: {
                title: "Gameplay",
                background: "Background",
                hitObjects: "Hit objects",
                hud: "HUD",
                general: "General",
            },
            audio: { title: "Audio", volume: "Volume", offset: "Offset", sounds: "Sounds" },
            input: { title: "Input", keyboard: "Keyboard", mouse: "Mouse" },
            skin: {
                title: "Skin",
                currentSkin: "Current skin",
                results: "Results",
                menus: "Menus",
                beatmap: "Beatmap",
                cursor: "Cursor",
                kosuSkin: "kosu skin",
            },
            online: { title: "Online", beatmapMirrors: "Beatmap mirrors", profile: "Profile" },
            maintenance: { title: "Maintenance", beatmaps: "Beatmaps", scores: "Scores", settings: "Settings" },
        },
        general: {
            buildInfo: (build: string, renderer: string) => `kosu · build ${build} · rendering with ${renderer}`,
            about: "An unofficial, open-source osu!std client that runs entirely in your browser.",
            viewSource: "View source on GitHub",
            credits:
                "osu! is a trademark of ppy Pty Ltd. Beatmaps come from community mirrors (SayoBot, Mino, NeriNyan). PixiJS (MIT), Exo 2 (OFL), Font Awesome Free (CC BY 4.0 / OFL), Signalsmith Stretch (MIT).",
            /** What each global shortcut does; the keys bound to it come first. */
            shortcuts: {
                settings: "settings",
                beatmapListing: "beatmap listing",
                notifications: "notifications",
                nowPlaying: "now playing",
                modsRandom: "mods / random (song select)",
                wheel: "wheel",
                volume: "volume",
                fps: "FPS counter",
                fullscreen: "fullscreen",
                screenshot: "screenshot",
            },
        },
        graphics: {
            renderer: {
                caption: "Renderer",
                auto: "Automatic (WebGPU, else WebGL)",
                description: "Requires a restart.",
            },
            status: ({ renderer, fellBack, lowLatency }: RendererStatus) => {
                const fallback = fellBack ? " (WebGPU was requested but is unavailable here)" : "";
                const latency =
                    lowLatency === "on"
                        ? ", low latency"
                        : lowLatency === "unsupported"
                          ? "; this browser can't do low latency mode"
                          : "";
                return `Currently rendering with ${renderer}${fallback}${latency}.`;
            },
            restartNotice: "Some graphics changes take effect after a restart.",
            restartNow: "Restart now",
            frameLimiter: {
                caption: "Frame limiter",
                description:
                    "Browsers show one frame per display refresh, so limits above your refresh rate only take effect with low latency mode (during gameplay), where the browser supports it. For truly unlimited frame rates, quit Chrome or Edge and start it with --disable-frame-rate-limit --disable-gpu-vsync, then pick VSync or Unlimited (expect tearing and more power use).",
                vsync: "VSync",
                refreshMultiple: (factor: number) => `${factor}× refresh rate`,
                unlimited: "Unlimited",
                fixed: (fps: number) => `${fps} fps`,
            },
            lowLatency: {
                caption: "Low latency mode",
                description:
                    "Draws straight to the screen instead of through the browser's compositor, which can save a frame of input lag and lets the frame limiter go above your refresh rate. May show screen tearing. Chrome and Edge on Windows, ChromeOS and Android; other browsers ignore it. Uses WebGL. Requires a restart.",
            },
            uncappedInMenus: {
                caption: "Uncapped frame rate in menus",
                description:
                    "Off: the frame limiter only goes above your refresh rate during gameplay, saving power in menus.",
            },
            showFps: "Show FPS counter",
            antialias: { caption: "Anti-aliasing (MSAA)", description: "Smooths shape edges. Requires a restart." },
            resolution: {
                caption: "Render resolution",
                description: "Lower values improve performance on slow devices.",
            },
            uiScale: "UI scale",
            parallax: "Background parallax",
            animatedTabIcon: {
                caption: "Animated tab icon",
                description:
                    "While music plays, the browser tab's icon pulses on every bar. It stays still during gameplay, when muted, and with reduced motion.",
            },
            reduceMotion: {
                caption: "Reduce motion",
                options: { auto: "Follow system setting", on: "On", off: "Off" },
                description:
                    "Stills the menus' moving decoration: drifting triangles, the logo's beat pulse and bounce, and background parallax. Gameplay animations are unchanged.",
            },
        },
        gameplay: {
            snakingIn: "Snaking sliders in",
            snakingOut: "Snaking sliders out",
            instafadeCircles: {
                caption: "Instant fade hit circles",
                description:
                    "Hit circles and slider head, repeat and tail circles disappear the moment they are hit, with no expand-and-fade (instafade). Judgements and hit lighting still show unless turned off here.",
            },
            instafadeSliders: {
                caption: "Instant fade sliders",
                description: "The whole slider disappears the moment it ends instead of fading out.",
            },
            hitLighting: "Hit lighting",
            hideNumbers: "Hide combo numbers",
            hideGreat: 'Hide "Great" judgements',
            hideFollowPoints: "Hide follow points",
            comboBursts: {
                caption: "Combo bursts",
                description:
                    "osu!stable's combo milestone art and sounds (30x, 60x, 100x, then every 50), when your skin or the beatmap has them.",
            },
            kiaiFlash: {
                caption: "Kiai flashes on hit objects",
                description:
                    "kosu's default skin: lazer's default-skin flash on circles every beat of a kiai section. Imported osu! skins always flash like osu!stable.",
            },
            hudVisibility: {
                caption: "HUD visibility mode",
                options: { always: "Always", hideDuringGameplay: "Hide during gameplay", never: "Never" },
                description:
                    '"Hide during gameplay" still shows it in breaks and while paused. Shift+Tab cycles the modes in game; hold Ctrl to peek.',
            },
            hudScale: "HUD scale",
            skinEditor: {
                caption: "Open skin layout editor",
                description: (keys: string) =>
                    `Move, resize, hide and add HUD components (beatmap info, unstable rate, live pp…). Saved per skin. ${keys} from the menus.`,
            },
            hudScore: "Score",
            hudAccuracy: "Accuracy",
            hudCombo: "Combo counter",
            hudHealthBar: "Health bar",
            hudHealthWhenCantFail: "Show health bar even when you can't fail",
            progressBar: "Song progress bar",
            progressGraph: "Show difficulty graph on progress bar",
            gameplayLeaderboard: {
                caption: "Always show gameplay leaderboard",
                description: "Your score against this beatmap's local scores, on the left. Tab toggles it in game.",
            },
            hitErrorMeter: "Hit error meter",
            keyOverlay: "Key overlay",
            keyOverlayStyle: {
                caption: "Key overlay style",
                options: { lazer: "lazer (2 keys, keyboard + mouse combined)", stable: "stable (K1 K2 M1 M2)" },
            },
            breakOverlay: "Break overlay",
            mechanics: {
                caption: "Gameplay mechanics",
                description:
                    "Note lock, slider, spinner and health rules. lazer: a later note is only locked until the earlier one's time, late slider heads keep the ticks they passed, missed slider ends cost no health. stable: classic note lock, the legacy slider end and stable's spinner and HP rules. Applies from the next play.",
            },
            fullscreenOnPlay: "Fullscreen when playing",
            holdToConfirm: {
                caption: "Hold-to-confirm activation time",
                description: "How long to hold the pause button or the quick retry key before it acts.",
            },
        },
        audio: {
            master: "Master",
            music: "Music",
            effects: "Effects",
            offsetDescription:
                "Positive values delay hit timing (hit objects appear later). 0 ms suits most setups; if every map feels early, increase it; if late, decrease it. The music's own sounds (slider ticks and ends) stay on the music.",
            uiSounds: "Interface sounds",
            menuMusic: "Menu music",
            beatmapHitsounds: "Beatmap hitsounds",
        },
        input: {
            sensitivity: {
                caption: "Cursor sensitivity",
                description:
                    "Applies everywhere, menus included, while High precision mouse is on (a browser can only scale the cursor while it holds the pointer). With raw input, 1x moves the cursor like your system cursor with acceleration off (osu!'s raw input); without it, your system's speed and acceleration times this.",
            },
            rawInput: {
                caption: "Raw input",
                description:
                    "Ignore your operating system's mouse acceleration, like osu!. Fast flicks then travel exactly as far as slow ones, so with macOS's strong default acceleration the cursor can feel slower until you raise the sensitivity. Turn off to keep your system's acceleration (scaled by the sensitivity).",
            },
            leftButton: "Left button",
            rightButton: "Right button",
            smoke: "Smoke",
            highPrecision: {
                caption: "High precision mouse",
                description:
                    "Takes the pointer so Cursor sensitivity (and Raw input) apply. The game takes the pointer on your next click, in menus too, and draws its own cursor. Esc frees it (and pauses gameplay); click to take it back. Tablets and touch keep absolute positioning.",
                tooltip:
                    "Uses the browser's pointer lock, like lazer's relative mouse mode. In fullscreen, hold Esc to leave.",
            },
            confineMouse: {
                caption: "Confine mouse cursor to window",
                options: { never: "Never", duringGameplay: "During Gameplay", always: "Always" },
                description:
                    "Keeps the cursor inside the game (pointer lock), moving exactly like your system cursor. High precision mouse always confines it.",
            },
            mouseButtons: {
                caption: "Mouse buttons in gameplay",
                description: "Turn off to only hit with the keyboard.",
            },
            wheelVolume: "Mouse wheel changes volume in gameplay",
        },
        bindings: {
            sections: {
                global: "Global",
                audio: "Audio",
                songSelect: "Song Select",
                inGame: "In Game",
                replay: "Replay",
            } satisfies Record<BindingScope, string>,
            sectionTitle: (section: string) => `${section} key bindings`,
            resetAll: "Reset all key bindings",
            resetDone: "Key bindings were reset to their defaults.",
            slotTooltip: "Click to change, right-click to clear",
            pressKey: "press a key…",
            unbound: (binding: string, actions: readonly string[]) =>
                `${binding} was unbound from ${englishList.format(actions)}.`,
        },
        online: {
            browseWith: "Browse beatmaps with",
            downloadWith: "Download beatmaps with",
            coversNote: "Covers and audio previews always come from SayoBot.",
            editProfile: "Edit profile",
        },
        skin: {
            randomSkin: "<Random skin>",
            defaultSkin: "kosu (default)",
            current: {
                caption: "Current skin",
                description: "Menus and the cursor switch at once; a play in progress keeps its skin until it ends.",
            },
            loading: (name: string) => `Loading ${name}…`,
            imported: (name: string, author: string, date: string) => `${name} by ${author}, imported ${date}.`,
            builtIn: "kosu's built-in skin. Drop an .osk file anywhere, or import one below, to add a skin.",
            layoutEditor: "Skin layout editor",
            importSkin: "Import skin",
            exportSkin: "Export skin",
            exported: (name: string) => `Exported ${name}.`,
            exportFailed: (name: string, reason: string) => `Couldn't export ${name}: ${reason}`,
            deleteSkin: "Delete skin",
            deleteDialog: {
                title: "Delete skin?",
                text: (name: string) => `Are you sure you want to delete "${name}"? It is removed from this browser.`,
                confirm: "Yes. Totally. Delete it.",
            },
            deleted: (name: string) => `Deleted ${name}.`,
            deleteFailed: (name: string) => `Couldn't delete ${name}.`,
            resultsScreen: {
                caption: "Use the skin's results screen",
                description:
                    "Show osu!stable's ranking screen with the skin's panel, numbers and grades when the skin has one (ranking-panel). Otherwise the results look like osu!lazer's.",
            },
            skinInMenus: {
                caption: "Use skin in menus",
                description:
                    "Like osu!stable: the skin's cursor, interface sounds, menu background, menu glow colour and mod icons also apply outside gameplay.",
            },
            beatmapSkins: {
                caption: "Beatmap skins",
                description:
                    "Use the hit circles, numbers, slider and judgement images that a beatmap ships with. Its own hitsounds are under Audio → Beatmap hitsounds. Applies from the next play.",
            },
            beatmapColours: {
                caption: "Beatmap colours",
                description:
                    "Use the combo and slider colours that a beatmap defines instead of the skin's. Applies from the next play.",
            },
            menuCursorSize: "Menu cursor size",
            cursorSize: "Gameplay cursor size",
            autoCursorSize: "Adjust gameplay cursor size based on current beatmap",
            cursorTrail: "Show cursor trail",
            cursorRipples: "Show cursor ripples",
            cursorExpand: "Expand cursor when pressed",
            cursorRotation: "Rotate cursor when dragging",
            touchCursor: "Show gameplay cursor during touch input",
            systemCursor: {
                caption: "Use system cursor in menus",
                description:
                    "Menus show your operating system's cursor instead of the game's drawn one. Gameplay always draws the skin's cursor. With High precision mouse or confine \"Always\", menus then stay unlocked.",
                tooltip:
                    'The system ("hardware") cursor is drawn by the OS, so it never lags a frame behind the mouse, but it ignores the skin, Menu cursor size and Cursor sensitivity.',
            },
        },
        kosuSkin: {
            preset: {
                caption: "Preset",
                options: {
                    clean: "Clean (flat circles, no 300s)",
                    classic: "Classic (osu!-style, everything shown)",
                    neon: "Neon (glowing rings, dark sliders)",
                    minimal: "Minimal (outlines, no numbers)",
                    custom: "Custom",
                },
                description: "Sets every option below at once. Change any of them to make it your own.",
            },
            circles: {
                caption: "Hit circles",
                options: {
                    flat: "Flat (filled, white rim)",
                    ring: "Ring (coloured ring, see-through centre)",
                    outline: "Outline (white rim only)",
                    glossy: "Glossy (classic shading)",
                    neon: "Neon (glowing ring)",
                },
            },
            palette: {
                caption: "Combo colours",
                options: {
                    kosu: "kosu (pink, sky, lavender, yellow)",
                    classic: "osu! classic (orange, green, blue, red)",
                    pastel: "Pastel",
                    neon: "Neon",
                    mono: "Mono (white and grey)",
                    custom: "Custom",
                },
                description: "Beatmap colours (below) still win when a map has its own and that option is on.",
            },
            customColours: {
                caption: "Custom combo colours",
                description: "Up to eight hex colours, separated by commas.",
            },
            comboNumbers: "Combo numbers",
            numberSize: "Combo number size",
            approachWidth: "Approach circle thickness",
            sliderBody: {
                caption: "Slider body",
                options: {
                    combo: "Combo colour",
                    dark: "Dark",
                    gradient: "Gradient (osu! classic)",
                    hollow: "Hollow (see-through)",
                },
            },
            sliderBorder: {
                caption: "Slider border",
                options: { white: "White", combo: "Combo colour", accent: "Cursor colour" },
            },
            sliderBorderWidth: "Slider border width",
            followPoints: { caption: "Follow points", options: { dots: "Dots", arrows: "Arrows", off: "Off" } },
            judgements: {
                caption: "Judgements",
                options: {
                    numbers: "Numbers (100, 50, ✕)",
                    words: "Words (GREAT, OK, MEH, MISS)",
                    minimal: "Minimal (small dots, ✕ for misses)",
                },
            },
            show300: "Show 300s",
            hitLighting: "Hit lighting",
            cursor: { caption: "Cursor", options: { dot: "Dot", ring: "Ring", classic: "Classic (glowing)" } },
            cursorColour: {
                caption: "Cursor colour",
                description: "Also the health bar's colour.",
                colours: {
                    pink: "Pink",
                    white: "White",
                    sky: "Sky",
                    yellow: "Yellow",
                    lavender: "Lavender",
                    lime: "Lime",
                    red: "Red",
                } satisfies Record<CursorColourName, string>,
            },
            trail: { caption: "Cursor trail", options: { short: "Short", long: "Long", off: "Off" } },
            export: {
                caption: "Export kosu skin",
                description: "Download the skin as it looks now as an .osk, to play it in osu! or edit it.",
                done: "Exported the kosu skin. Its images and skin.ini work in osu! too.",
                failed: "Couldn't export the kosu skin.",
            },
        },
        maintenance: {
            stats: (sets: number, difficulties: number, size: string, scores: number) =>
                `${counted(sets, "beatmap set", "beatmap sets")} (${counted(difficulties, "difficulty", "difficulties")}, ${size}) and ${counted(scores, "local score", "local scores")}.`,
            importBeatmaps: "Import beatmaps (.osz)",
            deleteAll: "Delete all beatmaps",
            alreadyEmpty: "Your library is already empty.",
            deleteAllDialog: {
                title: "Delete all beatmaps?",
                text: (sets: number) =>
                    `This removes all ${counted(sets, "beatmap set", "beatmap sets")} stored in this browser. Scores are kept.`,
                confirm: "Delete everything",
            },
            deleting: (sets: number) => `Deleting ${counted(sets, "beatmap set", "beatmap sets")}…`,
            deleted: (sets: number) => `Deleted ${counted(sets, "beatmap set", "beatmap sets")}.`,
            deletedSome: (deleted: number, total: number) =>
                `Deleted ${englishNumbers.format(deleted)} of ${counted(total, "beatmap set", "beatmap sets")}; the rest could not be removed.`,
            clearScores: "Clear all scores",
            clearDialog: {
                title: "Clear all scores?",
                text: "Every local score and play history entry will be permanently removed.",
                confirm: "Clear scores",
            },
            clearFailed: "Could not clear scores.",
            cleared: "All scores cleared.",
            resetSettings: "Reset all settings",
            resetDialog: {
                title: "Reset all settings?",
                text: "Every setting returns to its default value. Your beatmaps and scores are not affected.",
                confirm: "Reset settings",
            },
            resetDone: "Settings reset to defaults.",
        },
    },
    /**
     * The player loader's settings panel, the beatmap offset control and the
     * replay settings panel. Rows that repeat a settings row (beatmap skins,
     * kiai flashes, beatmap hitsounds) read the settings keys instead.
     */
    player: {
        visualSettings: "Visual settings",
        audioSettings: "Audio settings",
        inputSettings: "Input settings",
        storyboard: "Storyboard",
        backgroundVideo: "Background video",
        disableMouseButtons: "Disable mouse buttons",
        offset: {
            caption: "Beatmap offset",
            tooltip: "This difficulty only. Positive values delay hit timing (hit objects appear later).",
            previousPlay: "Previous play:",
            calibrate: "Calibrate using last play",
            onTime: "right on time",
            late: (milliseconds: string) => `${milliseconds} ms late`,
            early: (milliseconds: string) => `${milliseconds} ms early`,
        },
        replay: {
            seekBack: (seconds: number) => `Seek back ${seconds}s`,
            seekForward: (seconds: number) => `Seek forward ${seconds}s`,
            pauseResume: "Pause / resume",
            pause: "Pause",
            resume: "Resume",
            playback: "Playback",
            playbackSpeed: "Playback speed",
            visibility: "Visibility",
            showHud: "Show HUD",
            showLeaderboard: "Show leaderboard",
            cursorTrail: "Cursor trail",
            hide: (keys: string) => `Hide (${keys})`,
            open: (keys: string) => `Replay settings (${keys})`,
        },
    },
    /** Number settings that several panels show (settings, the player loader, replay settings). */
    sliders: { backgroundDim: "Background dim", backgroundBlur: "Background blur", audioOffset: "Audio offset" },
    /** lazer's global action names, as the key binding rows list them. */
    actions: {
        back: "Back",
        select: "Select",
        up: "Select previous",
        down: "Select next",
        left: "Select previous group",
        right: "Select next group",
        pageUp: "Page up",
        pageDown: "Page down",
        home: "First item",
        end: "Last item",
        toggleSettings: "Toggle settings",
        toggleNotifications: "Toggle notifications",
        toggleBeatmapListing: "Toggle beatmap listing",
        toggleNowPlaying: "Toggle now playing overlay",
        toggleSkinEditor: "Toggle skin editor",
        toggleFps: "Toggle FPS counter",
        screenshot: "Take screenshot",
        fullscreen: "Toggle fullscreen",
        deleteItem: "Delete selected",
        volumeUp: "Increase volume",
        volumeDown: "Decrease volume",
        toggleMute: "Toggle mute",
        musicPlay: "Play / pause",
        musicNext: "Next track",
        musicPrev: "Previous track",
        toggleMods: "Toggle mod select",
        random: "Next random",
        randomRewind: "Previous random",
        toggleBeatmapOptions: "Toggle beatmap options",
        deselectAllMods: "Deselect all mods",
        skip: "Skip cutscene",
        quickRetry: "Quick retry (hold)",
        quickExit: "Quick exit (hold)",
        pauseGameplay: "Pause gameplay",
        toggleInGameInterface: "Toggle in-game interface",
        toggleInGameLeaderboard: "Toggle in-game leaderboard",
        increaseOffset: "Increase offset",
        decreaseOffset: "Decrease offset",
        togglePauseReplay: "Pause / resume replay",
        seekReplayBackward: "Seek replay backward",
        seekReplayForward: "Seek replay forward",
        toggleReplaySettings: "Toggle replay settings",
    } satisfies Record<Action, string>,
} as const;
