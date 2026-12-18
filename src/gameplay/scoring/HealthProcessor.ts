import { difficultyRange } from "@/beatmap/difficultyFormulas";
import type { BreakPeriod, PlayableHitObject } from "@/beatmap/types";
import { clamp01 } from "@/core/math";
import { Signal } from "@/core/Signal";
import { elementAt } from "@/core/typeHelpers";
import {
    BONUS_SPINS_GAP,
    DEFAULT_MECHANICS,
    type GameplayMechanics,
    lazerSpinnerSpins,
} from "@/gameplay/scoring/mechanics";
import type { HitResult, NestedKind } from "@/gameplay/scoring/ScoreProcessor";

export interface HealthOptions {
    /** HP drain rate, after mods. */
    hpDifficulty: number;
    breaks: readonly BreakPeriod[];
    /** Drain only between the first object and the last object's end. */
    drainStart: number;
    drainEnd: number;
    /** Extra lives (Easy mod gives 2 refills, like stable and lazer). */
    lives?: number;
    /** Never fail (No Fail / Autoplay). */
    noFail?: boolean;
    /** Which client's health rules to use (default lazer). */
    mechanics?: GameplayMechanics;
    /**
     * The playable objects. Both clients derive the drain rate from a
     * simulated perfect play of the map; lazer also needs combo info for
     * its end-of-combo bonus and object times for its no-drain periods.
     */
    objects?: readonly PlayableHitObject[];
    /** OD after mods (stable's drain simulation counts spinner ticks with it). */
    od?: number;
    /** Drain per ms, overriding the simulated rate (tests). Without objects it defaults to 0. */
    drainRate?: number;
}

/** lazer's OsuHealthProcessor.ComboResult (higher is worse). */
const COMBO_PERFECT = 0;
const COMBO_GOOD = 1;
const COMBO_NONE = 2;

/** Health gained (0–1) for a great / ok / meh main judgement, before stable's HP multiplier. */
const GREAT_HEALTH = 0.03;
const OK_HEALTH = 0.011;
const MEH_HEALTH = 0.002;
/** Health gained for a slider tick, and for a slider repeat or tail (stable: head too). */
const TICK_HEALTH = 0.015;
const SLIDER_PART_HEALTH = 0.02;
/** Health gained for a spinner spin, and for a bonus spin. */
const SPIN_HEALTH = 0.0085;
const BONUS_SPIN_HEALTH = 0.01;
/** lazer's health bonus for hitting a combo's last object, by its combo result. */
const COMBO_PERFECT_BONUS = 0.07;
const COMBO_GOOD_BONUS = 0.05;
const COMBO_NONE_BONUS = 0.03;
/** Health lost for a missed main judgement at HP 0, 5 and 10. */
const MISS_PENALTY_AT_HP_ZERO = 0.03;
const MISS_PENALTY_AT_HP_FIVE = 0.125;
const MISS_PENALTY_AT_HP_TEN = 0.2;
/** Health lost for a missed tick or repeat (stable: head and end too) at HP 0, 5 and 10. */
const TICK_PENALTY_AT_HP_ZERO = 0.02;
const TICK_PENALTY_AT_HP_FIVE = 0.075;
const TICK_PENALTY_AT_HP_TEN = 0.14;
/** OD stable's drain simulation counts spinner spins with when none is given. */
const DEFAULT_OD = 5;

/** lazer's drain search: the lowest health a perfect play should reach at HP 0, 5 and 10. */
const LAZER_TARGET_HEALTH_AT_HP_ZERO = 0.99;
const LAZER_TARGET_HEALTH_AT_HP_FIVE = 0.9;
const LAZER_TARGET_HEALTH_AT_HP_TEN = 0.4;
/** lazer's drain search stops when the lowest health is this close to the target. */
const LAZER_TARGET_TOLERANCE = 0.01;
/** lazer's drain search runs until its int adjustment overflows: 31 doublings. */
const LAZER_DRAIN_ITERATIONS = 31;

/** stable's drain search: a perfect play must never drop to this health, at HP 0, 5 and 10. */
const STABLE_LOWEST_HEALTH_AT_HP_ZERO = 0.975;
const STABLE_LOWEST_HEALTH_AT_HP_FIVE = 0.8;
const STABLE_LOWEST_HEALTH_AT_HP_TEN = 0.3;
/** stable's drain search: a perfect play must end at least this healthy, at HP 0, 5 and 10. */
const STABLE_END_HEALTH_AT_HP_ZERO = 0.99;
const STABLE_END_HEALTH_AT_HP_FIVE = 0.9;
const STABLE_END_HEALTH_AT_HP_TEN = 0.4;
/** stable's drain search: the average health recovered per object must reach this, at HP 0 and 5 (0 at HP 10). */
const STABLE_RECOVERY_AT_HP_ZERO = 0.04;
const STABLE_RECOVERY_AT_HP_FIVE = 0.02;
/**
 * stable's drain search: after a failed attempt the test drop shrinks by DROP_SHRINK (by
 * LOW_END_DROP_SHRINK when the play ends too low), and when it ends too low or recovers too
 * little the gain multiplier grows by MULTIPLIER_GROWTH.
 */
const DROP_SHRINK = 0.96;
const LOW_END_DROP_SHRINK = 0.94;
const MULTIPLIER_GROWTH = 1.01;
/** Safety cap on stable's drain search attempts. */
const STABLE_DRAIN_MAX_ATTEMPTS = 5000;

interface Period {
    start: number;
    end: number;
}

/**
 * Health in the two clients' rules (lazer's ports are the reference for both):
 *
 * lazer (OsuHealthProcessor : DrainingHealthProcessor)
 *  - drain rate: binary search so a perfect play bottoms out at
 *    DifficultyRange(HP, 99%, 90%, 40%) health;
 *  - circle / slider head / spinner: +0.03 / +0.011 / +0.002, miss
 *    −DifficultyRange(HP, 0.03, 0.125, 0.2); tick +0.015, repeat and tail
 *    +0.02, tick/repeat miss −DifficultyRange(HP, 0.02, 0.075, 0.14), a
 *    missed tail costs nothing; spins +0.0085 (bonus spins +0.01);
 *  - the last object of a combo adds +0.07 / +0.05 / +0.03 (all perfect /
 *    no 50s or misses / otherwise) when hit;
 *  - you fail only when a judgement leaves health at zero (drain alone
 *    can't fail you).
 *
 * stable (OsuLegacyHealthProcessor : LegacyDrainingHealthProcessor)
 *  - drain rate: stable's iterative search (start at 0.00025/ms, shrink
 *    until a perfect play never drops below DifficultyRange(HP, 97.5%,
 *    80%, 30%), ends above 99/90/40% and recovers enough); gains are scaled
 *    by the HP multiplier that search settles on;
 *  - circle / slider / spinner: +0.03 / +0.011 / +0.002, miss as lazer;
 *    slider head, repeat and end +0.02, tick +0.015, and a missed head,
 *    tick, repeat *or end* costs DifficultyRange(HP, 0.02, 0.075, 0.14);
 *  - no combo bonus; reaching zero health fails at once, drain included.
 */
export class HealthProcessor {
    hp = 1;
    failed = false;
    livesLeft: number;
    readonly failedSignal = new Signal<[]>();
    readonly lifeUsed = new Signal<[]>();
    readonly mechanics: GameplayMechanics;
    /** Health drained per ms of play time. */
    readonly drainRate: number;
    /** stable's HpMultiplierNormal (scales every gain); 1 in lazer. */
    readonly hpMultiplier: number;
    private readonly missPenalty: number;
    private readonly tickPenalty: number;
    private readonly noDrain: Period[];
    private readonly drainStart: number;
    private readonly drainEnd: number;
    /** lazer: per object, starts a combo / ends a combo (OsuHitObject.NewCombo / LastInCombo). */
    private readonly newCombo: boolean[] = [];
    private readonly lastInCombo: boolean[] = [];
    private comboResult = COMBO_PERFECT;

    constructor(private readonly o: HealthOptions) {
        const hp = o.hpDifficulty;
        this.mechanics = o.mechanics ?? DEFAULT_MECHANICS;
        this.missPenalty = difficultyRange(
            hp,
            MISS_PENALTY_AT_HP_ZERO,
            MISS_PENALTY_AT_HP_FIVE,
            MISS_PENALTY_AT_HP_TEN
        );
        this.tickPenalty = difficultyRange(
            hp,
            TICK_PENALTY_AT_HP_ZERO,
            TICK_PENALTY_AT_HP_FIVE,
            TICK_PENALTY_AT_HP_TEN
        );
        this.livesLeft = o.lives ?? 0;
        const objects = o.objects ?? [];
        this.drainStart = o.drainStart;
        this.drainEnd = objects.length > 0 ? elementAt(objects, objects.length - 1).endTime : o.drainEnd;
        this.noDrain = noDrainPeriods(o.breaks, objects);

        for (const [index, hitObject] of objects.entries()) {
            const next = objects[index + 1];
            // lazer's UpdateComboInformation: spinners never start a combo,
            // and an object starting one marks its predecessor last in combo.
            this.newCombo.push(hitObject.kind !== "spinner" && hitObject.newCombo);
            this.lastInCombo.push(!!next && next.kind !== "spinner" && (next.newCombo || hitObject.kind === "spinner"));
        }

        if (this.mechanics === "stable") {
            const r =
                objects.length > 0
                    ? computeLegacyDrain(objects, o.breaks, o.drainStart, hp, o.od ?? DEFAULT_OD)
                    : { drop: 0, multiplier: 1 };
            this.drainRate = o.drainRate ?? r.drop;
            this.hpMultiplier = r.multiplier;
        } else {
            this.drainRate =
                o.drainRate ?? (objects.length > 0 ? computeLazerDrain(objects, o.breaks, o.drainStart, hp) : 0);
            this.hpMultiplier = 1;
        }
    }

    isDraining(time: number): boolean {
        if (time < this.drainStart || time > this.drainEnd) return false;
        return !this.noDrain.some((p) => time >= p.start && time <= p.end);
    }

    /** Apply passive drain for the interval (time − dt, time] (lazer's DrainingHealthProcessor.Update). */
    drain(time: number, dt: number): void {
        if (this.failed || dt <= 0) return;
        if (this.noDrain.some((p) => time >= p.start && time <= p.end)) return;
        const last = Math.min(this.drainEnd, Math.max(this.drainStart, time - dt));
        const current = Math.min(this.drainEnd, Math.max(this.drainStart, time));
        if (current <= last) return;
        // lazer only fails on a judgement; stable fails the moment health runs out.
        this.change(-this.drainRate * (current - last), this.mechanics === "stable");
    }

    /**
     * A top-level judgement: a circle, a slider's final judgement or a
     * spinner. `index` is the object's index (for lazer's combo bonus).
     */
    applyMain(result: HitResult, index: number): void {
        if (this.mechanics === "stable") {
            this.change(this.mainIncrease(result));
            return;
        }
        // lazer: a slider's own judgement is IgnoreHit / IgnoreMiss (no health
        // of its own, can't fail you when hit), but it carries the combo bonus.
        const isSlider = this.o.objects?.[index]?.kind === "slider";
        if (this.newCombo[index]) this.comboResult = COMBO_PERFECT;
        if (!isSlider) this.trackCombo(result);
        let delta = isSlider ? 0 : this.mainIncrease(result);
        if (this.lastInCombo[index] && result !== "miss") {
            delta +=
                this.comboResult === COMBO_PERFECT
                    ? COMBO_PERFECT_BONUS
                    : this.comboResult === COMBO_GOOD
                      ? COMBO_GOOD_BONUS
                      : COMBO_NONE_BONUS;
        }
        this.change(delta, !(isSlider && result !== "miss"));
    }

    /**
     * A slider part. For the head, `headResult` is its timing judgement:
     * lazer judges the head like a hit circle; stable like a tick.
     */
    applyNested(kind: NestedKind, hit: boolean, headResult?: HitResult): void {
        if (this.mechanics === "lazer") {
            if (kind === "head") {
                const r: HitResult = hit ? (headResult ?? "great") : "miss";
                this.trackCombo(r);
                this.change(this.mainIncrease(r));
                return;
            }
            if (!hit) {
                // Tick/repeat: LargeTickMiss. Tail: IgnoreMiss (no health), but it spoils the combo bonus.
                this.comboResult = Math.max(this.comboResult, COMBO_GOOD);
                this.change(kind === "tail" ? 0 : -this.tickPenalty);
                return;
            }
            this.change(kind === "tick" ? TICK_HEALTH : SLIDER_PART_HEALTH);
            return;
        }
        if (hit) this.change((kind === "tick" ? TICK_HEALTH : SLIDER_PART_HEALTH) * this.hpMultiplier);
        else this.change(-this.tickPenalty);
    }

    /** A spinner spin (SmallBonus) or bonus spin (LargeBonus). Bonus results never fail you. */
    applySpin(bonus: boolean): void {
        this.change((bonus ? BONUS_SPIN_HEALTH : SPIN_HEALTH) * this.hpMultiplier, false);
    }

    /** Force a failure (Sudden Death / Perfect). */
    fail(): void {
        if (this.failed || this.o.noFail) return;
        this.failed = true;
        this.hp = 0;
        this.failedSignal.emit();
    }

    private mainIncrease(result: HitResult): number {
        switch (result) {
            case "great":
                return GREAT_HEALTH * this.hpMultiplier;
            case "ok":
                return OK_HEALTH * this.hpMultiplier;
            case "meh":
                return MEH_HEALTH * this.hpMultiplier;
            case "miss":
                return -this.missPenalty;
        }
    }

    /** lazer's setComboResult for a judgement's type. */
    private trackCombo(result: HitResult): void {
        if (result === "ok") this.comboResult = Math.max(this.comboResult, COMBO_GOOD);
        else if (result === "meh" || result === "miss") this.comboResult = COMBO_NONE;
    }

    private change(delta: number, canFail = true): void {
        if (this.failed) return;
        this.hp = clamp01(this.hp + delta);
        if (!canFail || this.hp > 0 || this.o.noFail) return;
        if (this.livesLeft > 0) {
            // ModEasyWithExtraLives: refill instead of failing.
            this.livesLeft--;
            this.hp = 1;
            this.lifeUsed.emit();
            return;
        }
        this.failed = true;
        this.failedSignal.emit();
    }
}

/**
 * lazer's no-drain periods: each break, widened back to the end of the
 * last object before it and on to the start of the first object after it.
 */
function noDrainPeriods(breaks: readonly BreakPeriod[], objects: readonly PlayableHitObject[]): Period[] {
    if (objects.length === 0) return breaks.map((b) => ({ start: b.startTime, end: b.endTime }));
    return breaks.map((b) => {
        let start = -Infinity;
        for (const h of objects) if (h.endTime <= b.startTime) start = h.endTime;
        let end = Infinity;
        for (const h of objects) {
            if (h.time >= b.endTime) {
                end = h.time;
                break;
            }
        }
        return { start, end };
    });
}

/**
 * lazer DrainingHealthProcessor.ComputeDrainRate over a simulated perfect
 * play (OsuHealthProcessor's increases; bonus results are left out).
 */
export function computeLazerDrain(
    objects: readonly PlayableHitObject[],
    breaks: readonly BreakPeriod[],
    drainStart: number,
    hp: number
): number {
    const increases: { time: number; amount: number }[] = [];
    for (const h of objects) {
        if (h.kind === "slider") {
            for (const ev of h.events)
                increases.push({
                    time: ev.time,
                    amount: ev.kind === "head" ? GREAT_HEALTH : ev.kind === "tick" ? TICK_HEALTH : SLIDER_PART_HEALTH,
                });
            // The slider itself: IgnoreHit, recorded at its end with no health.
            increases.push({ time: h.endTime, amount: 0 });
        } else {
            increases.push({ time: h.endTime, amount: GREAT_HEALTH });
        }
    }
    if (increases.length <= 1) return 0;
    const target = difficultyRange(
        hp,
        LAZER_TARGET_HEALTH_AT_HP_ZERO,
        LAZER_TARGET_HEALTH_AT_HP_FIVE,
        LAZER_TARGET_HEALTH_AT_HP_TEN
    );
    let adjustment = 1;
    let result = 1;
    // lazer's loop ends when its int adjustment overflows (31 doublings).
    for (let iteration = 0; iteration < LAZER_DRAIN_ITERATIONS; iteration++) {
        let health = 1;
        let lowest = 1;
        let currentBreak = 0;
        for (let i = 0; i < increases.length; i++) {
            const { time, amount } = elementAt(increases, i);
            let lastTime = i > 0 ? elementAt(increases, i - 1).time : drainStart;
            while (currentBreak < breaks.length && elementAt(breaks, currentBreak).endTime <= time) {
                // No drain across a break between two objects.
                lastTime = time;
                currentBreak++;
            }
            health -= (time - lastTime) * result;
            lowest = Math.min(lowest, health);
            health = Math.min(1, health + amount);
            if (lowest < 0) break;
        }
        if (Math.abs(lowest - target) <= LAZER_TARGET_TOLERANCE) break;
        adjustment *= 2;
        result += (1 / adjustment) * Math.sign(lowest - target);
    }
    return result;
}

/**
 * lazer LegacyDrainingHealthProcessor.ComputeDrainRate with
 * OsuLegacyHealthProcessor's increases: stable's drain search. Returns the
 * drain per ms and the HP multiplier applied to every gain.
 */
export function computeLegacyDrain(
    objects: readonly PlayableHitObject[],
    breaks: readonly BreakPeriod[],
    drainStart: number,
    hp: number,
    od: number
): { drop: number; multiplier: number } {
    const lowestHpEver = difficultyRange(
        hp,
        STABLE_LOWEST_HEALTH_AT_HP_ZERO,
        STABLE_LOWEST_HEALTH_AT_HP_FIVE,
        STABLE_LOWEST_HEALTH_AT_HP_TEN
    );
    const lowestHpEnd = difficultyRange(
        hp,
        STABLE_END_HEALTH_AT_HP_ZERO,
        STABLE_END_HEALTH_AT_HP_FIVE,
        STABLE_END_HEALTH_AT_HP_TEN
    );
    const hpRecoveryAvailable = difficultyRange(hp, STABLE_RECOVERY_AT_HP_ZERO, STABLE_RECOVERY_AT_HP_FIVE, 0);
    // Nested increases per object, before the multiplier: slider parts, and
    // a spinner's non-bonus spins (lazer's SpinsRequired + the bonus gap).
    const nested = objects.map((h) => {
        if (h.kind === "slider") return h.events.map((ev) => (ev.kind === "tick" ? TICK_HEALTH : SLIDER_PART_HEALTH));
        if (h.kind === "spinner") {
            const n = lazerSpinnerSpins(od, h.endTime - h.time).spinsRequired + BONUS_SPINS_GAP;
            return new Array<number>(n).fill(SPIN_HEALTH);
        }
        return [];
    });

    let testDrop = 0.00025;
    let multiplier = 1;
    for (let guard = 0; guard < STABLE_DRAIN_MAX_ATTEMPTS; guard++) {
        let currentHp = 1;
        let currentHpUncapped = 1;
        let lastTime = drainStart;
        let currentBreak = 0;
        let fail = false;
        const reduce = (amount: number): void => {
            currentHpUncapped = Math.max(0, currentHpUncapped - amount);
            currentHp = Math.max(0, currentHp - amount);
        };
        const increase = (amount: number): void => {
            const a = amount * multiplier;
            currentHpUncapped += a;
            currentHp = clamp01(currentHp + a);
        };
        for (let i = 0; i < objects.length; i++) {
            const hitObject = elementAt(objects, i);
            while (currentBreak < breaks.length && elementAt(breaks, currentBreak).endTime <= hitObject.time) {
                lastTime = hitObject.time;
                currentBreak++;
            }
            reduce(testDrop * (hitObject.time - lastTime));
            lastTime = hitObject.endTime;
            if (currentHp <= lowestHpEver) {
                fail = true;
                testDrop *= DROP_SHRINK;
                break;
            }
            const hpReduction = testDrop * (hitObject.endTime - hitObject.time);
            const hpOverkill = Math.max(0, hpReduction - currentHp);
            reduce(hpReduction);
            for (const amount of elementAt(nested, i)) increase(amount);
            if (hpOverkill > 0 && currentHp - hpOverkill <= lowestHpEver) {
                fail = true;
                testDrop *= DROP_SHRINK;
                break;
            }
            increase(GREAT_HEALTH);
        }
        if (!fail && currentHp < lowestHpEnd) {
            fail = true;
            testDrop *= LOW_END_DROP_SHRINK;
            multiplier *= MULTIPLIER_GROWTH;
        }
        const recovery = (currentHpUncapped - 1) / Math.max(1, objects.length);
        if (!fail && recovery < hpRecoveryAvailable) {
            fail = true;
            testDrop *= DROP_SHRINK;
            multiplier *= MULTIPLIER_GROWTH;
        }
        if (!fail && !Number.isFinite(multiplier)) return { drop: 0, multiplier: 1 };
        if (!fail) return { drop: testDrop, multiplier };
    }
    return { drop: testDrop, multiplier };
}
