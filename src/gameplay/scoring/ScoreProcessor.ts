import type { HitWindows } from "@/beatmap/difficultyFormulas";
import { clamp } from "@/core/math";
import { Signal } from "@/core/Signal";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import type { ComboEndVariant } from "@/gameplay/scoring/comboEnd";
import { lazerGrade, stableGrade } from "@/gameplay/scoring/grades";
import { DEFAULT_MECHANICS, type GameplayMechanics } from "@/gameplay/scoring/mechanics";
import type { Grade } from "@/storage/ScoreStore";

/** Main judgements (circles, slider ends, spinners). */
export type HitResult = "great" | "ok" | "meh" | "miss";
/** The results a click's timing can earn; a miss means no click, or one outside every window. */
export type TimedHitResult = Exclude<HitResult, "miss">;
/** Timed results, narrowest window first. */
export const TIMED_HIT_RESULTS: readonly TimedHitResult[] = ["great", "ok", "meh"];
/** Judged parts of a slider (lazer's nested objects). */
export type NestedKind = "head" | "tick" | "repeat" | "tail";

export const RESULT_VALUE: Record<HitResult, number> = { great: 300, ok: 100, meh: 50, miss: 0 };

export interface ScoreOptions {
    /** Stable "difficulty points" multiplier (see difficultyMultiplier). */
    difficultyMultiplier: number;
    /** Product of the selected mods' score multipliers. */
    modMultiplier: number;
    /** Whose accuracy and rank rules apply (default lazer, see GameplayMechanics). */
    mechanics?: GameplayMechanics;
}

/**
 * lazer's ScoreProcessor.GetBaseScoreForResult for what counts toward its
 * accuracy: circles, slider heads and spinners (300/100/50/0), slider
 * ticks and repeats (LargeTickHit, 30) and slider tails (SliderTailHit, 150).
 */
const LAZER_TICK_VALUE = 30;
const LAZER_TAIL_VALUE = 150;
/** ScoreV1 for a slider tick, and for a head, repeat or tail. */
const STABLE_TICK_SCORE = 10;
const STABLE_SLIDER_PART_SCORE = 30;
/** ScoreV1's combo bonus divisor: value × combo × difficulty × mods / this. */
const COMBO_BONUS_DIVISOR = 25;
/** ScoreV1 for a spinner spin, and for a bonus spin (stable's +1000 on top of the spin's 100). */
const SPIN_SCORE = 100;
const BONUS_SPIN_SCORE = 1100;
/**
 * Stable's difficulty points: objects per drain second × the density factor, capped at the
 * density maximum, plus HP + CS + OD, ÷ the points divisor × the points scale.
 */
const DENSITY_FACTOR = 8;
const DENSITY_MAX = 16;
const DIFFICULTY_POINTS_DIVISOR = 38;
const DIFFICULTY_POINTS_SCALE = 5;
/** lazer's DrawableSpinner: progress past these earns an ok, a meh (a full spin earns a great). */
const SPINNER_OK_PROGRESS = 0.9;
const SPINNER_MEH_PROGRESS = 0.75;

/**
 * osu!stable ScoreV1 rules:
 *  - main judgements add value × (1 + max(combo−1, 0) × diff × mods / 25),
 *    using the combo *before* the hit;
 *  - slider head/repeat/tail add 30, ticks 10, each also +1 combo; a
 *    missed head/tick/repeat breaks combo, a missed tail does not;
 *  - spinner spins add 100, bonus spins 1100 (stable's +1000 bonus on top
 *    of the spin's 100, as lazer's OsuLegacyScoreSimulator reproduces).
 *
 * Counts (300/100/50/miss) hold one judgement per object. Which one, and
 * how accuracy and the rank follow, depends on the mechanics:
 *  - stable: a slider's judgement is its end result (by the parts hit),
 *    accuracy is the classic count formula and ranks are stable's
 *    count ratios;
 *  - lazer (non-classic sliders): a slider's judgement is its head's
 *    timing judgement (so a missed head is a miss and a late one a 100 or
 *    50), applied through `applyMain` when the head is judged; accuracy is
 *    lazer's base score ratio, where ticks/repeats (30) and tails (150)
 *    count too, and ranks follow lazer's accuracy cutoffs (an S or SS with
 *    a miss drops to A).
 */
export class ScoreProcessor {
    score = 0;
    combo = 0;
    maxCombo = 0;
    count300 = 0;
    count100 = 0;
    count50 = 0;
    countMiss = 0;
    /** stable's combo-end judgements (see comboEnd): gekis, and katus (hit300k + hit100k). */
    countGeki = 0;
    countKatu = 0;
    /**
     * Slider ticks and repeats: lazer's LargeTickHit judgement covers both (a
     * repeat is a SliderEndCircle judged as a large tick), and its "slider
     * tick" statistic and pp's tick-miss count read that judgement.
     */
    sliderTicksHit = 0;
    sliderTicksTotal = 0;
    /** Slider tails (lazer's "slider end" statistic). */
    sliderEndsHit = 0;
    sliderEndsTotal = 0;
    readonly mechanics: GameplayMechanics;
    /** lazer: base score earned / available so far (its accuracy). */
    private accuracyBase = 0;
    private accuracyMax = 0;
    readonly changed = new Signal<[]>();
    /** Emitted when a combo ≥ 1 breaks, with the combo that was lost. */
    readonly comboBroken = new Signal<[previous: number]>();
    /** Emitted whenever the combo goes up, with the new combo (combo bursts). */
    readonly comboIncreased = new Signal<[combo: number]>();
    readonly judged = new Signal<[result: HitResult]>();

    constructor(private readonly opts: ScoreOptions) {
        this.mechanics = opts.mechanics ?? DEFAULT_MECHANICS;
    }

    get judgedCount(): number {
        return this.count300 + this.count100 + this.count50 + this.countMiss;
    }

    get accuracy(): number {
        if (this.mechanics === "lazer") return this.accuracyMax > 0 ? this.accuracyBase / this.accuracyMax : 1;
        const n = this.judgedCount;
        if (n === 0) return 1;
        return (
            (RESULT_VALUE.great * this.count300 + RESULT_VALUE.ok * this.count100 + RESULT_VALUE.meh * this.count50) /
            (RESULT_VALUE.great * n)
        );
    }

    /**
     * An object's judgement: a circle, a spinner, and a slider's end
     * (stable) or head (lazer); `variant`: stable's geki / katu for a combo's last object.
     */
    applyMain(result: HitResult, affectsCombo: boolean, variant: ComboEndVariant | null): void {
        const value = RESULT_VALUE[result];
        const comboBefore = this.combo;
        this.accuracyBase += value;
        this.accuracyMax += RESULT_VALUE.great;
        this.score +=
            value +
            (value * Math.max(comboBefore - 1, 0) * this.opts.difficultyMultiplier * this.opts.modMultiplier) /
                COMBO_BONUS_DIVISOR;
        switch (result) {
            case "great":
                this.count300++;
                break;
            case "ok":
                this.count100++;
                break;
            case "meh":
                this.count50++;
                break;
            case "miss":
                this.countMiss++;
                break;
        }
        if (variant === "geki") this.countGeki++;
        else if (variant === "katu") this.countKatu++;
        if (affectsCombo) {
            if (result === "miss") this.breakCombo();
            else this.incrementCombo();
        }
        this.judged.emit(result);
        this.changed.emit();
    }

    /** Slider head (stable only; lazer's head goes through `applyMain`) / tick / repeat / tail. */
    applyNested(kind: NestedKind, hit: boolean): void {
        if (kind === "tick" || kind === "repeat") {
            this.sliderTicksTotal++;
            if (hit) this.sliderTicksHit++;
        } else if (kind === "tail") {
            this.sliderEndsTotal++;
            if (hit) this.sliderEndsHit++;
        }
        if (kind !== "head") {
            const value = kind === "tail" ? LAZER_TAIL_VALUE : LAZER_TICK_VALUE;
            this.accuracyMax += value;
            if (hit) this.accuracyBase += value;
        }
        if (hit) {
            this.score += kind === "tick" ? STABLE_TICK_SCORE : STABLE_SLIDER_PART_SCORE;
            this.incrementCombo();
        } else if (kind !== "tail") {
            this.breakCombo();
        }
        this.changed.emit();
    }

    /** One scoring spinner rotation (bonus once the spinner is cleared). */
    applySpin(bonus: boolean): void {
        this.score += bonus ? BONUS_SPIN_SCORE : SPIN_SCORE;
        this.changed.emit();
    }

    private incrementCombo(): void {
        this.combo++;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;
        this.comboIncreased.emit(this.combo);
    }

    private breakCombo(): void {
        const prev = this.combo;
        this.combo = 0;
        if (prev > 0) this.comboBroken.emit(prev);
    }

    /** The mechanics' rank rules (silver ranks with HD/FL). */
    grade(silver: boolean, failed = false): Grade {
        if (failed) return "F";
        if (this.mechanics === "lazer") return lazerGrade(this.accuracy, this.countMiss, silver);
        return stableGrade(
            { count300: this.count300, count50: this.count50, countMiss: this.countMiss, judged: this.judgedCount },
            silver
        );
    }
}

/**
 * Stable's "difficulty points" score multiplier:
 * round((HP + CS + OD + clamp(objects / drainSeconds × 8, 0, 16)) / 38 × 5),
 * computed from the beatmap's unmodified values.
 */
export function difficultyMultiplier(
    d: { hp: number; cs: number; od: number },
    objectCount: number,
    drainMs: number
): number {
    const drainSeconds = Math.max(1, drainMs / MILLISECONDS_PER_SECOND);
    const density = clamp((objectCount / drainSeconds) * DENSITY_FACTOR, 0, DENSITY_MAX);
    return Math.round(((d.hp + d.cs + d.od + density) / DIFFICULTY_POINTS_DIVISOR) * DIFFICULTY_POINTS_SCALE);
}

/** Map a slider's fraction of hit parts to its final judgement (stable). */
export function sliderResult(hitParts: number, totalParts: number): HitResult {
    if (totalParts <= 0) return "great";
    if (hitParts >= totalParts) return "great";
    if (hitParts * 2 >= totalParts) return "ok";
    if (hitParts > 0) return "meh";
    return "miss";
}

/** Spinner judgement from progress (rotations / required), lazer's DrawableSpinner thresholds. */
export function spinnerResult(progress: number): HitResult {
    if (progress >= 1) return "great";
    if (progress > SPINNER_OK_PROGRESS) return "ok";
    if (progress > SPINNER_MEH_PROGRESS) return "meh";
    return "miss";
}

/** Judgement for a click at `error` ms from the object's time, or null outside every window. */
export function resultForError(error: number, windows: HitWindows): TimedHitResult | null {
    const distance = Math.abs(error);
    if (distance <= windows.great) return "great";
    if (distance <= windows.ok) return "ok";
    if (distance <= windows.meh) return "meh";
    return null;
}
