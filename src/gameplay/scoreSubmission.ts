import type { LibrarySet } from "@/beatmap/Library";
import { maxComboOf } from "@/beatmap/processing";
import type { DifficultySummary, PlayableBeatmap } from "@/beatmap/types";
import { UnstableRateTracker } from "@/gameplay/hud/unstableRate";
import { hasSilverGrades, type ModSet, modSettingsOf, playbackRate, sortedMods } from "@/gameplay/mods";
import { encodeReplay, type ReplayInfo } from "@/gameplay/replay/Replay";
import type { ScoreResult } from "@/gameplay/ScoreResult";
import type { GameplayMechanics } from "@/gameplay/scoring/mechanics";
import type { ScoreProcessor } from "@/gameplay/scoring/ScoreProcessor";
import { beatmapKeyOf, type ScoreRecord, type ScoreStore } from "@/storage/ScoreStore";
import type { UserId } from "@/storage/users";

/** A passed play, as the results screen and the score store take it. */
export interface FinishedPlay {
    readonly set: Pick<LibrarySet, "key" | "onlineSetId" | "title" | "artist" | "creator">;
    readonly difficulty: Pick<DifficultySummary, "beatmapId" | "version">;
    readonly mods: ModSet;
    readonly beatmap: PlayableBeatmap;
    readonly score: ScoreProcessor;
    readonly hitErrors: readonly number[];
    /** HP over time, [song time, HP 0..1], the final sample included. */
    readonly healthGraph: readonly (readonly [number, number])[];
    /** Who set it: the profile's name, or a watched replay's player. */
    readonly player: string;
    readonly date: number;
    readonly stars: number | null;
    readonly pp: number | null;
}

/**
 * The results screen's score for a passed play. Rates come from the mods,
 * so a replay watched at another playback speed scores the same.
 */
export function scoreResultOf(play: FinishedPlay): ScoreResult {
    const { set, difficulty, mods, beatmap, score } = play;
    const rate = playbackRate(mods);
    const mapMaxCombo = maxComboOf(beatmap);
    return {
        setKey: set.key,
        beatmapId: difficulty.beatmapId,
        setId: set.onlineSetId ?? 0,
        title: set.title,
        artist: set.artist,
        version: difficulty.version,
        creator: set.creator,
        mods: sortedMods(mods),
        modSettings: modSettingsOf(mods),
        score: Math.round(score.score),
        accuracy: score.accuracy,
        maxCombo: score.maxCombo,
        mapMaxCombo,
        count300: score.count300,
        count100: score.count100,
        count50: score.count50,
        countMiss: score.countMiss,
        countGeki: score.countGeki,
        countKatu: score.countKatu,
        sliderTicksHit: score.sliderTicksHit,
        sliderTicksTotal: score.sliderTicksTotal,
        // lazer's "slider end" statistic (tails count toward its accuracy).
        ...(score.mechanics === "lazer"
            ? { sliderEndsHit: score.sliderEndsHit, sliderEndsTotal: score.sliderEndsTotal }
            : {}),
        grade: score.grade(hasSilverGrades(mods)),
        passed: true,
        perfect: score.countMiss === 0 && score.maxCombo >= mapMaxCombo,
        date: play.date,
        player: play.player,
        hitErrors: [...play.hitErrors],
        healthGraph: play.healthGraph.map(([time, health]): [number, number] => [time, health]),
        unstableRate: new UnstableRateTracker().update(play.hitErrors, rate) ?? 0,
        length: (beatmap.endTime - beatmap.startTime) / rate,
        stars: play.stars,
        pp: play.pp,
    };
}

/** What the score store keeps of a result. */
/** The stored record of a passed play, owned by the local user `userId`. */
export function scoreRecordOf(result: ScoreResult, mechanics: GameplayMechanics, userId: UserId): ScoreRecord {
    return {
        beatmapKey: beatmapKeyOf({
            beatmapId: result.beatmapId,
            title: result.title,
            version: result.version,
            setId: result.setId,
        }),
        beatmapId: result.beatmapId,
        setId: result.setId,
        title: result.title,
        artist: result.artist,
        version: result.version,
        creator: result.creator,
        mods: result.mods,
        modSettings: result.modSettings,
        score: result.score,
        accuracy: result.accuracy,
        maxCombo: result.maxCombo,
        count300: result.count300,
        count100: result.count100,
        count50: result.count50,
        countMiss: result.countMiss,
        countGeki: result.countGeki,
        countKatu: result.countKatu,
        grade: result.grade,
        passed: result.passed,
        perfect: result.perfect,
        date: result.date,
        player: result.player,
        userId,
        mechanics,
        ...(typeof result.pp === "number" ? { pp: result.pp } : {}),
    };
}

/**
 * Save a passed play and its replay. Rejects when the store can't take
 * the score; a replay that can't be encoded is left out, with a warning.
 */
export async function submitScore(
    scores: Pick<ScoreStore, "add">,
    result: ScoreResult,
    replay: ReplayInfo,
    userId: UserId
): Promise<void> {
    await scores.add(scoreRecordOf(result, replay.mechanics, userId), encodedReplay(replay));
}

function encodedReplay(replay: ReplayInfo): Uint8Array | undefined {
    try {
        return encodeReplay(replay.events);
    } catch (error) {
        console.warn("encoding the replay failed", error);
        return undefined;
    }
}
