/**
 * Slider path geometry: a port of osu-framework's PathApproximator plus
 * lazer's SliderPath length fitting.
 *
 * The output keeps the approximator's adaptive vertices (dense only where
 * the path bends) instead of resampling to a uniform grid: the slider
 * renderer emits one capsule per segment, so fewer, exact vertices mean
 * less geometry and kinks that land precisely on a vertex.
 *
 * Formula coefficients (the Catmull-Rom basis, the de Casteljau halves, the
 * (1, 2, 1) / 4 smoothing) are the maths, not tunables: 0, ±1 and ±2 stay
 * inline, and the few others get names that say which term they weigh.
 */

import type { CurveType, PathPoint, PathPoints, SliderPath } from "@/beatmap/types";
import { clamp01, type Vec2 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";

/** osu-framework bezier_tolerance: how far (px) a flat piece may stray from the curve. */
const BEZIER_TOLERANCE = 0.25;
/** A control polygon is flat when every squared second difference stays within (2 × tolerance)². */
const BEZIER_FLATNESS_LIMIT = (2 * BEZIER_TOLERANCE) ** 2;
/** Safety cap: past this many subdivisions a pathological polygon is flattened as it is. */
const MAX_BEZIER_SUBDIVISIONS = 100_000;
/** osu-framework catmull_detail: line pieces per Catmull-Rom segment. */
const CATMULL_DETAIL = 50;
/** osu-framework circular_arc_tolerance: how far (px) a chord may stray from the arc. */
const CIRCULAR_ARC_TOLERANCE = 0.1;
/** An arc keeps at least its two endpoints. */
const MIN_ARC_POINTS = 2;
/** lazer SliderPath: arcs needing this many points (radius ~1e5) are corrupt data. */
const MAX_ARC_POINTS = 1000;
/** osu-framework Precision.FLOAT_EPSILON, used for degenerate-triangle checks. */
const FLOAT_EPSILON = 1e-3;
/** Lengths (px) below this count as zero: degenerate segments, paths and repeated points. */
const LENGTH_EPSILON = 1e-9;
/** Progress spans below this count as zero, so interpolation never divides by ~0. */
const PROGRESS_EPSILON = 1e-12;
const FULL_TURN = 2 * Math.PI;
/** Direction of a path with no length to point along. */
const FALLBACK_DIRECTION: Readonly<Vec2> = { x: 1, y: 0 };

/** A perfect-curve (circular arc) slider passes through exactly this many control points. */
const ARC_CONTROL_POINTS = 3;
/** The (1, 2, 1) / 4 smoothing over the joined de Casteljau halves: 1/4 normalises the kernel. */
const SUBDIVISION_SMOOTHING_SCALE = 0.25;
/**
 * The uniform Catmull-Rom basis weights beyond 0, ±1 and ±2: the t² row weighs previous, start, end,
 * following by 2, −5, 4, −1, and the t³ row by −1, 3, −3, 1.
 */
const CATMULL_SQUARED_START = 5;
const CATMULL_SQUARED_END = 4;
const CATMULL_CUBED_INNER = 3;

type ThreePoints = readonly [Vec2, Vec2, Vec2];

const copyPoint = (point: Vec2): Vec2 => ({ x: point.x, y: point.y });

function assignPoint(target: Vec2, source: Vec2): void {
    target.x = source.x;
    target.y = source.y;
}

function hasThreePoints(points: readonly Vec2[]): points is ThreePoints {
    return points.length === ARC_CONTROL_POINTS;
}

// ---------------------------------------------------------------------------
// Approximators (each returns a polyline through the curve)
// ---------------------------------------------------------------------------

export function approximateLinear(points: readonly Vec2[]): Vec2[] {
    return points.map(copyPoint);
}

/** Adaptive Bézier subdivision (de Casteljau) until each piece is flat. */
export function approximateBezier(controlPoints: readonly Vec2[]): Vec2[] {
    const first = controlPoints.at(0);
    const last = controlPoints.at(-1);
    if (first === undefined || last === undefined) return [];
    if (controlPoints.length < 2) return [copyPoint(first)];
    const count = controlPoints.length;
    const output: Vec2[] = [];
    const toFlatten: Vec2[][] = [controlPoints.map(copyPoint)];
    const freeBuffers: Vec2[][] = [];
    // The left half has room to append the right half for the final pass.
    const leftHalf = newBuffer(count * 2 - 1);
    const rightHalf = newBuffer(count);
    const midpoints = newBuffer(count);

    // An explicit stack emulates recursion without risking overflow on
    // pathological control polygons.
    let subdivisionCount = 0;
    for (let parent = toFlatten.pop(); parent !== undefined; parent = toFlatten.pop()) {
        if (bezierIsFlatEnough(parent) || subdivisionCount >= MAX_BEZIER_SUBDIVISIONS) {
            bezierApproximate(parent, output, leftHalf, rightHalf, midpoints, count);
            freeBuffers.push(parent);
        } else {
            subdivisionCount++;
            const rightChild = freeBuffers.pop() ?? newBuffer(count);
            bezierSubdivide(parent, leftHalf, rightChild, midpoints, count);
            // Reuse the parent's buffer for the left child.
            copyPointsInto(leftHalf, parent, count);
            toFlatten.push(rightChild, parent);
        }
    }
    output.push(copyPoint(last));
    return output;
}

/** `length` zeroed points: scratch space the subdivision reuses. */
function newBuffer(length: number): Vec2[] {
    const buffer: Vec2[] = [];
    for (let index = 0; index < length; index++) buffer.push({ x: 0, y: 0 });
    return buffer;
}

/** Copy the first `count` points of `source` over those of `target`. */
function copyPointsInto(source: readonly Vec2[], target: Vec2[], count: number): void {
    for (let index = 0; index < count; index++) assignPoint(elementAt(target, index), elementAt(source, index));
}

/** Every second difference (the curvature estimate) stays within the flatness limit. */
function bezierIsFlatEnough(controlPoints: readonly Vec2[]): boolean {
    for (let index = 1; index < controlPoints.length - 1; index++) {
        const previous = elementAt(controlPoints, index - 1);
        const current = elementAt(controlPoints, index);
        const next = elementAt(controlPoints, index + 1);
        const secondDifferenceX = previous.x - 2 * current.x + next.x;
        const secondDifferenceY = previous.y - 2 * current.y + next.y;
        const squaredLength = secondDifferenceX * secondDifferenceX + secondDifferenceY * secondDifferenceY;
        if (squaredLength > BEZIER_FLATNESS_LIMIT) return false;
    }
    return true;
}

/** One de Casteljau split at the middle: `left` and `right` get each half's control points. */
function bezierSubdivide(
    controlPoints: readonly Vec2[],
    left: Vec2[],
    right: Vec2[],
    midpoints: Vec2[],
    count: number
): void {
    copyPointsInto(controlPoints, midpoints, count);
    for (let level = 0; level < count; level++) {
        const lastIndex = count - level - 1;
        assignPoint(elementAt(left, level), elementAt(midpoints, 0));
        assignPoint(elementAt(right, lastIndex), elementAt(midpoints, lastIndex));
        for (let index = 0; index < lastIndex; index++) {
            const point = elementAt(midpoints, index);
            const next = elementAt(midpoints, index + 1);
            point.x = (point.x + next.x) / 2;
            point.y = (point.y + next.y) / 2;
        }
    }
}

/** A last split, then the (1, 2, 1) / 4 smoothed points of the joined halves. */
function bezierApproximate(
    controlPoints: readonly Vec2[],
    output: Vec2[],
    leftHalf: Vec2[],
    rightHalf: Vec2[],
    midpoints: Vec2[],
    count: number
): void {
    bezierSubdivide(controlPoints, leftHalf, rightHalf, midpoints, count);
    // Join the halves: they share the split point, so skip the right one's first.
    for (let index = 0; index < count - 1; index++) {
        assignPoint(elementAt(leftHalf, count + index), elementAt(rightHalf, index + 1));
    }
    output.push(copyPoint(elementAt(controlPoints, 0)));
    for (let index = 1; index < count - 1; index++) {
        const joinedIndex = 2 * index;
        const previous = elementAt(leftHalf, joinedIndex - 1);
        const current = elementAt(leftHalf, joinedIndex);
        const next = elementAt(leftHalf, joinedIndex + 1);
        output.push({
            x: SUBDIVISION_SMOOTHING_SCALE * (previous.x + 2 * current.x + next.x),
            y: SUBDIVISION_SMOOTHING_SCALE * (previous.y + 2 * current.y + next.y),
        });
    }
}

/** Centripetal-free (uniform) Catmull-Rom, matching osu! stable. */
export function approximateCatmull(controlPoints: readonly Vec2[]): Vec2[] {
    const output: Vec2[] = [];
    const first = controlPoints.at(0);
    if (first === undefined) return output;
    if (controlPoints.length === 1) return [copyPoint(first)];
    for (let index = 0; index < controlPoints.length - 1; index++) {
        // Missing neighbours at either end are mirrored through the segment.
        const start = elementAt(controlPoints, index);
        const previous = controlPoints[index - 1] ?? start;
        const end = controlPoints[index + 1] ?? { x: 2 * start.x - previous.x, y: 2 * start.y - previous.y };
        const following = controlPoints[index + 2] ?? { x: 2 * end.x - start.x, y: 2 * end.y - start.y };
        for (let step = 0; step < CATMULL_DETAIL; step++) {
            output.push(catmullPoint(previous, start, end, following, step / CATMULL_DETAIL));
            output.push(catmullPoint(previous, start, end, following, (step + 1) / CATMULL_DETAIL));
        }
    }
    return output;
}

/** The point at `progress` (0 to 1) on the Catmull-Rom segment from `start` to `end`. */
function catmullPoint(previous: Vec2, start: Vec2, end: Vec2, following: Vec2, progress: number): Vec2 {
    return {
        x: catmullAxis(previous.x, start.x, end.x, following.x, progress),
        y: catmullAxis(previous.y, start.y, end.y, following.y, progress),
    };
}

/** One coordinate of catmullPoint: the uniform Catmull-Rom basis applied to the four points' values on that axis. */
function catmullAxis(previous: number, start: number, end: number, following: number, progress: number): number {
    const progressSquared = progress * progress;
    const progressCubed = progress * progressSquared;
    return (
        (2 * start +
            (-previous + end) * progress +
            (2 * previous - CATMULL_SQUARED_START * start + CATMULL_SQUARED_END * end - following) * progressSquared +
            (-previous + CATMULL_CUBED_INNER * start - CATMULL_CUBED_INNER * end + following) * progressCubed) /
        2
    );
}

export interface CircularArcProperties {
    valid: boolean;
    thetaStart: number;
    thetaRange: number;
    direction: number;
    radius: number;
    centre: Vec2;
}

export function circularArcProperties(controlPoints: readonly Vec2[]): CircularArcProperties {
    const invalid: CircularArcProperties = {
        valid: false,
        thetaStart: 0,
        thetaRange: 0,
        direction: 1,
        radius: 0,
        centre: { x: 0, y: 0 },
    };
    if (!hasThreePoints(controlPoints)) return invalid;
    // Degenerate triangle: fall back to a numerically stable method.
    if (isCollinear(controlPoints)) return invalid;
    const [start, middle, end] = controlPoints;
    const denominator =
        2 * (start.x * (middle.y - end.y) + middle.x * (end.y - start.y) + end.x * (start.y - middle.y));
    const startSquared = start.x * start.x + start.y * start.y;
    const middleSquared = middle.x * middle.x + middle.y * middle.y;
    const endSquared = end.x * end.x + end.y * end.y;
    const centre = {
        x:
            (startSquared * (middle.y - end.y) +
                middleSquared * (end.y - start.y) +
                endSquared * (start.y - middle.y)) /
            denominator,
        y:
            (startSquared * (end.x - middle.x) +
                middleSquared * (start.x - end.x) +
                endSquared * (middle.x - start.x)) /
            denominator,
    };
    const startOffsetX = start.x - centre.x;
    const startOffsetY = start.y - centre.y;
    const endOffsetX = end.x - centre.x;
    const endOffsetY = end.y - centre.y;
    const radius = Math.hypot(startOffsetX, startOffsetY);
    const thetaStart = Math.atan2(startOffsetY, startOffsetX);
    let thetaEnd = Math.atan2(endOffsetY, endOffsetX);
    while (thetaEnd < thetaStart) thetaEnd += FULL_TURN;
    let direction = 1;
    let thetaRange = thetaEnd - thetaStart;
    // Draw toward whichever side of the start-end chord the middle point lies on.
    const perpendicularX = end.y - start.y;
    const perpendicularY = -(end.x - start.x);
    if (perpendicularX * (middle.x - start.x) + perpendicularY * (middle.y - start.y) < 0) {
        direction = -1;
        thetaRange = FULL_TURN - thetaRange;
    }
    if (!Number.isFinite(radius) || !Number.isFinite(centre.x) || !Number.isFinite(centre.y)) return invalid;
    return { valid: true, thetaStart, thetaRange, direction, radius, centre };
}

/** Chords whose sagitta stays within the arc tolerance (osu-framework). */
function arcPointCount(arc: CircularArcProperties): number {
    if (2 * arc.radius <= CIRCULAR_ARC_TOLERANCE) return MIN_ARC_POINTS;
    return Math.max(
        MIN_ARC_POINTS,
        Math.ceil(arc.thetaRange / (2 * Math.acos(1 - CIRCULAR_ARC_TOLERANCE / arc.radius)))
    );
}

export function approximateCircularArc(controlPoints: readonly Vec2[]): Vec2[] {
    const arc = circularArcProperties(controlPoints);
    if (!arc.valid) return approximateBezier(controlPoints);
    const pointCount = arcPointCount(arc);
    const arcPoints: Vec2[] = [];
    for (let index = 0; index < pointCount; index++) {
        const angle = arc.thetaStart + arc.direction * (index / (pointCount - 1)) * arc.thetaRange;
        arcPoints.push({
            x: arc.centre.x + Math.cos(angle) * arc.radius,
            y: arc.centre.y + Math.sin(angle) * arc.radius,
        });
    }
    return arcPoints;
}

function isCollinear([start, middle, end]: ThreePoints): boolean {
    return (
        Math.abs((middle.y - start.y) * (end.x - start.x) - (middle.x - start.x) * (end.y - start.y)) <= FLOAT_EPSILON
    );
}

/** One path segment, following lazer SliderPath.calculateSubPath rules. */
function approximateSegment(type: CurveType, controlPoints: readonly Vec2[]): Vec2[] {
    switch (type) {
        case "L":
            return approximateLinear(controlPoints);
        case "P": {
            if (!hasThreePoints(controlPoints)) break;
            // Stable special-cased collinear perfect curves to a line.
            if (isCollinear(controlPoints)) return approximateLinear(controlPoints);
            const arc = circularArcProperties(controlPoints);
            if (!arc.valid) break;
            if (arcPointCount(arc) >= MAX_ARC_POINTS) break;
            const arcPoints = approximateCircularArc(controlPoints);
            if (arcPoints.length === 0) break;
            return arcPoints;
        }
        case "C":
            return approximateCatmull(controlPoints);
        default:
            break;
    }
    return approximateBezier(controlPoints);
}

// ---------------------------------------------------------------------------
// SliderPath
// ---------------------------------------------------------------------------

const samePoint = (first: Vec2, second: Vec2): boolean => first.x === second.x && first.y === second.y;

/**
 * Split the control polygon into segments at repeated consecutive points
 * ("red anchors"). The shared point ends one segment and starts the next.
 */
function splitSegments(vertices: Vec2[]): Vec2[][] {
    const segments: Vec2[][] = [];
    let segmentStart = 0;
    for (let index = 1; index < vertices.length; index++) {
        if (samePoint(elementAt(vertices, index), elementAt(vertices, index - 1))) {
            if (index - segmentStart >= 2) segments.push(vertices.slice(segmentStart, index));
            segmentStart = index;
        }
    }
    if (vertices.length - segmentStart >= 2) segments.push(vertices.slice(segmentStart));
    return segments;
}

/** Raw polyline through all segments (lazer calculatePath). */
export function calculatePath(head: Vec2, curveType: CurveType, controlPoints: readonly Vec2[]): Vec2[] {
    const vertices = [head, ...controlPoints].map(copyPoint);
    if (vertices.length < 2) return vertices;
    // Linear paths are a single segment: duplicates just vanish later.
    const segments = curveType === "L" ? [vertices] : splitSegments(vertices);
    const path: Vec2[] = [];
    for (const segment of segments) {
        const segmentPath = approximateSegment(curveType, segment);
        // Neighbouring segments share their joining point: keep one copy.
        const pathEnd = path.at(-1);
        const segmentStart = segmentPath.at(0);
        const sharesJoin = pathEnd !== undefined && segmentStart !== undefined && samePoint(pathEnd, segmentStart);
        for (const point of segmentPath.slice(sharesJoin ? 1 : 0)) {
            if (Number.isFinite(point.x) && Number.isFinite(point.y)) path.push(point);
        }
    }
    return path;
}

function hasTwoPoints(points: readonly PathPoint[]): points is PathPoints {
    return points.length >= 2;
}

/** The tail point (with exactly two points, that is `points[1]`). */
const tailOf = (points: PathPoints): PathPoint => points[points.length - 1] ?? points[1];

/**
 * Per-frame code (pointAt, directionAt): indexes are narrowed in place, not
 * through elementAt, which measured ~25% slower here.
 */
class PolylinePath implements SliderPath {
    readonly points: PathPoints;
    readonly length: number;
    private readonly tail: PathPoint;

    constructor(points: PathPoints, length: number) {
        this.points = points;
        this.length = length;
        this.tail = tailOf(points);
    }

    /** Index of the segment holding `progress`: points[index].t <= progress <= points[index + 1].t. */
    private segmentAt(progress: number): number {
        const points = this.points;
        let low = 0;
        let high = points.length - 1;
        while (high - low > 1) {
            // Integer midpoint: low < middle < high.
            const middle = (low + high) >> 1;
            const middlePoint = points[middle];
            if (middlePoint !== undefined && middlePoint.t <= progress) low = middle;
            else high = middle;
        }
        return low;
    }

    pointAt(progress: number): Vec2 {
        const points = this.points;
        if (!(progress > 0)) return copyPoint(points[0]);
        if (progress >= 1) return copyPoint(this.tail);
        const segmentIndex = this.segmentAt(progress);
        const start = points[segmentIndex] ?? points[0];
        const end = points[segmentIndex + 1] ?? start;
        const span = end.t - start.t;
        const fraction = span > PROGRESS_EPSILON ? (progress - start.t) / span : 0;
        return { x: start.x + (end.x - start.x) * fraction, y: start.y + (end.y - start.y) * fraction };
    }

    directionAt(progress: number): Vec2 {
        const points = this.points;
        const lastSegment = points.length - 2;
        let segmentIndex = this.segmentAt(clamp01(progress));
        if (segmentIndex > lastSegment) segmentIndex = lastSegment;
        // Walk to the nearest non-degenerate segment: forward first, then back.
        for (let index = segmentIndex; index <= lastSegment; index++) {
            const direction = segmentDirection(points, index);
            if (direction) return direction;
        }
        for (let index = segmentIndex - 1; index >= 0; index--) {
            const direction = segmentDirection(points, index);
            if (direction) return direction;
        }
        return copyPoint(FALLBACK_DIRECTION);
    }
}

/** Unit direction from points[index] to points[index + 1]; null when that segment has no length. */
function segmentDirection(points: readonly PathPoint[], index: number): Vec2 | null {
    const start = points[index];
    const end = points[index + 1];
    return start !== undefined && end !== undefined ? unitDirection(start, end) : null;
}

function unitDirection(start: Vec2, end: Vec2): Vec2 | null {
    const deltaX = end.x - start.x;
    const deltaY = end.y - start.y;
    const length = Math.hypot(deltaX, deltaY);
    return length > LENGTH_EPSILON ? { x: deltaX / length, y: deltaY / length } : null;
}

function degeneratePath(head: Vec2): SliderPath {
    return new PolylinePath(
        [
            { x: head.x, y: head.y, t: 0 },
            { x: head.x, y: head.y, t: 1 },
        ],
        0
    );
}

/**
 * Build a slider path. `pixelLength` <= 0 means "use the natural length"
 * (lazer treats a zero expected distance as unset).
 */
export function createSliderPath(
    head: Vec2,
    curveType: CurveType,
    controlPoints: readonly Vec2[],
    pixelLength: number
): SliderPath {
    const path = calculatePath(head, curveType, controlPoints);
    if (path.length < 2) return degeneratePath(head);

    // Cumulative lengths over the raw path.
    const cumulative: number[] = [0];
    let calculatedLength = 0;
    for (let index = 0; index < path.length - 1; index++) {
        const start = elementAt(path, index);
        const end = elementAt(path, index + 1);
        calculatedLength += Math.hypot(end.x - start.x, end.y - start.y);
        cumulative.push(calculatedLength);
    }

    const expectedLength = pixelLength > 0 && Number.isFinite(pixelLength) ? pixelLength : null;
    if (expectedLength !== null && calculatedLength !== expectedLength) {
        // Stable skips extension when the last two points coincide.
        const lastTwoEqual = samePoint(elementAt(path, path.length - 1), elementAt(path, path.length - 2));
        if (!(lastTwoEqual && expectedLength > calculatedLength)) {
            cumulative.pop();
            let endIndex = path.length - 1;
            if (calculatedLength > expectedLength) {
                // Drop vertices from the end while they reach past the expected length.
                while ((cumulative.at(-1) ?? Number.NEGATIVE_INFINITY) >= expectedLength) {
                    cumulative.pop();
                    path.splice(endIndex, 1);
                    endIndex--;
                }
            }
            if (endIndex <= 0) return degeneratePath(head);
            const beforeEnd = elementAt(path, endIndex - 1);
            const direction = unitDirection(beforeEnd, elementAt(path, endIndex)) ?? { x: 0, y: 0 };
            const remaining = expectedLength - elementAt(cumulative, cumulative.length - 1);
            path[endIndex] = { x: beforeEnd.x + direction.x * remaining, y: beforeEnd.y + direction.y * remaining };
            cumulative.push(expectedLength);
        }
    }

    const length = cumulative.at(-1) ?? 0;
    if (!(length > LENGTH_EPSILON)) return degeneratePath(head);

    // Normalize and drop zero-length steps (they would become degenerate
    // capsules and break binary search monotonicity).
    const points: PathPoint[] = [];
    for (const [index, point] of path.entries()) {
        const progress = Math.min(1, elementAt(cumulative, index) / length);
        const previous = points.at(-1);
        const repeatsPrevious =
            previous !== undefined &&
            Math.abs(point.x - previous.x) < LENGTH_EPSILON &&
            Math.abs(point.y - previous.y) < LENGTH_EPSILON;
        if (!repeatsPrevious) points.push({ x: point.x, y: point.y, t: progress });
    }
    if (!hasTwoPoints(points)) return degeneratePath(head);
    points[0].t = 0;
    tailOf(points).t = 1;
    return new PolylinePath(points, length);
}

/** A copy of `path` translated by (offsetX, offsetY) (stack offsets). */
export function offsetSliderPath(path: SliderPath, offsetX: number, offsetY: number): SliderPath {
    if (offsetX === 0 && offsetY === 0) return path;
    const move = (point: PathPoint): PathPoint => ({ x: point.x + offsetX, y: point.y + offsetY, t: point.t });
    const [head, second, ...rest] = path.points;
    return new PolylinePath([move(head), move(second), ...rest.map(move)], path.length);
}
