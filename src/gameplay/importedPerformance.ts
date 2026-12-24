import { buildPlayableBeatmap, playableOptions } from "@/beatmap/processing";
import type { BeatmapData } from "@/beatmap/types";
import { yieldToMain } from "@/core/yieldToMain";
import { LivePerformance, type LiveScoreStats } from "@/gameplay/hud/livePerformance";
import { type ModSet, modsKey, sanitizeMods } from "@/gameplay/mods";
import type { GameplayMechanics } from "@/gameplay/scoring/mechanics";
import type { ScoreRecord } from "@/storage/ScoreStore";

/** Where an imported score's beatmap comes from: the library, by `ScoreRecord.beatmapKey`. */
export type ScoreBeatmapSource = (scoreKey: string) => Promise<BeatmapData | null>;

/** Imported scores after their pp was checked, and how many claimed more than their hits allow. */
export interface CheckedScores {
    readonly scores: ScoreRecord[];
    readonly lowered: number;
}

/**
 * A score's hits as the pp counter reads them, with no slider end dropped
 * and no tick missed. `calculatePerformance` only takes pp away for those
 * (a lower full-combo threshold, the slider aim nerf), so these stats give
 * the most the score can be worth. Stable mechanics ignore both counts, so
 * for them this is the score exactly.
 */
function bestCaseStats(score: ScoreRecord): LiveScoreStats {
    return {
        great: score.count300,
        ok: score.count100,
        meh: score.count50,
        miss: score.countMiss,
        maxCombo: score.maxCombo,
        accuracy: score.accuracy,
        sliderEndsJudged: 0,
        sliderEndsHit: 0,
        tickMisses: 0,
    };
}

/**
 * Checks the pp an imported file claims (the profile plan's round 3 rule,
 * option B of the imported-pp plan). With the beatmap in the library:
 * - stable mechanics: recomputed, as the play would have saved it;
 * - lazer mechanics: capped at the best case of its own hits (the file
 *   lacks the slider-end and tick counts an exact recompute needs);
 * - mechanics unknown: capped at the higher of the two best cases.
 * Without the beatmap, or with no pp, a score keeps the file's value (the
 * parser already checked it is a finite number at least 0). Old-site
 * history (`legacy`, no hit counts) is left alone.
 *
 * Each beatmap is read once, and each (beatmap, mods, mechanics) costs one
 * difficulty pass, followed by a yield so a large import keeps the page
 * responsive.
 */
export class ImportedPerformance {
    private readonly beatmaps = new Map<string, Promise<BeatmapData | null>>();
    private readonly calculators = new Map<string, LivePerformance>();

    constructor(private readonly beatmapOf: ScoreBeatmapSource) {}

    async check(scores: readonly ScoreRecord[]): Promise<CheckedScores> {
        const checked: ScoreRecord[] = [];
        let lowered = 0;
        for (const score of scores) {
            const pp = await this.checkedPp(score);
            if (pp === undefined || pp === score.pp) {
                checked.push(score);
                continue;
            }
            if (score.pp !== undefined && pp < score.pp) lowered++;
            checked.push({ ...score, pp });
        }
        return { scores: checked, lowered };
    }

    private async checkedPp(score: ScoreRecord): Promise<number | undefined> {
        const claimed = score.pp;
        if (claimed === undefined || score.legacy) return claimed;
        const data = await this.beatmap(score.beatmapKey);
        if (data === null) return claimed;
        const mods = sanitizeMods(score.mods, score.modSettings);
        try {
            const checked = await this.ppFor(data, score, mods, claimed);
            return Number.isFinite(checked) ? checked : claimed;
        } catch (error) {
            console.warn(
                `[import] pp of a score on ${score.beatmapKey} couldn't be checked; the file's value stays`,
                error
            );
            return claimed;
        }
    }

    private async ppFor(data: BeatmapData, score: ScoreRecord, mods: ModSet, claimed: number): Promise<number> {
        const stats = bestCaseStats(score);
        if (score.mechanics === "stable") return (await this.calculator(data, score, mods, "stable")).pp(stats);
        const lazer = (await this.calculator(data, score, mods, "lazer")).pp(stats);
        if (score.mechanics === "lazer") return Math.min(claimed, lazer);
        const stable = (await this.calculator(data, score, mods, "stable")).pp(stats);
        return Math.min(claimed, Math.max(lazer, stable));
    }

    /** The beatmap a score key names, read once per import (a failed read counts as missing). */
    private beatmap(scoreKey: string): Promise<BeatmapData | null> {
        let pending = this.beatmaps.get(scoreKey);
        if (!pending) {
            pending = this.beatmapOf(scoreKey).catch((error: unknown) => {
                console.warn(`[import] beatmap ${scoreKey} couldn't be read; its scores keep the file's pp`, error);
                return null;
            });
            this.beatmaps.set(scoreKey, pending);
        }
        return pending;
    }

    /** The pp counter a play with these mods and mechanics had: one difficulty pass each, then a yield. */
    private async calculator(
        data: BeatmapData,
        score: ScoreRecord,
        mods: ModSet,
        mechanics: GameplayMechanics
    ): Promise<LivePerformance> {
        const key = `${score.beatmapKey}|${modsKey(mods)}|${mechanics}`;
        const cached = this.calculators.get(key);
        if (cached) return cached;
        const calculator = new LivePerformance(
            buildPlayableBeatmap(data, mods, playableOptions(mechanics)),
            mods,
            mechanics
        );
        this.calculators.set(key, calculator);
        await yieldToMain();
        return calculator;
    }
}
