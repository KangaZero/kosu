import { describe, expect, it, vi } from "vitest";
import { parseOsu } from "@/beatmap/parser";
import { buildPlayableBeatmap, maxComboOf } from "@/beatmap/processing";
import { type ModSet, NO_MODS, sanitizeMods } from "@/gameplay/mods";
import type { ReplayInfo } from "@/gameplay/replay/Replay";
import { type FinishedPlay, scoreRecordOf, scoreResultOf, submitScore } from "@/gameplay/scoreSubmission";
import type { GameplayMechanics } from "@/gameplay/scoring/mechanics";
import { ScoreProcessor } from "@/gameplay/scoring/ScoreProcessor";
import type { ScoreRecord } from "@/storage/ScoreStore";
import { MAP_BASIC } from "../beatmap/helpers";

const beatmap = buildPlayableBeatmap(parseOsu(MAP_BASIC), NO_MODS);

function finishedPlay(mods: ModSet, mechanics: GameplayMechanics, hitErrors: readonly number[]): FinishedPlay {
    const score = new ScoreProcessor({ difficultyMultiplier: 4, modMultiplier: 1, mechanics });
    for (let combo = 0; combo < maxComboOf(beatmap); combo++) score.applyMain("great", true, null);
    return {
        set: { key: "osu-10", onlineSetId: 10, title: "Test", artist: "A", creator: "C" },
        difficulty: { beatmapId: 1, version: "Normal" },
        mods,
        beatmap,
        score,
        hitErrors,
        healthGraph: [[beatmap.endTime, 1]],
        player: "Guest",
        date: 1_000,
        stars: 3.2,
        pp: null,
    };
}

describe("scoreResultOf", () => {
    it("scales the unstable rate and length by the mods' rate", () => {
        const nomod = scoreResultOf(finishedPlay(NO_MODS, "stable", [-10, 10]));
        const doubleTime = scoreResultOf(finishedPlay(sanitizeMods(["DT"]), "stable", [-10, 10]));
        expect(nomod.unstableRate).toBeCloseTo(100);
        expect(doubleTime.unstableRate).toBeCloseTo(100 / 1.5);
        expect(doubleTime.length).toBeCloseTo(nomod.length / 1.5);
    });

    it("reports no unstable rate without hits", () => {
        expect(scoreResultOf(finishedPlay(NO_MODS, "stable", [])).unstableRate).toBe(0);
    });

    it("marks a full combo without misses as perfect", () => {
        const result = scoreResultOf(finishedPlay(NO_MODS, "stable", [0]));
        expect(result.maxCombo).toBe(result.mapMaxCombo);
        expect(result.perfect).toBe(true);
    });

    it("keeps slider end counts only for lazer mechanics", () => {
        expect(scoreResultOf(finishedPlay(NO_MODS, "stable", [0]))).not.toHaveProperty("sliderEndsTotal");
        expect(scoreResultOf(finishedPlay(NO_MODS, "lazer", [0]))).toHaveProperty("sliderEndsTotal");
    });
});

const PLAYER_ID = "00000000-0000-4000-8000-000000000001";

describe("scoreRecordOf", () => {
    it("records the mechanics and leaves an unknown pp out", () => {
        const result = scoreResultOf(finishedPlay(NO_MODS, "stable", [0]));
        const record = scoreRecordOf(result, "lazer", PLAYER_ID);
        expect(record.userId).toBe(PLAYER_ID);
        expect(record.mechanics).toBe("lazer");
        expect(record).not.toHaveProperty("pp");
        expect(scoreRecordOf({ ...result, pp: 123 }, "stable", PLAYER_ID).pp).toBe(123);
    });
});

describe("submitScore", () => {
    it("stores the record with the encoded replay", async () => {
        const result = scoreResultOf(finishedPlay(NO_MODS, "stable", [0]));
        const add = vi.fn(async (record: ScoreRecord, _replay: Uint8Array | undefined) => record);
        const replay: ReplayInfo = {
            events: [],
            mods: result.mods,
            modSettings: result.modSettings,
            mechanics: "stable",
            player: result.player,
            date: result.date,
        };
        await submitScore({ add }, result, replay, PLAYER_ID);
        expect(add).toHaveBeenCalledOnce();
        expect(add.mock.calls[0]?.[1]).toBeInstanceOf(Uint8Array);
    });
});
