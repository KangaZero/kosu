import type { PlayableBeatmap } from "@/beatmap/types";
import { clamp, mulberry32 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import type { HUDState } from "@/gameplay/hud/HUDOverlay";
import type { LiveScoreStats } from "@/gameplay/hud/livePerformance";
import type { GameplayButton } from "@/gameplay/input/GameplayInput";
import { lazerGrade } from "@/gameplay/scoring/grades";
import { RESULT_VALUE, resultForError } from "@/gameplay/scoring/ScoreProcessor";

const PREVIEW_SEED = 7;
/** The simulated player's timing: errors centre on this (ms, slightly early)… */
const PREVIEW_MEAN_ERROR_MS = -2;
/** …with this standard deviation (ms). */
const PREVIEW_ERROR_SPREAD_MS = 14;
/** The loop starts this long before the first object (ms); the HUD's intro starts there too. */
export const PREVIEW_LEAD_IN_MS = 1500;
/** The loop runs on this long after the last object (ms) before it restarts. */
const PREVIEW_TAIL_MS = 1500;
/** The shortest span the loop treats a beatmap as lasting, first object to last (ms). */
const MIN_PLAY_SPAN_MS = 1000;
/** The first frame starts this fraction (0–1) of the way into the map… */
const OPENING_SKIP_FRACTION = 0.3;
/** …but never more than this far in (ms). */
const OPENING_SKIP_MAX_MS = 15000;
/** Box–Muller's lowest uniform sample, so its logarithm stays finite. */
const MIN_UNIFORM_SAMPLE = 1e-9;
/** Chance (0–1) that the simulated player misses a circle or slider. */
const MISS_CHANCE = 0.015;
/** Health (0–1) never drops below this, so the preview never fails. */
const MIN_HEALTH = 0.05;
/** Health (0–1) lost on a miss. */
const MISS_HEALTH_LOSS = 0.12;
/** Health (0–1) gained on a great, and on an ok or meh. */
const GREAT_HEALTH_GAIN = 0.06;
const HIT_HEALTH_GAIN = 0.02;
/** Health (0–1) drained per millisecond of play. */
const HEALTH_DRAIN_PER_MS = 0.00002;
/** Each combo step past the first adds 1/this of a judgement's value to its score. */
const COMBO_SCORE_DIVISOR = 25;
/** Score for each slider part (ticks, repeats, tail) after the head. */
const SLIDER_PART_SCORE = 30;
/** A key stays down for the object's length plus this (ms)… */
const KEY_HOLD_EXTRA_MS = 60;
/** …but no longer than this (ms). */
const KEY_HOLD_MAX_MS = 90;

export interface SimEvents {
    /** Hit errors of objects hit this step (the error meters). */
    hits: number[];
    /** Successful judgements this step (the health bar's flash). */
    judgements: number;
    /** The play restarted (looped). */
    restarted: boolean;
}

/**
 * The skin editor's stand-in for gameplay (lazer shows a paused or looping
 * gameplay preview): the selected beatmap plays out silently with a
 * plausible, seeded run of judgements, so every HUD component has live
 * values to show (score rolling, combo, health, keys, hit errors, the
 * progress bar, unstable rate, live pp). Loops back to the start.
 */
export class PreviewSimulation {
    private time: number;
    private next = 0;
    /** Seeded, so the preview plays the same every loop. */
    private random = mulberry32(PREVIEW_SEED);
    private readonly start: number;
    private readonly end: number;
    readonly errors: number[] = [];
    private score = 0;
    private combo = 0;
    private maxCombo = 0;
    private hp = 1;
    private readonly stats: LiveScoreStats = {
        great: 0,
        ok: 0,
        meh: 0,
        miss: 0,
        maxCombo: 0,
        accuracy: 1,
        sliderEndsJudged: 0,
        sliderEndsHit: 0,
        tickMisses: 0,
    };
    private readonly down: Record<GameplayButton, boolean> = { K1: false, K2: false, M1: false, M2: false };
    private readonly counts: Record<GameplayButton, number> = { K1: 0, K2: 0, M1: 0, M2: 0 };
    private releaseAt = 0;
    private button: GameplayButton = "K1";

    constructor(private readonly beatmap: PlayableBeatmap) {
        this.start = beatmap.startTime - PREVIEW_LEAD_IN_MS;
        this.end = Math.max(beatmap.endTime, beatmap.startTime + MIN_PLAY_SPAN_MS) + PREVIEW_TAIL_MS;
        // Start a little into the map, so the first frame already has something to show.
        this.time = this.start;
        this.reset();
        this.advance(
            Math.min(OPENING_SKIP_MAX_MS, (beatmap.endTime - beatmap.startTime) * OPENING_SKIP_FRACTION) +
                PREVIEW_LEAD_IN_MS
        );
    }

    private reset(): void {
        this.time = this.start;
        this.next = 0;
        this.random = mulberry32(PREVIEW_SEED);
        this.errors.length = 0;
        this.score = this.combo = this.maxCombo = 0;
        this.hp = 1;
        Object.assign(this.stats, {
            great: 0,
            ok: 0,
            meh: 0,
            miss: 0,
            maxCombo: 0,
            accuracy: 1,
            sliderEndsJudged: 0,
            sliderEndsHit: 0,
            tickMisses: 0,
        });
        for (const b of ["K1", "K2", "M1", "M2"] as const) {
            this.down[b] = false;
            this.counts[b] = 0;
        }
    }

    /** Standard normal sample (Box–Muller). */
    private gaussian(): number {
        const u = Math.max(MIN_UNIFORM_SAMPLE, this.random());
        return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.random());
    }

    /** Move the clock on by `dt` ms; judge the objects passed. */
    advance(dt: number): SimEvents {
        const ev: SimEvents = { hits: [], judgements: 0, restarted: false };
        this.time += dt;
        if (this.time > this.end) {
            this.reset();
            ev.restarted = true;
        }
        const objs = this.beatmap.hitObjects;
        const d = this.beatmap.difficulty;
        const s = this.stats;
        while (this.next < objs.length && elementAt(objs, this.next).time <= this.time) {
            const h = elementAt(objs, this.next++);
            // A steady player, judged by the map's windows; a few misses.
            const miss = h.kind !== "spinner" && this.random() < MISS_CHANCE;
            const mehWindow = d.hitWindows.meh;
            const error = clamp(
                PREVIEW_MEAN_ERROR_MS + this.gaussian() * PREVIEW_ERROR_SPREAD_MS,
                -mehWindow,
                mehWindow
            );
            // Clamped to the meh window, so the timing always earns a judgement.
            const timedResult = resultForError(error, d.hitWindows) ?? "meh";
            const result = h.kind === "spinner" ? "great" : miss ? "miss" : timedResult;
            if (result === "miss") {
                s.miss++;
                this.combo = 0;
                this.hp = Math.max(MIN_HEALTH, this.hp - MISS_HEALTH_LOSS);
            } else {
                if (h.kind !== "spinner") {
                    this.errors.push(error);
                    ev.hits.push(error);
                }
                if (result === "great") s.great++;
                else if (result === "ok") s.ok++;
                else s.meh++;
                const parts = h.kind === "slider" ? h.events.length : 1;
                this.combo += parts;
                this.maxCombo = Math.max(this.maxCombo, this.combo);
                const value = RESULT_VALUE[result];
                this.score +=
                    value * (1 + Math.max(0, this.combo - 1) / COMBO_SCORE_DIVISOR) + (parts - 1) * SLIDER_PART_SCORE;
                this.hp = Math.min(1, this.hp + (result === "great" ? GREAT_HEALTH_GAIN : HIT_HEALTH_GAIN));
                ev.judgements++;
            }
            if (h.kind === "slider") {
                s.sliderEndsJudged++;
                if (result !== "miss") s.sliderEndsHit++;
            }
            if (h.kind !== "spinner") {
                this.button = this.button === "K1" ? "K2" : "K1";
                this.counts[this.button]++;
                this.down[this.button] = true;
                this.releaseAt = this.time + Math.min(KEY_HOLD_MAX_MS, h.endTime - h.time + KEY_HOLD_EXTRA_MS);
            }
        }
        if (this.time >= this.releaseAt) this.down.K1 = this.down.K2 = false;
        this.hp = Math.max(MIN_HEALTH, this.hp - dt * HEALTH_DRAIN_PER_MS);
        const judged = s.great + s.ok + s.meh + s.miss;
        s.accuracy = judged
            ? (RESULT_VALUE.great * s.great + RESULT_VALUE.ok * s.ok + RESULT_VALUE.meh * s.meh) /
              (RESULT_VALUE.great * judged)
            : 1;
        s.maxCombo = this.maxCombo;
        return ev;
    }

    state(rate: number): HUDState {
        const s = this.stats;
        return {
            time: this.time,
            rate,
            score: Math.round(this.score),
            accuracy: s.accuracy,
            combo: this.combo,
            maxCombo: this.maxCombo,
            hp: this.hp,
            grade: lazerGrade(s.accuracy, s.miss, false),
            down: this.down,
            counts: this.counts,
            playing: false,
            stats: { ...s },
            hitErrors: this.errors,
        };
    }
}
