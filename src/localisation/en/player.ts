/** The beatmap offset control's caption, which the in-game offset toast repeats. */
const OFFSET_CAPTION = "Beatmap offset";

/**
 * Gameplay: the player loader and its settings panel, the beatmap offset
 * control, the pause and fail menus, the skip and hold-for-menu buttons, the
 * HUD's text, and the replay viewer. Rows that repeat a settings row (beatmap
 * skins, kiai flashes, beatmap hitsounds) read the settings keys instead.
 */
export const player = {
    visualSettings: "Visual settings",
    audioSettings: "Audio settings",
    inputSettings: "Input settings",
    storyboard: "Storyboard",
    backgroundVideo: "Background video",
    disableMouseButtons: "Disable mouse buttons",
    offset: {
        caption: OFFSET_CAPTION,
        tooltip: "This difficulty only. Positive values delay hit timing (hit objects appear later).",
        previousPlay: "Previous play:",
        calibrate: "Calibrate using last play",
        onTime: "right on time",
        late: (milliseconds: string) => `${milliseconds} ms late`,
        early: (milliseconds: string) => `${milliseconds} ms early`,
        /** The toast after an in-game offset key press: the new offset, as "+3.5 ms". */
        adjusted: (offset: string) => `${OFFSET_CAPTION}: ${offset}`,
        adjustRefused: "Offset can only be adjusted before the first object, in breaks or while paused",
    },
    loader: {
        source: "Source",
        mapper: "Mapper",
        /** `previousOffset` / `newOffset`: offsets as "+12 ms". */
        audioSyncMigrated: (previousOffset: string, newOffset: string) =>
            `Audio sync was fixed: 0 ms offset now suits most setups. Your audio offset moved from ${previousOffset} to ${newOffset} so your timing feels the same; set it to 0 ms if you only changed it because hits felt off.`,
        /** `beatmap`: "Title [Difficulty]"; `reason`: the error's message. */
        loadFailed: (beatmap: string, reason: string) => `Couldn't load ${beatmap}: ${reason}`,
        startFailed: (title: string, reason: string) => `Couldn't start ${title}: ${reason}`,
    },
    /** lazer's GameplayMenuOverlay (pause and fail menus). */
    menu: {
        pausedTitle: "paused",
        pausedDescription: "you're not going to do what i think you're going to do, are ya?",
        failedTitle: "failed",
        failedDescription: "you're dead, try again?",
        continue: "Continue",
        retry: "Retry",
        quit: "Quit",
        /** Info lines: the caption, then the bold value beside it. */
        retryCount: "Retry count: ",
        songProgress: "Song progress: ",
        accuracy: "Accuracy: ",
    },
    holdForMenu: "hold for menu",
    skip: "Skip",
    resumePrompt: "Click the ringed cursor to resume",
    scoreSaveFailed: "Your score could not be saved.",
    /** `mode`: the HUD visibility setting's option name. */
    hudVisibility: (mode: string) => `HUD visibility: ${mode}`,
    gameplayLeaderboard: (enabled: boolean) => `Gameplay leaderboard: ${enabled ? "enabled" : "disabled"}`,
    breakInfo: {
        accuracy: "accuracy",
        rank: "rank",
    },
    beatmapInfo: {
        mappedBy: (version: string, creator: string) => `[${version}] mapped by ${creator}`,
        noMods: "No mods",
    },
    replay: {
        tag: "REPLAY",
        /** `beatmap`: "Artist - Title [Difficulty]". */
        watching: (player: string, beatmap: string) => `Watching ${player} play ${beatmap}`,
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
} as const;
