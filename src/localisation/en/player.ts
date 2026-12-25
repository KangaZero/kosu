/**
 * The player loader's settings panel, the beatmap offset control and the
 * replay settings panel. Rows that repeat a settings row (beatmap skins,
 * kiai flashes, beatmap hitsounds) read the settings keys instead.
 */
export const player = {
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
} as const;
