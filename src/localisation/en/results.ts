import { elementAt } from "@/core/typeHelpers";

/** Month abbreviations in the results screen's date ("5 Mar 2026 14:03"). */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
/** Hours and minutes are written with two digits ("09:05"). */
const CLOCK_DIGITS = 2;

const twoDigits = (value: number): string => String(value).padStart(CLOCK_DIGITS, "0");

/** The results screen: kosu's score panel and statistics, and the osu!stable ranking screen. */
export const results = {
    retry: "Retry",
    watchReplay: "Watch replay",
    /** Stands in for a beatmap with no creator. */
    unknownMapper: "unknown",
    /** When a score was set (a Unix time in ms), in the browser's time zone: "5 Mar 2026 14:03". */
    dateTime: (timestamp: number) => {
        const date = new Date(timestamp);
        return `${date.getDate()} ${elementAt(MONTHS, date.getMonth())} ${date.getFullYear()} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
    },
    panel: {
        mappedBy: (creator: string) => `mapped by ${creator}`,
        playedBy: (player: string) => `played by ${player}`,
        failed: "FAILED",
        accuracy: "ACCURACY",
        maxCombo: "MAX COMBO",
        perfect: "PERFECT",
        sliderTicks: "SLIDER TICKS",
        sliderEnds: "SLIDER ENDS",
        unstableRate: "UNSTABLE RATE",
    },
    statistics: {
        hitTiming: "Hit timing distribution",
        /** `signedMs`: the mean hit error as "+1.2"; `tendency`: onTime / early / late. */
        averageError: (signedMs: string, tendency: string) => `${signedMs}ms average (${tendency})`,
        noTimedHits: "no timed hits",
        onTime: "on time",
        early: "early",
        late: "late",
        earlyLateCounts: (early: number, late: number) => `${early} early · ${late} late`,
        health: "Health",
        length: "LENGTH",
        mapCombo: "MAP COMBO",
        hits: "HITS",
    },
    /** osu!stable's ranking screen. */
    legacy: {
        beatmapBy: (creator: string) => `Beatmap by ${creator}`,
        playedBy: (player: string, date: string) => `Played by ${player} on ${date}.`,
    },
} as const;
