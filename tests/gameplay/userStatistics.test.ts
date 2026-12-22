import { describe, expect, it } from "vitest";
import {
    classicScore,
    countedPlays,
    gradeCounts,
    hitsPerPlay,
    maximumCombo,
    monthlyPlayCounts,
    mostPlayed,
    performanceRanking,
    rankedScore,
    recentPlays,
    scoresWithoutPerformance,
    totalHits,
    totalPerformance,
    totalPlayTimeMs,
    totalScore,
    userStatisticsOf,
} from "@/gameplay/userStatistics";
import type { PlayEntry } from "@/storage/PlayLog";
import type { ScoreRecord } from "@/storage/ScoreStore";

const KANGA = "00000000-0000-4000-8000-000000000001";
const START = 1_800_000_000_000;
const SECOND = 1_000;

function play(overrides: Partial<PlayEntry> = {}): PlayEntry {
    return {
        userId: KANGA,
        beatmapKey: "bid:1",
        title: "Blue Zenith",
        artist: "xi",
        version: "FOUR DIMENSIONS",
        date: START,
        outcome: "passed",
        playTimeMs: 60_000,
        score: 800_000,
        accuracy: 0.95,
        count300: 90,
        count100: 8,
        count50: 2,
        countMiss: 0,
        maxCombo: 100,
        judgedObjects: 100,
        totalObjects: 100,
        mods: [],
        ...overrides,
    };
}

function score(overrides: Partial<ScoreRecord> = {}): ScoreRecord {
    return {
        beatmapKey: "bid:7",
        beatmapId: 7,
        setId: 3,
        title: "Yoru ni Kakeru",
        artist: "YOASOBI",
        version: "Insane",
        creator: "mapper",
        mods: [],
        score: 950_000,
        accuracy: 0.98,
        maxCombo: 700,
        count300: 690,
        count100: 8,
        count50: 1,
        countMiss: 1,
        grade: "S",
        passed: true,
        date: START,
        player: "Kanga",
        userId: KANGA,
        ...overrides,
    };
}

describe("classicScore: lazer's convertStandardisedToClassic (osu!)", () => {
    it("scales a perfect play by objectCount² × 32.57 + 100,000", () => {
        expect(classicScore(1_000_000, 1_000)).toBe(32_670_000);
        expect(classicScore(500_000, 0)).toBe(50_000);
    });

    it("rounds ties to even, like C#'s Math.Round", () => {
        expect(classicScore(5, 0)).toBe(0);
        expect(classicScore(15, 0)).toBe(2);
    });
});

describe("countedPlays: PlayCountProcessor's validity and anti-spam rules", () => {
    it("skips a failed attempt under 8 s, but not a passed one", () => {
        const plays = [
            play({ outcome: "failed", playTimeMs: 7_000 }),
            play({ outcome: "passed", playTimeMs: 7_000, date: START + SECOND }),
        ];
        expect(countedPlays(plays)).toEqual([plays[1]]);
    });

    it("skips an attempt scoring under 5,000 or judging too few objects", () => {
        const plays = [
            play({ score: 4_999 }),
            play({ judgedObjects: 19, totalObjects: 1_000, date: START + SECOND }),
            play({ judgedObjects: 9, totalObjects: 100, date: START + 2 * SECOND }),
            play({ judgedObjects: 20, totalObjects: 1_000, date: START + 3 * SECOND }),
        ];
        expect(countedPlays(plays)).toEqual([plays[3]]);
    });

    it("drops the 13th play inside 120 s, and counts again once the window passes", () => {
        const burst = Array.from({ length: 13 }, (_, index) => play({ date: START + index * SECOND }));
        const later = play({ date: START + 121 * SECOND });
        const counted = countedPlays([later, ...burst]);
        expect(counted).toHaveLength(13);
        expect(counted).not.toContain(burst[12]);
        expect(counted.at(-1)).toBe(later);
    });
});

describe("totals over every attempt", () => {
    it("sums classic score, hits (not misses) and play time", () => {
        const plays = [play(), play({ outcome: "failed", score: 400_000, countMiss: 5, playTimeMs: 20_000 })];
        expect(totalScore(plays)).toBe(classicScore(800_000, 100) + classicScore(400_000, 100));
        expect(totalHits(plays)).toBe(200);
        expect(totalPlayTimeMs(plays)).toBe(80_000);
    });

    it("gives osu-web's hits per play", () => {
        expect(hitsPerPlay(72_484_223, 246_487)).toBe(294);
        expect(hitsPerPlay(10, 0)).toBe(0);
    });
});

describe("best passed scores", () => {
    it("takes the highest combo of a passed score without an Automation mod", () => {
        const scores = [
            score({ maxCombo: 500 }),
            score({ maxCombo: 2_000, mods: ["RX"] }),
            score({ maxCombo: 900, passed: false }),
        ];
        expect(maximumCombo(scores)).toBe(500);
    });

    it("counts grades and ranked score from each map's best passed score", () => {
        const scores = [
            score({ beatmapKey: "bid:1", score: 950_000, grade: "S" }),
            score({ beatmapKey: "bid:1", score: 800_000, grade: "A" }),
            score({ beatmapKey: "bid:2", score: 990_000, grade: "XH" }),
            score({ beatmapKey: "bid:3", score: 999_000, grade: "X", passed: false }),
        ];
        expect(gradeCounts(scores)).toEqual({ XH: 1, X: 0, SH: 0, S: 1, A: 0 });
        expect(rankedScore(scores)).toBe(classicScore(950_000, 700) + classicScore(990_000, 700));
    });

    it("leaves Automation scores out of the grade counts", () => {
        expect(gradeCounts([score({ mods: ["AP"], grade: "X" })])).toEqual({ XH: 0, X: 0, SH: 0, S: 0, A: 0 });
    });
});

/** Total pp and accuracy straight from scores. */
const totalOf = (scores: ScoreRecord[]) => totalPerformance(performanceRanking(scores));

describe("performanceRanking: the scores local pp is made of", () => {
    it("keeps each map's best, highest pp first, weighted 0.95 per place", () => {
        const ranking = performanceRanking([
            score({ beatmapKey: "bid:1", pp: 90 }),
            score({ beatmapKey: "bid:2", pp: 50 }),
            score({ beatmapKey: "bid:1", pp: 100 }),
        ]);
        expect(ranking.best.map(({ score: best, weight }) => [best.beatmapKey, best.pp, weight])).toEqual([
            ["bid:1", 100, 1],
            ["bid:2", 50, 0.95],
        ]);
        expect(ranking.rankedCount).toBe(3);
    });

    it("counts passed scores saved without pp", () => {
        expect(scoresWithoutPerformance([score(), score({ pp: 10 }), score({ passed: false })])).toBe(1);
    });
});

describe("totalPerformance: lazer's weighted pp and accuracy", () => {
    it("gives a single 100pp score 102.083pp (the bonus for one score)", () => {
        const total = totalOf([score({ pp: 100, accuracy: 0.98 })]);
        expect(total.pp).toBeCloseTo(102.083, 3);
        expect(total.accuracy).toBeCloseTo(98, 6);
    });

    it("weights the second map's best by 0.95 and ignores a worse score on the same map", () => {
        const total = totalOf([
            score({ beatmapKey: "bid:1", pp: 100 }),
            score({ beatmapKey: "bid:1", pp: 90 }),
            score({ beatmapKey: "bid:2", pp: 50 }),
        ]);
        const bonus = (417 - 1 / 3) * (1 - 0.995 ** 3);
        expect(total.pp).toBeCloseTo(100 + 50 * 0.95 + bonus, 6);
    });

    it("leaves out unranked mods and rate mods at a custom speed", () => {
        const total = totalOf([
            score({ beatmapKey: "bid:1", pp: 300, mods: ["RX"] }),
            score({ beatmapKey: "bid:2", pp: 300, mods: ["DT"], modSettings: { DT: { speedChange: 1.3 } } }),
            score({ beatmapKey: "bid:3", pp: 100, mods: ["DT"] }),
        ]);
        expect(total.pp).toBeCloseTo(102.083, 3);
    });

    it("is zero with no ranked scores", () => {
        expect(totalOf([score({ passed: false, pp: 100 })])).toEqual({ pp: 0, accuracy: 0 });
    });
});

describe("history", () => {
    it("counts plays per local month, oldest first", () => {
        const january = new Date(2027, 0, 15).getTime();
        const march = new Date(2027, 2, 2).getTime();
        expect(monthlyPlayCounts([play({ date: march }), play({ date: january }), play({ date: january })])).toEqual([
            { month: "2027-01", count: 2 },
            { month: "2027-03", count: 1 },
        ]);
    });

    it("ranks maps by play count", () => {
        const plays = [play({ beatmapKey: "bid:2", title: "Other" }), play(), play()];
        expect(mostPlayed(plays).map((entry) => [entry.beatmapKey, entry.count])).toEqual([
            ["bid:1", 2],
            ["bid:2", 1],
        ]);
    });

    it("lists the latest attempts first", () => {
        const plays = [play({ date: START }), play({ date: START + 2 * SECOND }), play({ date: START + SECOND })];
        expect(recentPlays(plays, 2).map((entry) => entry.date)).toEqual([START + 2 * SECOND, START + SECOND]);
    });
});

describe("userStatisticsOf: one user's profile numbers", () => {
    it("counts plays and hits per play from counted plays, total hits from every attempt", () => {
        const plays = [play(), play({ outcome: "failed", playTimeMs: 3_000, date: START + SECOND })];
        const snapshot = userStatisticsOf(KANGA, plays, [score({ pp: 100 })]);
        expect(snapshot).toMatchObject({ userId: KANGA, playCount: 1, totalHits: 200, hitsPerPlay: 200 });
        expect(snapshot.performance.pp).toBeCloseTo(102.083, 3);
        expect(snapshot.recentPlays).toHaveLength(2);
    });
});
