import { counted } from "@/localisation/en/grammar";
import type { RankStatusName } from "@/online/rankStatus";

/**
 * The beatmap listing (lazer's BeatmapListingOverlay and its cards and
 * details panel), the online errors it shows, and the local rankings
 * overlay. Ranked-status names keep osu!'s English, as lazer's own
 * translations do.
 */
export const listing = {
    title: "beatmap listing",
    searchPlaceholder: "type in keywords or a beatmap set id…",
    tabs: {
        latest: "latest",
        popular: "popular",
        random: "random",
        favourites: "favourites",
        search: "search results",
    },
    filters: {
        status: "Status",
        genre: "Genre",
        language: "Language",
        /** Shown in place of the genre and language rows on the tabs they don't apply to. */
        favouritesHint: "Your favourites are kept in this browser. Use the heart on any beatmap to add it here.",
        genreHint: "Genre and language filters apply to latest, popular and random.",
    },
    statuses: {
        any: "Any",
        ranked: "Ranked",
        loved: "Loved",
        qualified: "Qualified",
        pending: "Pending",
        graveyard: "Graveyard",
    },
    genres: {
        any: "Any",
        videoGame: "Video Game",
        anime: "Anime",
        rock: "Rock",
        pop: "Pop",
        novelty: "Novelty",
        electronic: "Electronic",
        other: "Other",
    },
    languages: {
        any: "Any",
        english: "English",
        japanese: "Japanese",
        chinese: "Chinese",
        korean: "Korean",
        french: "French",
        german: "German",
        instrumental: "Instrumental",
        other: "Other",
    },
    /** The footer's empty states: a headline and a hint below it. */
    empty: {
        searchPrompt: "search for beatmaps",
        searchPromptDetail: "type a title, artist, mapper or a beatmap set id",
        noFavourites: "no favourites yet",
        noFavouritesDetail: "tap the heart on any beatmap to keep it here",
        nothingFound: "... nope, nothing found.",
        nothingFoundDetail: "try other keywords or filters",
    },
    footer: {
        loadFailed: "couldn't load beatmaps",
        /** `reason` is the mirror's error. */
        loadFailedDetail: (reason: string) =>
            `${reason} — the mirror may be down; try again or switch mirrors in settings.`,
        retry: "Retry",
    },
    /** Mirror errors kosu itself words; the browser's own network errors pass through as they are. */
    errors: {
        invalidJson: "Mirror returned invalid JSON",
        notFound: "Beatmap not found on this mirror",
        errorDocument: "Mirror returned an error instead of the beatmap",
        notArchive: "Download is not a valid .osz archive",
    },
    /** Set text when the mirror or the library leaves a field empty. */
    set: {
        placeholderTitle: (setId: number) => `beatmap set #${setId}`,
        unknownTitle: "unknown title",
        unknownArtist: "unknown artist",
        unknownMapper: "unknown",
        byArtist: (artist: string) => `by ${artist}`,
        /** The card's caption before the mapper's name, which is drawn bolder beside it. */
        mappedBy: "mapped by",
        mappedByName: (mapper: string) => `mapped by ${mapper}`,
        noCover: "NO COVER",
    },
    actions: {
        favourite: "favourite",
        unfavourite: "unfavourite",
        download: "download",
        downloading: "downloading…",
        downloadingPercent: (percent: number) => `downloading ${percent}%`,
        queued: "queued…",
        importing: "importing…",
        goToBeatmap: "go to beatmap",
        play: "play",
        playDifficulty: "play this difficulty",
        preview: "preview",
        stopPreview: "stop preview",
    },
    details: {
        difficulties: "DIFFICULTIES",
        loadDifficultiesFailed: "couldn't load difficulties (click to retry)",
        noStandardDifficulties: "no osu!standard difficulties",
        /** `time` is already formatted (m:ss). */
        length: (time: string) => `length ${time}`,
        difficultyCount: (count: number) => counted(count, "difficulty", "difficulties"),
    },
    /** The ranked-status pill (lazer's BeatmapSetOnlineStatusPill), by status. */
    statusPill: {
        loved: "LOVED",
        qualified: "QUALIFIED",
        approved: "APPROVED",
        ranked: "RANKED",
        pending: "PENDING",
        wip: "WIP",
        graveyard: "GRAVEYARD",
        unknown: "UNKNOWN",
    } satisfies Record<RankStatusName, string>,
    /** Local rankings (lazer's RankingsOverlay performance table over this browser's users). */
    rankings: {
        title: "Local rankings",
        subtitle: "Everyone who plays on this browser, from their scores here",
        loading: "Working out the rankings…",
        failed: "The rankings couldn't be worked out. Close this and try again.",
        sorts: {
            performance: "Performance",
            rankedScore: "Ranked score",
            accuracy: "Accuracy",
            playTime: "Play time",
        },
        columns: {
            user: "User",
            accuracy: "Accuracy",
            playCount: "Play count",
            playTime: "Play time",
        },
    },
} as const;
