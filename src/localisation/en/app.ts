import type { PictureKind } from "@/app/Profile";
import type { BeatmapFileProblem } from "@/beatmap/Library";
import { counted } from "@/localisation/en/grammar";

export const app = {
    /** The game canvas's accessible name. */
    canvasLabel: "kosu game",
    /** The only text drawn outside the canvas: no renderer could start. */
    bootFailed: (detail: string) =>
        `kosu could not start: your browser or device does not support WebGL or WebGPU. (${detail})`,
    /** The shared back button's caption. */
    back: "back",
    toolbar: {
        settings: "settings",
        home: "home",
        beatmapListing: "beatmap listing",
        nowPlaying: "now playing",
        notifications: "notifications",
        user: "your profile and users",
        /** The clock's second line: how long kosu has been open. */
        running: (time: string) => `running ${time}`,
    },
    volume: {
        effects: "EFFECTS",
        master: "MASTER",
        music: "MUSIC",
        toggleMute: "toggle mute",
    },
    nowPlaying: {
        previous: "previous track",
        next: "next track",
        nothingToPlay: "nothing to play",
        nothingToPlayHint: "import or download some beatmaps",
    },
    notifications: {
        title: "notifications",
        runningTasks: "running tasks",
        cancelAll: "cancel all",
        clearAll: "clear all",
        empty: "no notifications",
        /** A running task's close button. */
        cancel: "cancel",
    },
    dialog: {
        cancel: "Cancel",
    },
    /** How long ago: compact ("5m") on its own, and as a phrase ("5m ago"). */
    time: {
        now: "now",
        justNow: "just now",
        ago: (age: string) => `${age} ago`,
        minutes: (count: number) => `${count}m`,
        hours: (count: number) => `${count}h`,
        days: (count: number) => `${count}d`,
        months: (count: number) => `${count}mo`,
        years: (count: number) => `${count}y`,
    },
    notices: {
        webGpuFallback: "WebGPU is not available in this browser, so WebGL is being used instead.",
        updatedInAnotherTab: "kosu was updated in another tab. Reload this page to keep saving.",
        storageTemporary: "This browser isn't letting kosu save, so changes last only until this tab closes.",
        loadingGame: "Loading the game…",
        partFailedToLoad: "Part of kosu failed to load. Check your connection and try again.",
        skinEditorUnavailable: "The skin editor opens from the menus and song select, not during gameplay.",
        replayUnreadable: "This score's replay could not be read.",
        noReplay: "This score has no replay.",
        fullscreenUnavailable: "Fullscreen is not available.",
        screenshotSaved: "Screenshot saved.",
        screenshotFailed: "Screenshot failed.",
        /** `otherUser` is the owner's name, or null for the player's own picture. */
        pictureUnreadable: (kind: PictureKind, otherUser: string | null) =>
            `${otherUser === null ? "Your" : `${otherUser}'s`} ${kind === "avatar" ? "profile picture" : "banner"} couldn't be loaded. Upload it again from Edit profile.`,
    },
    audio: {
        clockGlitch: (details: string) =>
            `Audio clock glitch detected (${details}). If the game misbehaves, please report this.`,
        pitchFallback: "Pitch-preserving speed is unavailable in this browser; DT/HT audio will change pitch.",
    },
    import: {
        nothingToImport: "Drop .osz beatmaps or .osk skins to import them.",
        importing: (count: number) => `Importing ${counted(count, "beatmap", "beatmaps")}…`,
        importedSet: (artist: string, title: string) => `Imported ${artist} - ${title}`,
        importedSets: (count: number) => `Imported ${counted(count, "beatmap", "beatmaps")}`,
        failed: "Import failed.",
        /** One file that didn't import, and why. */
        fileFailed: (fileName: string, reason: string) => `${fileName}: ${reason}`,
        notOsz: "Not an .osz file",
        problems: {
            notArchive: "Not a valid .osz archive",
            noOsuFiles: "No .osu files in archive",
            noStandardDifficulties: "No osu!standard difficulties",
            filesMissing: "Beatmap files are missing; re-import or re-download this set",
        } satisfies Record<BeatmapFileProblem, string>,
    },
    download: {
        title: "Downloading",
        /** `error` is the mirror's reason, or null when there is none. */
        failed: (title: string, error: string | null) => `Download failed: ${title}${error ? ` (${error})` : ""}`,
        cancelled: (title: string) => `Cancelled: ${title}`,
        importing: (title: string) => `Importing ${title}…`,
        downloaded: (artist: string, title: string) => `Downloaded ${artist} - ${title}`,
        importFailed: (title: string) => `Import failed: ${title}`,
    },
} as const;
