/**
 * Offline star rating: osu!'s classic strain model (lazer's osu! difficulty
 * calculator before the 2021 rework). Aim and speed each accumulate a
 * decaying "strain" per object; the peak strain of every 400 ms section,
 * weighted 0.9ⁿ from the hardest down, becomes the skill's difficulty.
 *
 * Mirrors give the current official ratings for submitted maps and those
 * win when available; this fills in local and offline imports, and is
 * close enough (usually within a few tenths) to rank difficulties.
 */
import { arForPreempt, hiddenFadeOut, odForGreatWindow } from "@/beatmap/difficultyFormulas";
import type { PlayableBeatmap, PlayableHitObject, PlayableSlider } from "@/beatmap/types";
import { clamp01 } from "@/core/math";
import { partitionPoint } from "@/core/search";
import { elementAt } from "@/core/typeHelpers";
import { MILLISECONDS_PER_SECOND } from "@/core/units";

const DIFFICULTY_MULTIPLIER = 0.0675;
const SECTION_LENGTH = 400;
const DECAY_WEIGHT = 0.9;
const NORMALIZED_RADIUS = 52;
const MIN_DELTA_TIME = 50;
/** Star ratings are rounded to hundredths: multiplied by this, rounded, then divided by it. */
const STAR_RATING_ROUNDING_SCALE = 100;

/** A lazy cursor follows a slider ball only once the ball is this many circle radii away. */
const LAZY_FOLLOW_RADII = 3;
/** Floor for a slider span's duration when turning event times into progress (ms), so a 0 ms span can't divide by 0. */
const MIN_SPAN_DURATION = 1e-6;
/**
 * Small-circle bonus: below this radius (osu! px) jumps are scaled up by 1 + min(threshold − radius, cap) / divisor.
 */
const SMALL_RADIUS_THRESHOLD = 30;
const SMALL_RADIUS_BONUS_CAP = 5;
const SMALL_RADIUS_BONUS_DIVISOR = 50;
/** Shortest slider travel time the lazy cursor is credited with (ms, rate-adjusted). */
const MIN_TRAVEL_TIME = 25;
/** Distances are raised to this power before they become strain, so long jumps count slightly less than linearly. */
const DIMINISH_EXPONENT = 0.99;

/** Aim: its wide-angle bonus applies above π / this (60°), and is scaled by the multiplier. */
const AIM_ANGLE_BONUS_PI_DIVISOR = 3;
const AIM_ANGLE_BONUS_MULTIPLIER = 1.5;
/** Speed: its angle bonus applies below this many sixths of π (5π/6, 150°). */
const SPEED_ANGLE_BONUS_SIXTHS_OF_PI = 5;
const SIXTHS_PER_PI = 6;
/** Speed's angle bonus curve, 1 + sin(frequency × (begin − angle))² / divisor, before the sharp-angle cases. */
const SPEED_ANGLE_BONUS_FREQUENCY = 1.5;
const SPEED_ANGLE_BONUS_DIVISOR = 3.57;
/** Speed's bonus for angles under 90°, eased back toward 1 for objects closer than the distance below (osu! px). */
const SPEED_RIGHT_ANGLE_BONUS = 1.28;
const SPEED_ANGLE_BONUS_DISTANCE = 90;
/** Below π / this (45°), speed's sharp-angle bonus eases out with distance alone. */
const SPEED_SHARP_ANGLE_PI_DIVISOR = 4;
/** Speed strain: (1 + (bonus − 1) × share) × angle bonus × (base + bonus × spacing^exponent). */
const SPEED_BONUS_SHARE = 0.75;
const SPEED_SPACING_BASE = 0.95;
const SPEED_SPACING_EXPONENT = 3.5;

/** Per-skill strain multiplier and decay base (the fraction of strain left after a second). */
const AIM_SKILL_MULTIPLIER = 26.25;
const AIM_STRAIN_DECAY_BASE = 0.15;
const SPEED_SKILL_MULTIPLIER = 1400;
const SPEED_STRAIN_DECAY_BASE = 0.3;

interface Vec {
    x: number;
    y: number;
}

/** One object as the skills see it (lazer's OsuDifficultyHitObject). */
interface DiffObject {
    /** The hit object itself (lazer's BaseObject). */
    base: PlayableHitObject;
    spinner: boolean;
    startTime: number;
    deltaTime: number;
    strainTime: number;
    jumpDistance: number;
    travelDistance: number;
    angle: number | null;
    /** This object's own lazy slider travel in osu! px (0 unless a slider; flashlight's slider bonus). */
    selfTravel: number;
    /** lazer's TravelTime: how long the lazy cursor follows this slider (rate-adjusted, at least 25 ms). */
    travelTime: number;
}

interface LazySlider {
    end: Vec;
    travel: number;
    /** Time from the head to the last nested event (lazer's LazyTravelTime). */
    time: number;
}

/**
 * Where a lazy player's cursor leaves a slider: it only follows the ball
 * when the ball would escape a follow radius of 3 circle radii.
 */
function lazySlider(s: PlayableSlider, radius: number, cache: Map<PlayableSlider, LazySlider>): LazySlider {
    let r = cache.get(s);
    if (r) return r;
    const follow = radius * LAZY_FOLLOW_RADII;
    let end = { x: s.x, y: s.y };
    let travel = 0;
    for (let i = 1; i < s.events.length; i++) {
        const eventTime = elementAt(s.events, i).time;
        let progress = (eventTime - s.time) / Math.max(MIN_SPAN_DURATION, s.spanDuration);
        progress = progress % 2 >= 1 ? 1 - (progress % 1) : progress % 1;
        const p = s.path.pointAt(progress);
        const dx = p.x - end.x,
            dy = p.y - end.y;
        const dist = Math.hypot(dx, dy);
        if (dist > follow) {
            const move = dist - follow;
            end = { x: end.x + (dx / dist) * move, y: end.y + (dy / dist) * move };
            travel += move;
        }
    }
    const lastEvent = s.events.at(-1);
    r = { end, travel, time: lastEvent === undefined ? 0 : lastEvent.time - s.time };
    cache.set(s, r);
    return r;
}

function buildObjects(beatmap: PlayableBeatmap, rate: number): DiffObject[] {
    const objs = beatmap.hitObjects;
    const radius = beatmap.difficulty.circleRadius;
    let scale = NORMALIZED_RADIUS / radius;
    if (radius < SMALL_RADIUS_THRESHOLD) {
        scale *= 1 + Math.min(SMALL_RADIUS_THRESHOLD - radius, SMALL_RADIUS_BONUS_CAP) / SMALL_RADIUS_BONUS_DIVISOR;
    }
    const cache = new Map<PlayableSlider, LazySlider>();
    const endPos = (h: PlayableHitObject): Vec =>
        h.kind === "slider" ? lazySlider(h, radius, cache).end : { x: h.x, y: h.y };
    const out: DiffObject[] = [];
    for (let i = 1; i < objs.length; i++) {
        const current = elementAt(objs, i),
            last = elementAt(objs, i - 1),
            lastLast = i > 1 ? elementAt(objs, i - 2) : null;
        const deltaTime = (current.time - last.time) / rate;
        const lastEnd = endPos(last);
        const travelDistance = last.kind === "slider" ? lazySlider(last, radius, cache).travel * scale : 0;
        const jumpDistance = Math.hypot((current.x - lastEnd.x) * scale, (current.y - lastEnd.y) * scale);
        let angle: number | null = null;
        if (lastLast) {
            const ll = endPos(lastLast);
            const v1 = { x: ll.x - last.x, y: ll.y - last.y };
            const v2 = { x: current.x - lastEnd.x, y: current.y - lastEnd.y };
            const dot = v1.x * v2.x + v1.y * v2.y;
            const det = v1.x * v2.y - v1.y * v2.x;
            angle = Math.abs(Math.atan2(det, dot));
        }
        const own = current.kind === "slider" ? lazySlider(current, radius, cache) : null;
        out.push({
            base: current,
            spinner: current.kind === "spinner",
            startTime: current.time / rate,
            deltaTime,
            strainTime: Math.max(MIN_DELTA_TIME, deltaTime),
            jumpDistance: current.kind === "spinner" ? 0 : jumpDistance,
            travelDistance,
            angle,
            selfTravel: own ? own.travel : 0,
            travelTime: own ? Math.max(own.time / rate, MIN_TRAVEL_TIME) : 0,
        });
    }
    return out;
}

const diminish = (v: number): number => v ** DIMINISH_EXPONENT;

function aimStrain(cur: DiffObject, prev: DiffObject | null, withSliders = true): number {
    if (cur.spinner) return 0;
    const ANGLE_BONUS_BEGIN = Math.PI / AIM_ANGLE_BONUS_PI_DIVISOR;
    const TIMING_THRESHOLD = 107;
    let result = 0;
    if (prev && cur.angle !== null && cur.angle > ANGLE_BONUS_BEGIN) {
        const scale = 90;
        const angleBonus = Math.sqrt(
            Math.max(prev.jumpDistance - scale, 0) *
                Math.sin(cur.angle - ANGLE_BONUS_BEGIN) ** 2 *
                Math.max(cur.jumpDistance - scale, 0)
        );
        result =
            (AIM_ANGLE_BONUS_MULTIPLIER * diminish(Math.max(0, angleBonus))) /
            Math.max(TIMING_THRESHOLD, prev.strainTime);
    }
    const jump = diminish(cur.jumpDistance);
    const travel = withSliders ? diminish(cur.travelDistance) : 0;
    const combined = jump + travel + Math.sqrt(travel * jump);
    return Math.max(result + combined / Math.max(cur.strainTime, TIMING_THRESHOLD), combined / cur.strainTime);
}

function speedStrain(cur: DiffObject): number {
    if (cur.spinner) return 0;
    const SINGLE_SPACING = 125;
    const ANGLE_BONUS_BEGIN = (SPEED_ANGLE_BONUS_SIXTHS_OF_PI * Math.PI) / SIXTHS_PER_PI;
    const MIN_SPEED_BONUS = 75;
    const MAX_SPEED_BONUS = 45;
    const BALANCING = 40;
    const distance = Math.min(SINGLE_SPACING, cur.travelDistance + cur.jumpDistance);
    const deltaTime = Math.max(MAX_SPEED_BONUS, cur.deltaTime);
    let speedBonus = 1;
    if (deltaTime < MIN_SPEED_BONUS) speedBonus = 1 + ((MIN_SPEED_BONUS - deltaTime) / BALANCING) ** 2;
    let angleBonus = 1;
    if (cur.angle !== null && cur.angle < ANGLE_BONUS_BEGIN) {
        angleBonus =
            1 +
            Math.sin(SPEED_ANGLE_BONUS_FREQUENCY * (ANGLE_BONUS_BEGIN - cur.angle)) ** 2 / SPEED_ANGLE_BONUS_DIVISOR;
        if (cur.angle < Math.PI / 2) {
            angleBonus = SPEED_RIGHT_ANGLE_BONUS;
            if (distance < SPEED_ANGLE_BONUS_DISTANCE && cur.angle < Math.PI / SPEED_SHARP_ANGLE_PI_DIVISOR)
                angleBonus += (1 - angleBonus) * Math.min((SPEED_ANGLE_BONUS_DISTANCE - distance) / 10, 1);
            else if (distance < SPEED_ANGLE_BONUS_DISTANCE)
                angleBonus +=
                    (1 - angleBonus) *
                    Math.min((SPEED_ANGLE_BONUS_DISTANCE - distance) / 10, 1) *
                    Math.sin((Math.PI / 2 - cur.angle) / (Math.PI / SPEED_SHARP_ANGLE_PI_DIVISOR));
        }
    }
    return (
        ((1 + (speedBonus - 1) * SPEED_BONUS_SHARE) *
            angleBonus *
            (SPEED_SPACING_BASE + speedBonus * (distance / SINGLE_SPACING) ** SPEED_SPACING_EXPONENT)) /
        cur.strainTime
    );
}

/** Strain skill: peaks per 400 ms section, weighted hardest first. */
function skillValue(
    objects: DiffObject[],
    multiplier: number,
    decayBase: number,
    strainOf: (cur: DiffObject, prev: DiffObject | null) => number
): number {
    if (!objects.length) return 0;
    const decay = (ms: number) => decayBase ** (ms / MILLISECONDS_PER_SECOND);
    const peaks: number[] = [];
    let strain = 0;
    let peak = 0;
    let sectionEnd = Math.ceil(elementAt(objects, 0).startTime / SECTION_LENGTH) * SECTION_LENGTH;
    let prev: DiffObject | null = null;
    for (const cur of objects) {
        while (cur.startTime > sectionEnd) {
            peaks.push(peak);
            // The new section starts from the strain as it decayed up to its start.
            peak = prev ? strain * decay(sectionEnd - prev.startTime) : 0;
            sectionEnd += SECTION_LENGTH;
        }
        strain *= decay(cur.deltaTime);
        strain += strainOf(cur, prev) * multiplier;
        if (strain > peak) peak = strain;
        prev = cur;
    }
    peaks.push(peak);
    peaks.sort((a, b) => b - a);
    let total = 0,
        weight = 1;
    for (const p of peaks) {
        total += p * weight;
        weight *= DECAY_WEIGHT;
    }
    return total;
}

export interface StarRating {
    stars: number;
    aim: number;
    speed: number;
}

/** Star rating of a processed beatmap (mods already applied) at a playback rate. */
export function calculateDifficulty(beatmap: PlayableBeatmap, rate = 1): StarRating {
    const objects = buildObjects(beatmap, rate);
    const aim =
        Math.sqrt(skillValue(objects, AIM_SKILL_MULTIPLIER, AIM_STRAIN_DECAY_BASE, aimStrain)) * DIFFICULTY_MULTIPLIER;
    const speed =
        Math.sqrt(skillValue(objects, SPEED_SKILL_MULTIPLIER, SPEED_STRAIN_DECAY_BASE, (cur) => speedStrain(cur))) *
        DIFFICULTY_MULTIPLIER;
    const stars = aim + speed + Math.abs(aim - speed) / 2;
    return { stars: Math.round(stars * STAR_RATING_ROUNDING_SCALE) / STAR_RATING_ROUNDING_SCALE, aim, speed };
}

// ----------------------------------------------------------------------
// Difficulty attributes (what the pp formula needs)
// ----------------------------------------------------------------------

/**
 * lazer's OsuDifficultyAttributes, from the same strain model as the star
 * rating above (wosu!'s classic aim/speed skills plus lazer's flashlight
 * skill), with the counts and slider measures the current performance
 * formula reads. Times and windows are rate-adjusted.
 */
export interface OsuDifficultyAttributes {
    starRating: number;
    aimDifficulty: number;
    speedDifficulty: number;
    flashlightDifficulty: number;
    /** Aim rating without slider travel ÷ aim rating (1 when sliders add nothing). */
    sliderFactor: number;
    /** Speed objects weighted by how close their strain is to the hardest (lazer's RelevantNoteCount). */
    speedNoteCount: number;
    /** Sliders weighted by how hard they are to aim (lazer's GetDifficultSliders). */
    aimDifficultSliderCount: number;
    /** lazer's CountTopWeightedStrains for aim and speed (miss penalty). */
    aimDifficultStrainCount: number;
    speedDifficultStrainCount: number;
    approachRate: number;
    overallDifficulty: number;
    drainRate: number;
    greatHitWindow: number;
    okHitWindow: number;
    mehHitWindow: number;
    maxCombo: number;
    hitCircleCount: number;
    sliderCount: number;
    spinnerCount: number;
}

export interface AttributeOptions {
    /** Playback rate (DT/HT/NC/DC). */
    rate?: number;
    hidden?: boolean;
    flashlight?: boolean;
    relax?: boolean;
    autopilot?: boolean;
}

const FL_MAX_OPACITY_BONUS = 0.4;
const FL_HIDDEN_BONUS = 0.2;
const FL_MIN_VELOCITY = 0.5;
const FL_SLIDER_MULTIPLIER = 1.3;
const FL_MIN_ANGLE_MULTIPLIER = 0.2;
/** Flashlight strain multiplier and decay base; its section peaks are summed unweighted. */
const FL_SKILL_MULTIPLIER = 0.05;
const FL_STRAIN_DECAY_BASE = 0.15;
/** Flashlight nerfs: jumps shorter than the first range and stacked objects closer than the second (osu! px). */
const FL_SMALL_DISTANCE_RANGE = 75;
const FL_STACK_RANGE = 25;
/** Flashlight angle repeats: angles within this tolerance (radians) count, less by the falloff per object back. */
const FL_ANGLE_REPEAT_TOLERANCE = 0.02;
const FL_ANGLE_REPEAT_FALLOFF = 0.1;
/** Flashlight slider bonus: (velocity above the minimum)^exponent × travel. */
const FL_SLIDER_VELOCITY_EXPONENT = 0.5;

/** CountTopWeightedStrains: scale × logistic(10 × (strain / consistent top − midpoint)). */
const TOP_WEIGHTED_STRAIN_SCALE = 1.1;
const TOP_WEIGHTED_STRAIN_MIDPOINT = 0.88;
/** RelevantNoteCount: logistic(slope × strain / hardest − shift), so a strain at half the hardest counts half. */
const RELEVANT_STRAIN_SLOPE = 12;
const RELEVANT_STRAIN_SHIFT = 6;
/** Timed attributes recompute their aggregate counts about this many times over a map. */
const AGGREGATE_REFRESHES = 250;
/** Relax and Autopilot difficulty multipliers (the skill each mod drops is zeroed instead). */
const RELAX_AIM_MULTIPLIER = 0.9;
const RELAX_FLASHLIGHT_MULTIPLIER = 0.7;
const AUTOPILOT_SPEED_MULTIPLIER = 0.5;
const AUTOPILOT_FLASHLIGHT_MULTIPLIER = 0.4;

/** lazer's OsuDifficultyHitObject.OpacityAt: how visible `obj` is at `time` (Hidden fades it out early). */
function opacityAt(obj: PlayableHitObject, time: number, hidden: boolean, preempt: number, fadeIn: number): number {
    if (time > obj.time) return 0;
    const fadeInStart = obj.time - preempt;
    const fadedIn = clamp01((time - fadeInStart) / fadeIn);
    if (!hidden) return fadedIn;
    return Math.min(fadedIn, hiddenFadeOut(time, obj.time, preempt, fadeIn));
}

const endOf = (h: PlayableHitObject): Vec => (h.kind === "slider" ? { x: h.endX, y: h.endY } : { x: h.x, y: h.y });

/** lazer's FlashlightEvaluator: memorising distant, faded and long-slider patterns. */
function flashlightStrain(
    objects: readonly DiffObject[],
    k: number,
    hidden: boolean,
    radius: number,
    preempt: number,
    fadeIn: number
): number {
    const current = elementAt(objects, k);
    if (current.spinner) return 0;
    const scaling = NORMALIZED_RADIUS / radius;
    let smallDistNerf = 1;
    let cumulative = 0;
    let result = 0;
    let angleRepeat = 0;
    let last = current;
    for (let i = 0; i < Math.min(k, 10); i++) {
        const previous = elementAt(objects, k - 1 - i);
        cumulative += last.strainTime;
        if (!previous.spinner) {
            const end = endOf(previous.base);
            const jump = Math.hypot(current.base.x - end.x, current.base.y - end.y);
            if (i === 0) smallDistNerf = Math.min(1, jump / FL_SMALL_DISTANCE_RANGE);
            const stackNerf = Math.min(1, previous.jumpDistance / scaling / FL_STACK_RANGE);
            const opacityBonus =
                1 + FL_MAX_OPACITY_BONUS * (1 - opacityAt(current.base, previous.base.time, hidden, preempt, fadeIn));
            result += (stackNerf * opacityBonus * scaling * jump) / cumulative;
            if (
                previous.angle !== null &&
                current.angle !== null &&
                Math.abs(previous.angle - current.angle) < FL_ANGLE_REPEAT_TOLERANCE
            )
                angleRepeat += Math.max(1 - FL_ANGLE_REPEAT_FALLOFF * i, 0);
        }
        last = previous;
    }
    result = (smallDistNerf * result) ** 2;
    if (hidden) result *= 1 + FL_HIDDEN_BONUS;
    result *= FL_MIN_ANGLE_MULTIPLIER + (1 - FL_MIN_ANGLE_MULTIPLIER) / (angleRepeat + 1);
    let sliderBonus = 0;
    if (current.base.kind === "slider") {
        const travel = current.selfTravel;
        sliderBonus =
            Math.max(0, travel / current.travelTime - FL_MIN_VELOCITY) ** FL_SLIDER_VELOCITY_EXPONENT * travel;
        if (current.base.slides > 1) sliderBonus /= current.base.slides;
    }
    return result + sliderBonus * FL_SLIDER_MULTIPLIER;
}

/** Insert into a descending array. */
function insertDescending(values: number[], value: number): void {
    values.splice(
        partitionPoint(values.length, (index) => elementAt(values, index) >= value),
        0,
        value
    );
}

const logistic = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * One strain skill fed an object at a time (the same maths as skillValue,
 * so any prefix of the map can be valued: lazer's timed attributes).
 */
class IncrementalSkill {
    readonly strains: number[] = [];
    maxStrain = 0;
    private strain = 0;
    private peak = 0;
    private sectionEnd = NaN;
    private prevTime = NaN;
    private readonly peaks: number[] = [];

    constructor(
        private readonly multiplier: number,
        private readonly decayBase: number,
        private readonly weighted = true
    ) {}

    private decay(ms: number): number {
        return this.decayBase ** (ms / MILLISECONDS_PER_SECOND);
    }

    process(cur: DiffObject, value: number): number {
        if (Number.isNaN(this.sectionEnd)) this.sectionEnd = Math.ceil(cur.startTime / SECTION_LENGTH) * SECTION_LENGTH;
        while (cur.startTime > this.sectionEnd) {
            insertDescending(this.peaks, this.peak);
            this.peak = Number.isNaN(this.prevTime) ? 0 : this.strain * this.decay(this.sectionEnd - this.prevTime);
            this.sectionEnd += SECTION_LENGTH;
        }
        this.strain *= this.decay(cur.deltaTime);
        this.strain += value * this.multiplier;
        if (this.strain > this.peak) this.peak = this.strain;
        this.prevTime = cur.startTime;
        this.strains.push(this.strain);
        if (this.strain > this.maxStrain) this.maxStrain = this.strain;
        return this.strain;
    }

    /** Section peaks hardest first, weighted 0.9ⁿ (flashlight: summed unweighted). */
    difficultyValue(): number {
        if (!this.strains.length) return 0;
        let total = 0;
        let weight = 1;
        let merged = false;
        const add = (p: number) => {
            total += this.weighted ? p * weight : p;
            weight *= DECAY_WEIGHT;
        };
        for (const p of this.peaks) {
            if (!merged && this.peak >= p) {
                add(this.peak);
                merged = true;
            }
            add(p);
        }
        if (!merged) add(this.peak);
        return total;
    }

    /** lazer's OsuStrainSkill.CountTopWeightedStrains. */
    countTopWeighted(difficulty: number): number {
        if (!this.strains.length) return 0;
        const consistentTop = difficulty / 10;
        if (consistentTop === 0) return this.strains.length;
        let sum = 0;
        for (const s of this.strains) {
            sum += TOP_WEIGHTED_STRAIN_SCALE / (1 + Math.exp(-10 * (s / consistentTop - TOP_WEIGHTED_STRAIN_MIDPOINT)));
        }
        return sum;
    }
}

/** lazer's RelevantNoteCount / GetDifficultSliders: strains near the hardest count fully. */
function relevantCount(strains: readonly number[], max: number): number {
    if (!strains.length || max === 0) return 0;
    let sum = 0;
    for (const s of strains) sum += logistic((s / max) * RELEVANT_STRAIN_SLOPE - RELEVANT_STRAIN_SHIFT);
    return sum;
}

function comboOf(h: PlayableHitObject): number {
    return h.kind === "slider" ? h.events.length : 1;
}

/**
 * Difficulty attributes after each object (lazer's timed difficulty
 * attributes): `[i]` describes the map cut off after object i, which is
 * what the live pp counter values the judged part of a play against.
 * The aggregate counts (strain counts, speed note and difficult slider
 * counts) are recomputed every `ceil(n / 250)` objects and at the end,
 * which keeps long maps fast; the last entry is the full map's.
 */
export function calculateTimedAttributes(beatmap: PlayableBeatmap, opts: AttributeOptions): OsuDifficultyAttributes[] {
    const rate = opts.rate ?? 1;
    const hidden = !!opts.hidden;
    const flashlight = !!opts.flashlight;
    const objs = beatmap.hitObjects;
    const d = beatmap.difficulty;
    const objects = buildObjects(beatmap, rate);
    const aim = new IncrementalSkill(AIM_SKILL_MULTIPLIER, AIM_STRAIN_DECAY_BASE);
    const aimNoSliders = new IncrementalSkill(AIM_SKILL_MULTIPLIER, AIM_STRAIN_DECAY_BASE);
    const speed = new IncrementalSkill(SPEED_SKILL_MULTIPLIER, SPEED_STRAIN_DECAY_BASE);
    const fl = new IncrementalSkill(FL_SKILL_MULTIPLIER, FL_STRAIN_DECAY_BASE, false);
    const sliderStrains: number[] = [];
    let maxSliderStrain = 0;

    const great = d.hitWindows.great / rate;
    const preempt = d.preempt / rate;
    const base = {
        approachRate: arForPreempt(preempt),
        overallDifficulty: odForGreatWindow(great),
        drainRate: d.hp,
        greatHitWindow: great,
        okHitWindow: d.hitWindows.ok / rate,
        mehHitWindow: d.hitWindows.meh / rate,
    };
    const out: OsuDifficultyAttributes[] = [];
    const stride = Math.max(1, Math.ceil(objs.length / AGGREGATE_REFRESHES));
    let counts = { circles: 0, sliders: 0, spinners: 0, combo: 0 };
    let aggregates = { speedNotes: 0, difficultSliders: 0, aimStrains: 0, speedStrains: 0 };
    for (let i = 0; i < objs.length; i++) {
        const hitObject = elementAt(objs, i);
        counts = {
            circles: counts.circles + (hitObject.kind === "circle" ? 1 : 0),
            sliders: counts.sliders + (hitObject.kind === "slider" ? 1 : 0),
            spinners: counts.spinners + (hitObject.kind === "spinner" ? 1 : 0),
            combo: counts.combo + comboOf(hitObject),
        };
        if (i > 0) {
            const k = i - 1;
            // buildObjects starts at the second hit object, so objects[k] is hit object i.
            const current = elementAt(objects, k);
            const previous = k > 0 ? elementAt(objects, k - 1) : null;
            const currentAimStrain = aim.process(current, aimStrain(current, previous));
            if (current.base.kind === "slider") {
                sliderStrains.push(currentAimStrain);
                if (currentAimStrain > maxSliderStrain) maxSliderStrain = currentAimStrain;
            }
            aimNoSliders.process(current, aimStrain(current, previous, false));
            speed.process(current, speedStrain(current));
            if (flashlight)
                fl.process(current, flashlightStrain(objects, k, hidden, d.circleRadius, d.preempt, d.fadeIn));
        }
        const aimValue = aim.difficultyValue();
        const speedValue = speed.difficultyValue();
        if (i % stride === 0 || i === objs.length - 1) {
            aggregates = {
                speedNotes: relevantCount(speed.strains, speed.maxStrain),
                difficultSliders: relevantCount(sliderStrains, maxSliderStrain),
                aimStrains: aim.countTopWeighted(aimValue),
                speedStrains: speed.countTopWeighted(speedValue),
            };
        }
        let aimRating = Math.sqrt(aimValue) * DIFFICULTY_MULTIPLIER;
        const aimNoSlidersRating = Math.sqrt(aimNoSliders.difficultyValue()) * DIFFICULTY_MULTIPLIER;
        let speedRating = Math.sqrt(speedValue) * DIFFICULTY_MULTIPLIER;
        let flRating = flashlight ? Math.sqrt(fl.difficultyValue()) * DIFFICULTY_MULTIPLIER : 0;
        const sliderFactor = aimRating > 0 ? aimNoSlidersRating / aimRating : 1;
        // Classic star rating, before the mod adjustments (as calculateDifficulty).
        const stars = aimRating + speedRating + Math.abs(aimRating - speedRating) / 2;
        if (opts.relax) {
            aimRating *= RELAX_AIM_MULTIPLIER;
            speedRating = 0;
            flRating *= RELAX_FLASHLIGHT_MULTIPLIER;
        } else if (opts.autopilot) {
            speedRating *= AUTOPILOT_SPEED_MULTIPLIER;
            aimRating = 0;
            flRating *= AUTOPILOT_FLASHLIGHT_MULTIPLIER;
        }
        out.push({
            starRating: Math.round(stars * STAR_RATING_ROUNDING_SCALE) / STAR_RATING_ROUNDING_SCALE,
            aimDifficulty: aimRating,
            speedDifficulty: speedRating,
            flashlightDifficulty: flRating,
            sliderFactor,
            speedNoteCount: aggregates.speedNotes,
            aimDifficultSliderCount: aggregates.difficultSliders,
            aimDifficultStrainCount: aggregates.aimStrains,
            speedDifficultStrainCount: aggregates.speedStrains,
            ...base,
            maxCombo: counts.combo,
            hitCircleCount: counts.circles,
            sliderCount: counts.sliders,
            spinnerCount: counts.spinners,
        });
    }
    return out;
}
