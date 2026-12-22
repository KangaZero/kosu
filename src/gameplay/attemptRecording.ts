import type { LibrarySet } from "@/beatmap/Library";
import type { DifficultySummary, PlayableBeatmap } from "@/beatmap/types";
import { hasSilverGrades, type ModSet, sortedMods } from "@/gameplay/mods";
import type { ScoreProcessor } from "@/gameplay/scoring/ScoreProcessor";
import type { PlayEntry, PlayOutcome } from "@/storage/PlayLog";
import { beatmapKeyOf } from "@/storage/ScoreStore";
import type { UserId } from "@/storage/users";

/** The live score fields an attempt keeps. */
export type AttemptScore = Pick<
    ScoreProcessor,
    "score" | "accuracy" | "maxCombo" | "count300" | "count100" | "count50" | "countMiss" | "judgedCount" | "grade"
>;

/** One attempt as the player screen knows it when the attempt ends. */
export interface EndedAttempt {
    readonly set: Pick<LibrarySet, "onlineSetId" | "title" | "artist">;
    readonly difficulty: Pick<DifficultySummary, "beatmapId" | "version">;
    readonly beatmap: Pick<PlayableBeatmap, "hitObjects">;
    readonly mods: ModSet;
    readonly score: AttemptScore;
    readonly userId: UserId;
    readonly outcome: PlayOutcome;
    /** {@link PlayTimer}'s time for the attempt (ms). */
    readonly playTimeMs: number;
    readonly date: number;
    /** The pass's performance points, or null (a fail or quit, or pp couldn't be calculated). */
    readonly pp: number | null;
}

/**
 * Whether an attempt goes into the play log. lazer's SubmittingPlayer
 * submits a pass, a fail or a quit unless the play had no hits or scored
 * zero, so a retry before the first hit leaves no trace.
 */
export function isRecordableAttempt(score: AttemptScore): boolean {
    const hits = score.count300 + score.count100 + score.count50;
    return hits > 0 && score.score > 0;
}

/** The play-log entry for an ended attempt. */
export function attemptEntryOf(attempt: EndedAttempt): PlayEntry {
    const { set, difficulty, score } = attempt;
    const setId = set.onlineSetId ?? 0;
    return {
        userId: attempt.userId,
        beatmapKey: beatmapKeyOf({
            beatmapId: difficulty.beatmapId,
            title: set.title,
            version: difficulty.version,
            setId,
        }),
        title: set.title,
        artist: set.artist,
        version: difficulty.version,
        date: attempt.date,
        outcome: attempt.outcome,
        playTimeMs: attempt.playTimeMs,
        score: score.score,
        accuracy: score.accuracy,
        count300: score.count300,
        count100: score.count100,
        count50: score.count50,
        countMiss: score.countMiss,
        maxCombo: score.maxCombo,
        judgedObjects: score.judgedCount,
        totalObjects: attempt.beatmap.hitObjects.length,
        mods: sortedMods(attempt.mods),
        grade: score.grade(hasSilverGrades(attempt.mods), attempt.outcome !== "passed"),
        ...(attempt.outcome === "passed" && attempt.pp !== null && { pp: attempt.pp }),
    };
}
