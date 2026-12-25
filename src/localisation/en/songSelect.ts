import { counted } from "@/localisation/en/grammar";

/** What a beatmap set or difficulty is called in a sentence: "Artist - Title", plus "[Version]" for a difficulty. */
export interface BeatmapName {
    readonly artist: string;
    readonly title: string;
}

export interface DifficultyName extends BeatmapName {
    readonly version: string;
}

/** A difficulty's one-line stats in the details card, each value already formatted. */
export interface DifficultyStats {
    readonly length: string;
    readonly bpm: string;
    readonly cs: number;
    readonly ar: number;
    readonly od: number;
    readonly hp: number;
    readonly objects: number;
}

export const songSelect = {
    footer: {
        mods: "mods",
        random: "random",
        /** lazer's random button while Shift is held. */
        rewind: "rewind",
        options: "options",
    },
    /** lazer's BeatmapOptionsOverlay: each button's two lines. */
    options: {
        deleteSet: { first: "Delete", second: "this beatmap set" },
        clearScores: { first: "Clear", second: "local scores" },
        importFiles: { first: "Import", second: ".osz files" },
        browseListing: { first: "Browse", second: "beatmap listing" },
        skinLayout: { first: "Skin layout", second: "edit the HUD" },
    },
    noMatches: {
        title: "No matching beatmaps",
        search: "Try a different search, or press Esc to clear it.",
        collection: "Nothing in this collection matches. Add beatmaps from their right-click menu.",
    },
    emptyLibrary: {
        title: "Your library is empty",
        body: "Download beatmaps from the online listing,\nor import .osz files you already have.",
        browse: "Browse beatmaps",
        importFiles: "Import .osz",
        hint: "Tip: drag and drop .osz files anywhere onto this window to import them.",
    },
    filter: {
        searchPlaceholder: "type to search",
        sortBy: "sort by",
        sorts: {
            title: "Title",
            artist: "Artist",
            creator: "Author",
            difficulty: "Difficulty",
            length: "Length",
            bpm: "BPM",
            dateAdded: "Date Added",
            lastPlayed: "Last Played",
        },
        allBeatmaps: "All beatmaps",
        manageCollections: "Manage collections…",
        matches: (count: number) => counted(count, "match", "matches"),
        beatmaps: (count: number) => counted(count, "beatmap", "beatmaps"),
    },
    /** "mapped by …" under a difficulty's name (wedge and carousel panels). */
    mappedBy: (creator: string) => `mapped by ${creator}`,
    /** The carousel badge on a set with a video. */
    videoBadge: "VIDEO",
    /** lazer's carousel panel context menus. */
    menu: {
        play: "Play",
        expand: "Expand",
        details: "Details",
        copyLink: "Copy link",
        collections: "Collections",
        newCollection: "New collection…",
        manage: "Manage…",
        restoreAllHidden: "Restore all hidden",
        deleteSet: "Delete…",
        clearAllLocalScores: "Clear all local scores",
        deleteDifficulty: "Delete difficulty…",
    },
    confirm: {
        deleteIt: "Yes, delete it",
        keepIt: "No, keep it",
        clearThem: "Yes, clear them",
        keepThem: "No, keep them",
    },
    deleteScore: {
        title: "Delete this score?",
        text: (player: string, accuracy: string, title: string, version: string) =>
            `${player}'s ${accuracy} play on ${title} [${version}] will be deleted, along with its replay.`,
    },
    deleteSet: {
        title: "Delete this beatmap set?",
        text: (beatmap: BeatmapName) =>
            `${beatmap.artist} - ${beatmap.title} and all of its difficulties will be removed from your library.`,
        deleted: (beatmap: BeatmapName) => `Deleted ${beatmap.artist} - ${beatmap.title}`,
        failed: "Could not delete the beatmap set.",
    },
    clearScores: {
        none: (version: string) => `There are no local scores on ${version}.`,
        title: "Clear all local scores?",
        text: (count: number, beatmap: DifficultyName) =>
            `All ${counted(count, "local score", "local scores")} on ${beatmap.artist} - ${beatmap.title} [${beatmap.version}] will be deleted.`,
        cleared: (count: number, version: string) =>
            `Cleared ${counted(count, "local score", "local scores")} on ${version}`,
    },
    deleteDifficulty: {
        title: "Delete this difficulty?",
        text: (beatmap: DifficultyName) =>
            `${beatmap.artist} - ${beatmap.title} [${beatmap.version}] will be removed from your library. "Restore all hidden" in the set's menu brings it back.`,
        deleted: (beatmap: DifficultyName) => `Deleted ${beatmap.version} from ${beatmap.artist} - ${beatmap.title}`,
        failed: "Could not delete the difficulty.",
        restored: (count: number, beatmap: BeatmapName) =>
            `Restored ${counted(count, "difficulty", "difficulties")} of ${beatmap.artist} - ${beatmap.title}`,
    },
    copyLink: {
        copied: "Link copied to clipboard.",
        failed: "Could not copy the link.",
    },
    exportReplay: {
        /** `reason`: why it failed, from the browser or {@link songSelect.exportReplay.noReplay}. */
        failed: (reason: string) => `Couldn't export the replay: ${reason}`,
        noReplay: "this score has no replay",
    },
    leaderboard: {
        tab: "Local Ranking",
        emptyTitle: "No scores yet",
        emptyBody: "Play this difficulty to set the first score!",
        count: (count: number) => counted(count, "score", "scores"),
        failed: "failed",
        watchReplay: "Watch replay",
        useTheseMods: "Use these mods",
        exportReplay: "Export replay (.osr)",
        delete: "Delete",
    },
    collections: {
        title: "Manage collections",
        empty: "No collections yet. Name one below to create it.",
        newPlaceholder: "Create a new collection",
        items: (count: number) => counted(count, "item", "items"),
        deleteTitle: "Confirm deletion of",
        deleteText: (name: string, count: number) => `${name} (${counted(count, "beatmap", "beatmaps")})`,
        added: (what: string, collection: string) => `Added ${what} to "${collection}"`,
    },
    /** The local beatmap info card (sets without an online id). */
    details: {
        mappedBy: "Mapped by",
        source: "Source",
        tags: "Tags",
        added: "Added",
        lastPlayed: "Last played",
        size: "Size",
        deleted: "Deleted",
        deletedCount: (count: number) => `${counted(count, "difficulty", "difficulties")} (restorable)`,
        stats: (stats: DifficultyStats) =>
            `${stats.length} · ${stats.bpm} BPM · CS ${stats.cs} AR ${stats.ar} OD ${stats.od} HP ${stats.hp} · ${counted(stats.objects, "object", "objects")}`,
    },
} as const;
