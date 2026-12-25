import type { Action } from "@/input/bindings";

/** A function from an action to its key labels (`KeyedText`'s argument). */
type Keys = (action: Action) => string;

export const menu = {
    intro: {
        tapToStart: "tap to start",
        clickToStart: "click anywhere to start",
        welcome: "welcome",
        /** Coming back from the main menu's Exit (lazer's "see you next time"). */
        farewell: "see you next time!",
        disclaimer:
            "kosu is an unofficial, open-source osu!standard client that runs entirely in your browser.\nosu! is a trademark of ppy Pty Ltd. Beatmaps are provided by community mirrors.",
        tip: (tip: string) => `Tip: ${tip}`,
        /** Tips name the current keys (they can be rebound); one shows at random. */
        tips: {
            settings: (keys: Keys) => `Press ${keys("toggleSettings")} anywhere to open settings.`,
            beatmapListing: (keys: Keys) => `Press ${keys("toggleBeatmapListing")} to browse and download beatmaps.`,
            dragAndDrop: () => "Drag and drop .osz files anywhere to import them.",
            mods: (keys: Keys) =>
                `Press ${keys("toggleMods")} in song select to choose mods, ${keys("random")} for a random beatmap.`,
            volume: () => "Alt + mouse wheel adjusts the volume from anywhere.",
            quickRetry: (keys: Keys) => `Hold ${keys("quickRetry")} during gameplay to quickly retry.`,
            renderer: () => "Try the WebGPU renderer in Settings → Graphics.",
            skip: (keys: Keys) => `${keys("skip")} skips long intros during gameplay.`,
            search: () => "Type anywhere in song select to search your beatmaps.",
        },
    },
    buttons: {
        solo: "solo",
        import: "import",
        play: "play",
        browse: "browse",
        exit: "exit",
        settings: "settings",
        back: "back",
    },
} as const;
