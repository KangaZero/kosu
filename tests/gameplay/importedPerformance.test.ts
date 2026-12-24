import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseOsu } from "@/beatmap/parser";
import { buildPlayableBeatmap, playableOptions } from "@/beatmap/processing";
import type { BeatmapData } from "@/beatmap/types";
import { LivePerformance, type LiveScoreStats } from "@/gameplay/hud/livePerformance";
import { ImportedPerformance } from "@/gameplay/importedPerformance";
import { sanitizeMods } from "@/gameplay/mods";
import type { GameplayMechanics } from "@/gameplay/scoring/mechanics";
import type { ScoreRecord } from "@/storage/ScoreStore";
import type { UserId } from "@/storage/users";
import { testScore } from "../storage/records";

const FIXTURE_DIRECTORY = join(__dirname, "..", "fixtures", "map1");
const osuFile = readdirSync(FIXTURE_DIRECTORY).find((name) => name.endsWith(".osu")) ?? "";
const data = parseOsu(readFileSync(join(FIXTURE_DIRECTORY, osuFile), "utf8"));

const KANGA: UserId = "00000000-0000-4000-8000-000000000001";
const MAP_KEY = "bid:1";
const FAKED_PP = 99_999;

/** A score on the fixture map (209 objects): combo broken, a few misses. */
function score(overrides: Partial<ScoreRecord> = {}): ScoreRecord {
    return testScore(KANGA, {
        beatmapKey: MAP_KEY,
        count300: 190,
        count100: 12,
        count50: 2,
        countMiss: 5,
        maxCombo: 150,
        accuracy: 0.93,
        ...overrides,
    });
}

/** What the play's own pp counter says for `record`'s hits, with the slider counts it saw. */
function playedPp(
    record: ScoreRecord,
    mechanics: GameplayMechanics,
    slider: Pick<LiveScoreStats, "sliderEndsJudged" | "sliderEndsHit" | "tickMisses">
): number {
    const mods = sanitizeMods(record.mods, record.modSettings);
    const counter = new LivePerformance(buildPlayableBeatmap(data, mods, playableOptions(mechanics)), mods, mechanics);
    return counter.pp({
        great: record.count300,
        ok: record.count100,
        meh: record.count50,
        miss: record.countMiss,
        maxCombo: record.maxCombo,
        accuracy: record.accuracy,
        ...slider,
    });
}

const CLEAN = { sliderEndsJudged: 0, sliderEndsHit: 0, tickMisses: 0 };
const DROPPED = { sliderEndsJudged: 40, sliderEndsHit: 34, tickMisses: 3 };

function checker(
    source: (key: string) => Promise<BeatmapData | null> = async (key) => (key === MAP_KEY ? data : null)
) {
    return new ImportedPerformance(source);
}

beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("imported pp", () => {
    it("keeps an honest lazer score's pp: dropped slider ends only ever lower it", async () => {
        const honest = playedPp(score(), "lazer", DROPPED);
        expect(honest).toBeLessThan(playedPp(score(), "lazer", CLEAN));
        const result = await checker().check([score({ mechanics: "lazer", pp: honest })]);
        expect(result).toEqual({ scores: [score({ mechanics: "lazer", pp: honest })], lowered: 0 });
    });

    it("caps a faked lazer pp at the best its own hits are worth", async () => {
        const result = await checker().check([score({ mechanics: "lazer", pp: FAKED_PP })]);
        expect(result.lowered).toBe(1);
        expect(result.scores[0]?.pp).toBe(playedPp(score(), "lazer", CLEAN));
    });

    it("caps with the score's mods: a DT ceiling is higher than a no-mod one", async () => {
        const result = await checker().check([
            score({ mechanics: "lazer", pp: FAKED_PP }),
            score({ mechanics: "lazer", pp: FAKED_PP, mods: ["DT"], date: 2 }),
        ]);
        const [noMod, doubleTime] = result.scores.map((record) => record.pp ?? 0);
        expect(doubleTime).toBe(playedPp(score({ mods: ["DT"] }), "lazer", CLEAN));
        expect(doubleTime).toBeGreaterThan(noMod ?? 0);
    });

    it("recomputes a stable score exactly, even upwards", async () => {
        const result = await checker().check([score({ mechanics: "stable", pp: 1 })]);
        expect(result.scores[0]?.pp).toBe(playedPp(score(), "stable", DROPPED));
        expect(result.lowered).toBe(0);
    });

    it("caps a score of unknown mechanics at the higher of the two best cases", async () => {
        const result = await checker().check([score({ pp: FAKED_PP })]);
        const ceiling = Math.max(playedPp(score(), "lazer", CLEAN), playedPp(score(), "stable", CLEAN));
        expect(result.scores[0]?.pp).toBe(ceiling);
    });

    it("keeps the file's pp when the beatmap isn't in the library or can't be read", async () => {
        const missing = await checker(async () => null).check([score({ mechanics: "lazer", pp: FAKED_PP })]);
        expect(missing).toEqual({ scores: [score({ mechanics: "lazer", pp: FAKED_PP })], lowered: 0 });
        const broken = await checker(() => Promise.reject(new Error("files missing"))).check([
            score({ mechanics: "lazer", pp: FAKED_PP }),
        ]);
        expect(broken.scores[0]?.pp).toBe(FAKED_PP);
    });

    it("leaves scores without pp, and old-site history, alone", async () => {
        const untouched = [score({ mechanics: "lazer" }), score({ legacy: true, pp: FAKED_PP })];
        expect(await checker().check(untouched)).toEqual({ scores: untouched, lowered: 0 });
    });

    it("reads each beatmap once for all its scores", async () => {
        const source = vi.fn(async () => data);
        await checker(source).check([
            score({ mechanics: "lazer", pp: FAKED_PP }),
            score({ mechanics: "lazer", pp: 10, date: 2 }),
            score({ mechanics: "stable", pp: 10, date: 3 }),
        ]);
        expect(source).toHaveBeenCalledTimes(1);
    });
});
