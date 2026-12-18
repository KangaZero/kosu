/**
 * BeatmapData + mods -> PlayableBeatmap.
 *
 * Mirrors lazer's playable-beatmap pipeline: difficulty mods first, then
 * Hard Rock's vertical flip (before paths, so the flipped control points
 * build the path), then paths and nested slider events, then stacking
 * with the modded AR/CS, and finally combo numbering. The input is never
 * mutated: retries reprocess the same decoded data.
 */

import { buildControlPointTimeline } from "@/beatmap/controlPoints";
import { createSliderPath, offsetSliderPath } from "@/beatmap/curves";
import { fadeInForPreempt, hitWindowsForOd, preemptForAr } from "@/beatmap/difficultyFormulas";
import type {
    BeatmapData,
    ControlPoint,
    DifficultyAttributes,
    HitObjectData,
    PlayableBeatmap,
    PlayableHitObject,
    PlayableSlider,
    SliderEvent,
    SliderEventKind,
    SliderPath,
} from "@/beatmap/types";
import type { Vec2 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { adjustDifficulty, type ModSet } from "@/gameplay/mods";
import type { GameplayMechanics } from "@/gameplay/scoring/mechanics";

export const PLAYFIELD_WIDTH = 512;
export const PLAYFIELD_HEIGHT = 384;

/** The highest combo a playable beatmap allows: one per circle and spinner, one per slider event (head, ticks, repeats, tail). */
export function maxComboOf(beatmap: Pick<PlayableBeatmap, "hitObjects">): number {
    return beatmap.hitObjects.reduce(
        (combo, object) => combo + (object.kind === "slider" ? object.events.length : 1),
        0
    );
}

/** Legacy tail judgement happens this long before the slider's true end. */
export const LEGACY_LAST_TICK_OFFSET = 36;
/**
 * Where a slider's tail event sits:
 *  - `legacy`: stable's last tick, at max(start + duration / 2, end − 36 ms),
 *    judged once at that instant (osu!stable; also what difficulty uses);
 *  - `lazer`: the true end; lazer judges it from 36 ms before the end
 *    (DrawableSliderTail / SliderInputManager.TryJudgeNestedObject).
 */
export type SliderTailMode = "legacy" | "lazer";
const STACK_DISTANCE = 3;
const BASE_SCORING_DISTANCE = 100;
/** Event generation guard for edited/corrupt maps (lazer's max_length). */
const MAX_SLIDER_LENGTH = 100000;
/** Object scale from CS: (1 − shrink × (CS − midpoint) / half range) / 2, the half range mapping CS 0–10 to ±1. */
const CS_SCALE_SHRINK = 0.7;
const DIFFICULTY_MIDPOINT = 5;
const DIFFICULTY_HALF_RANGE = 5;
/** Circle radius (osu! px) at CS 0, and how much each CS point takes off it. */
const CIRCLE_RADIUS_AT_CS_ZERO = 54.4;
const CIRCLE_RADIUS_PER_CS = 4.48;
/** Each stack level shifts an object up and left by this many osu! px, times the object scale. */
const STACK_OFFSET_STEP = 6.4;
/** From this .osu format version on, tick spacing includes slider velocity. */
const TICK_VELOCITY_FORMAT = 8;
/** From this .osu format version on, stacking uses the current algorithm (older maps the old one). */
const MODERN_STACKING_FORMAT = 6;
/** Slider path lengths (osu! px) up to this count as zero length. */
const ZERO_PATH_LENGTH = 1e-7;

export const DEFAULT_COMBO_COLORS: readonly number[] = [
    (96 << 16) | (159 << 8) | 159,
    (192 << 16) | (192 << 8) | 192,
    (128 << 16) | (255 << 8) | 255,
    (139 << 16) | (191 << 8) | 222,
];

export function difficultyAttributes(d: { cs: number; ar: number; od: number; hp: number }): DifficultyAttributes {
    const preempt = preemptForAr(d.ar);
    const scale = (1 - (CS_SCALE_SHRINK * (d.cs - DIFFICULTY_MIDPOINT)) / DIFFICULTY_HALF_RANGE) / 2;
    return {
        cs: d.cs,
        ar: d.ar,
        od: d.od,
        hp: d.hp,
        circleRadius: CIRCLE_RADIUS_AT_CS_ZERO - CIRCLE_RADIUS_PER_CS * d.cs,
        preempt,
        fadeIn: fadeInForPreempt(preempt),
        hitWindows: hitWindowsForOd(d.od),
        stackOffset: -STACK_OFFSET_STEP * scale,
    };
}

export interface SliderTiming {
    velocity: number;
    spanDuration: number;
    duration: number;
    tickDistance: number;
}

export function sliderTiming(
    data: BeatmapData,
    control: ControlPoint,
    length: number,
    slides: number,
    unclampedBeatLength = false
): SliderTiming {
    const scoringDistance = BASE_SCORING_DISTANCE * data.difficulty.sliderMultiplier * control.sliderVelocity;
    const beatLength =
        unclampedBeatLength && control.rawBeatLength !== undefined ? control.rawBeatLength : control.beatLength;
    const velocity = scoringDistance / beatLength;
    // Before v8, stable computed tick spacing without slider velocity.
    const tickMultiplier = data.formatVersion < TICK_VELOCITY_FORMAT ? 1 / control.sliderVelocity : 1;
    // A NaN inherited point turns ticks off (lazer: TickDistance = ∞).
    const tickDistance =
        control.generateTicks === false
            ? Infinity
            : (scoringDistance / data.difficulty.sliderTickRate) * tickMultiplier;
    const spanDuration = velocity > 0 ? length / velocity : 0;
    return { velocity, spanDuration, duration: spanDuration * slides, tickDistance };
}

export interface SliderEventDescriptor {
    kind: SliderEventKind;
    time: number;
    spanIndex: number;
    pathProgress: number;
}

/**
 * Port of lazer's SliderEventGenerator. The tail is either the legacy last
 * tick (stable) or lazer's tail at the true end (see SliderTailMode).
 */
export function generateSliderEvents(
    startTime: number,
    spanDuration: number,
    velocity: number,
    tickDistance: number,
    totalDistance: number,
    slides: number,
    tail: SliderTailMode
): SliderEventDescriptor[] {
    const length = Math.min(MAX_SLIDER_LENGTH, totalDistance);
    const tickDist = Math.min(Math.max(tickDistance, 0), length);
    const minDistanceFromEnd = velocity * 10;
    const events: SliderEventDescriptor[] = [{ kind: "head", time: startTime, spanIndex: 0, pathProgress: 0 }];

    for (let span = 0; span < slides; span++) {
        const spanStart = startTime + span * spanDuration;
        const reversed = span % 2 === 1;
        if (tickDist > 0) {
            const ticks: SliderEventDescriptor[] = [];
            for (let d = tickDist; d <= length; d += tickDist) {
                if (d >= length - minDistanceFromEnd) break;
                // Ticks are placed from the path start so repeat spans
                // mirror the first span exactly.
                const pathProgress = d / length;
                const timeProgress = reversed ? 1 - pathProgress : pathProgress;
                ticks.push({
                    kind: "tick",
                    time: spanStart + timeProgress * spanDuration,
                    spanIndex: span,
                    pathProgress,
                });
            }
            if (reversed) ticks.reverse();
            for (const t of ticks) events.push(t);
        }
        if (span < slides - 1) {
            events.push({
                kind: "repeat",
                time: spanStart + spanDuration,
                spanIndex: span,
                pathProgress: (span + 1) % 2,
            });
        }
    }

    const totalDuration = slides * spanDuration;
    const finalSpanStart = startTime + (slides - 1) * spanDuration;
    const tailTime =
        tail === "lazer"
            ? startTime + totalDuration
            : Math.max(startTime + totalDuration / 2, finalSpanStart + spanDuration - LEGACY_LAST_TICK_OFFSET);
    events.push({ kind: "tail", time: tailTime, spanIndex: slides - 1, pathProgress: slides % 2 });

    // The tail precedes ticks in the last 36ms; keep a stable time order.
    events.sort((a, b) => a.time - b.time);
    return events;
}

/** Number of tick events for a slider (used by summaries without paths). */
export function countSliderTicks(length: number, velocity: number, tickDistance: number, slides: number): number {
    const len = Math.min(MAX_SLIDER_LENGTH, length);
    const tickDist = Math.min(Math.max(tickDistance, 0), len);
    if (!(tickDist > 0)) return 0;
    const minDistanceFromEnd = velocity * 10;
    let perSpan = 0;
    for (let d = tickDist; d <= len; d += tickDist) {
        if (d >= len - minDistanceFromEnd) break;
        perSpan++;
    }
    return perSpan * slides;
}

// ---------------------------------------------------------------------------
// Stacking
// ---------------------------------------------------------------------------

interface StackItem {
    kind: HitObjectData["kind"];
    time: number;
    endTime: number;
    x: number;
    y: number;
    endX: number;
    endY: number;
    stackHeight: number;
}

const distance = (ax: number, ay: number, bx: number, by: number): number => Math.hypot(ax - bx, ay - by);

/** lazer OsuBeatmapProcessor.applyStacking (beatmap version >= 6). */
export function applyStacking(items: StackItem[], preempt: number, stackLeniency: number): void {
    const stackThreshold = preempt * stackLeniency;
    const startIndex = 0;
    let extendedStartIndex = startIndex;
    for (let i = items.length - 1; i > startIndex; i--) {
        let n = i;
        let objectI = elementAt(items, i);
        if (objectI.stackHeight !== 0 || objectI.kind === "spinner") continue;

        if (objectI.kind === "circle") {
            while (--n >= 0) {
                const objectN = elementAt(items, n);
                if (objectN.kind === "spinner") continue;
                if (objectI.time - objectN.endTime > stackThreshold) break;
                if (n < extendedStartIndex) {
                    objectN.stackHeight = 0;
                    extendedStartIndex = n;
                }
                // Circles under the end of a slider stack down-right
                // (negative) so they stay visible below the slider end.
                if (
                    objectN.kind === "slider" &&
                    distance(objectN.endX, objectN.endY, objectI.x, objectI.y) < STACK_DISTANCE
                ) {
                    const offset = objectI.stackHeight - objectN.stackHeight + 1;
                    for (let j = n + 1; j <= i; j++) {
                        const objectJ = elementAt(items, j);
                        if (distance(objectN.endX, objectN.endY, objectJ.x, objectJ.y) < STACK_DISTANCE)
                            objectJ.stackHeight -= offset;
                    }
                    break;
                }
                if (distance(objectN.x, objectN.y, objectI.x, objectI.y) < STACK_DISTANCE) {
                    objectN.stackHeight = objectI.stackHeight + 1;
                    objectI = objectN;
                }
            }
        } else if (objectI.kind === "slider") {
            while (--n >= startIndex) {
                const objectN = elementAt(items, n);
                if (objectN.kind === "spinner") continue;
                if (objectI.time - objectN.time > stackThreshold) break;
                if (distance(objectN.endX, objectN.endY, objectI.x, objectI.y) < STACK_DISTANCE) {
                    objectN.stackHeight = objectI.stackHeight + 1;
                    objectI = objectN;
                }
            }
        }
    }
}

/** lazer OsuBeatmapProcessor.applyStackingOld (beatmap version < 6). */
export function applyStackingOld(items: StackItem[], preempt: number, stackLeniency: number): void {
    const stackThreshold = preempt * stackLeniency;
    for (let i = 0; i < items.length; i++) {
        const current = elementAt(items, i);
        if (current.stackHeight !== 0 && current.kind !== "slider") continue;
        let startTime = current.endTime;
        let sliderStack = 0;
        for (let j = i + 1; j < items.length; j++) {
            const laterObject = elementAt(items, j);
            if (laterObject.time - stackThreshold > startTime) break;
            // Stable used the inner object's start time here (its end time
            // was never computed), which lazer reproduces.
            if (distance(laterObject.x, laterObject.y, current.x, current.y) < STACK_DISTANCE) {
                current.stackHeight++;
                startTime = laterObject.time;
            } else if (distance(laterObject.x, laterObject.y, current.endX, current.endY) < STACK_DISTANCE) {
                sliderStack++;
                laterObject.stackHeight -= sliderStack;
                startTime = laterObject.time;
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Combo numbering
// ---------------------------------------------------------------------------

export interface ComboInfo {
    newCombo: boolean;
    comboNumber: number;
    comboColorIndex: number;
    lastInCombo: boolean;
}

/**
 * Spinners never start a combo themselves (or advance the colour); their
 * new-combo flag and skip carry over to the next object, which always
 * starts a new combo. The first object always starts one.
 */
export function computeCombos(objects: readonly HitObjectData[]): ComboInfo[] {
    const out: ComboInfo[] = new Array(objects.length);
    let colorIndex = 0;
    let comboNumber = 0;
    let forceNewCombo = true;
    let pendingSkip = 0;
    for (let i = 0; i < objects.length; i++) {
        const hitObject = elementAt(objects, i);
        if (hitObject.kind === "spinner") {
            if (hitObject.newCombo) pendingSkip += hitObject.comboSkip;
            forceNewCombo = true;
            comboNumber++;
            out[i] = { newCombo: false, comboNumber, comboColorIndex: colorIndex, lastInCombo: false };
            continue;
        }
        const newCombo = hitObject.newCombo || forceNewCombo;
        if (newCombo) {
            colorIndex += 1 + hitObject.comboSkip + pendingSkip;
            comboNumber = 0;
        }
        forceNewCombo = false;
        pendingSkip = 0;
        comboNumber++;
        out[i] = { newCombo, comboNumber, comboColorIndex: colorIndex, lastInCombo: false };
    }
    for (let i = 0; i < out.length; i++) {
        elementAt(out, i).lastInCombo = i === out.length - 1 || elementAt(out, i + 1).newCombo;
    }
    return out;
}

// ---------------------------------------------------------------------------
// Pipeline
// ---------------------------------------------------------------------------

interface Geometry {
    head: Vec2;
    path: SliderPath | null;
    timing: { velocity: number; spanDuration: number; duration: number; tickDistance: number } | null;
    endTime: number;
    slides: number;
}

/**
 * lazer's ConvertHitObjectParser drops the repeats of zero-length sliders:
 * stable never judged them, so they'd be free combo (or a stream of misses).
 */
function effectiveSlides(slides: number, pathLength: number): number {
    return Math.abs(pathLength) <= ZERO_PATH_LENGTH ? 1 : slides;
}

/** Keep the first and last node's sounds when a slider's repeats are dropped. */
function edgeList<T>(list: readonly T[] | undefined, slides: number, rawSlides: number): T[] {
    const l = list ?? [];
    if (slides === rawSlides || l.length < 2) return l.slice();
    return [elementAt(l, 0), elementAt(l, Math.min(l.length - 1, rawSlides))];
}

export interface PlayableOptions {
    /** Slider tail placement (default `legacy`, which difficulty calculation expects). */
    sliderTail?: SliderTailMode;
    /**
     * Time sliders with the red line's unclamped beat length (stable).
     * lazer clamps beat lengths to 6 ms, which turns Aspire's 1E-298 "instant"
     * sliders into seconds-long ones flying off-screen with hundreds of ticks.
     */
    unclampedBeatLength?: boolean;
}

/** The processing options for a mechanics setting. */
export function playableOptions(mechanics: GameplayMechanics): PlayableOptions {
    return mechanics === "lazer" ? { sliderTail: "lazer" } : { sliderTail: "legacy", unclampedBeatLength: true };
}

export function buildPlayableBeatmap(data: BeatmapData, mods: ModSet, options: PlayableOptions = {}): PlayableBeatmap {
    const raw = data.difficulty;
    const adjusted = adjustDifficulty(
        { cs: raw.circleSize, ar: raw.approachRate, od: raw.overallDifficulty, hp: raw.hpDrainRate },
        mods
    );
    const difficulty = difficultyAttributes(adjusted);
    const timeline = buildControlPointTimeline(data.timingPoints, data.general.sampleSet);
    const flip = mods.has("HR");
    const flipY = (y: number): number => (flip ? PLAYFIELD_HEIGHT - y : y);

    const objects = data.hitObjects;
    const geometry: Geometry[] = new Array(objects.length);
    const items: StackItem[] = new Array(objects.length);

    for (let i = 0; i < objects.length; i++) {
        const hitObject = elementAt(objects, i);
        const head = { x: hitObject.x, y: flipY(hitObject.y) };
        const control = timeline.at(hitObject.time);
        let path: SliderPath | null = null;
        let timing: Geometry["timing"] = null;
        let endTime = hitObject.time;
        let endX = head.x;
        let endY = head.y;
        let slides = 1;
        if (hitObject.kind === "slider") {
            const controlPoints = (hitObject.controlPoints ?? []).map((point) => ({ x: point.x, y: flipY(point.y) }));
            path = createSliderPath(head, hitObject.curveType ?? "B", controlPoints, hitObject.pixelLength ?? 0);
            slides = effectiveSlides(hitObject.slides ?? 1, path.length);
            timing = sliderTiming(data, control, path.length, slides, options.unclampedBeatLength ?? false);
            endTime = hitObject.time + timing.duration;
            const end = path.pointAt(slides % 2 === 1 ? 1 : 0);
            endX = end.x;
            endY = end.y;
        } else if (hitObject.kind === "spinner") {
            endTime = Math.max(hitObject.endTime ?? hitObject.time + 1, hitObject.time + 1);
        }
        geometry[i] = { head, path, timing, endTime, slides };
        items[i] = {
            kind: hitObject.kind,
            time: hitObject.time,
            endTime,
            x: head.x,
            y: head.y,
            endX,
            endY,
            stackHeight: 0,
        };
    }

    if (data.formatVersion >= MODERN_STACKING_FORMAT)
        applyStacking(items, difficulty.preempt, data.general.stackLeniency);
    else applyStackingOld(items, difficulty.preempt, data.general.stackLeniency);

    const combos = computeCombos(objects);
    const hitObjects: PlayableHitObject[] = new Array(objects.length);

    for (let i = 0; i < objects.length; i++) {
        const hitObject = elementAt(objects, i);
        const objectGeometry = elementAt(geometry, i);
        const combo = elementAt(combos, i);
        // Spinners always sit at the playfield centre visually; never offset them.
        const stackHeight = hitObject.kind === "spinner" ? 0 : elementAt(items, i).stackHeight;
        const offset = stackHeight * difficulty.stackOffset;
        const base = {
            index: i,
            x: objectGeometry.head.x + offset,
            y: objectGeometry.head.y + offset,
            time: hitObject.time,
            endTime: objectGeometry.endTime,
            stackHeight,
            newCombo: combo.newCombo,
            comboNumber: combo.comboNumber,
            comboColorIndex: combo.comboColorIndex,
            lastInCombo: combo.lastInCombo,
            hitSound: hitObject.hitSound,
            hitSample: hitObject.hitSample,
            control: timeline.at(hitObject.time),
        };
        if (hitObject.kind === "slider" && objectGeometry.path && objectGeometry.timing) {
            const slides = objectGeometry.slides;
            const path = offsetSliderPath(objectGeometry.path, offset, offset);
            const descriptors = generateSliderEvents(
                hitObject.time,
                objectGeometry.timing.spanDuration,
                objectGeometry.timing.velocity,
                objectGeometry.timing.tickDistance,
                path.length,
                slides,
                options.sliderTail ?? "legacy"
            );
            const events: SliderEvent[] = descriptors.map((d) => {
                const p = path.pointAt(d.pathProgress);
                return {
                    kind: d.kind,
                    time: d.time,
                    spanIndex: d.spanIndex,
                    pathProgress: d.pathProgress,
                    x: p.x,
                    y: p.y,
                };
            });
            const end = path.pointAt(slides % 2 === 1 ? 1 : 0);
            const slider: PlayableSlider = {
                ...base,
                kind: "slider",
                path,
                slides,
                spanDuration: objectGeometry.timing.spanDuration,
                duration: objectGeometry.timing.duration,
                endX: end.x,
                endY: end.y,
                events,
                edgeSounds: edgeList(hitObject.edgeSounds, slides, hitObject.slides ?? 1),
                edgeSets: edgeList(hitObject.edgeSets, slides, hitObject.slides ?? 1),
                tickDistance: objectGeometry.timing.tickDistance,
                velocity: objectGeometry.timing.velocity,
            };
            hitObjects[i] = slider;
        } else if (hitObject.kind === "spinner") {
            hitObjects[i] = {
                ...base,
                kind: "spinner",
                x: PLAYFIELD_WIDTH / 2,
                y: PLAYFIELD_HEIGHT / 2,
                duration: objectGeometry.endTime - hitObject.time,
            };
        } else {
            hitObjects[i] = { ...base, kind: "circle" };
        }
    }

    let startTime = 0;
    let endTime = 0;
    if (hitObjects.length > 0) {
        startTime = elementAt(hitObjects, 0).time;
        for (const h of hitObjects) if (h.endTime > endTime) endTime = h.endTime;
    }

    return {
        data,
        difficulty,
        hitObjects,
        controlPoints: timeline,
        breaks: data.events.breaks.map((b) => ({ startTime: b.startTime, endTime: b.endTime })),
        comboColors: data.comboColors.length > 0 ? data.comboColors.slice() : DEFAULT_COMBO_COLORS.slice(),
        startTime,
        endTime,
    };
}
