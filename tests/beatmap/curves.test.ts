import { describe, expect, it } from "vitest";
import {
    approximateBezier,
    approximateCatmull,
    approximateCircularArc,
    circularArcProperties,
    createSliderPath,
    offsetSliderPath,
} from "@/beatmap/curves";
import type { CurveType, SliderPath } from "@/beatmap/types";
import type { Vec2 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";

function polylineLength(points: readonly Vec2[]): number {
    let length = 0;
    for (let index = 1; index < points.length; index++) {
        const start = elementAt(points, index - 1);
        const end = elementAt(points, index);
        length += Math.hypot(end.x - start.x, end.y - start.y);
    }
    return length;
}

/** Interior points of a linear control polygon that lie within `length` of its head. */
function cornersWithin(points: readonly Vec2[], length: number): Vec2[] {
    const corners: Vec2[] = [];
    let distance = 0;
    for (let index = 1; index < points.length - 1; index++) {
        const previous = elementAt(points, index - 1);
        const corner = elementAt(points, index);
        distance += Math.hypot(corner.x - previous.x, corner.y - previous.y);
        if (distance < length) corners.push(corner);
    }
    return corners;
}

function expectWellFormed(path: SliderPath): void {
    const { points } = path;
    expect(points.length).toBeGreaterThanOrEqual(2);
    expect(points[0].t).toBe(0);
    expect(points.at(-1)?.t).toBe(1);
    const nonFinite = points.filter(
        (point) => !(Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.t))
    );
    expect(nonFinite).toEqual([]);
    const progress = points.map((point) => point.t);
    expect(progress).toEqual(progress.toSorted((first, second) => first - second));
}

describe("approximators", () => {
    it("bezier keeps endpoints and stays near a straight line", () => {
        const points = approximateBezier([
            { x: 0, y: 0 },
            { x: 10, y: 0 },
        ]);
        expect(points.at(0)).toEqual({ x: 0, y: 0 });
        expect(points.at(-1)).toEqual({ x: 10, y: 0 });
    });

    it("bezier subdivides curved control polygons adaptively", () => {
        const points = approximateBezier([
            { x: 0, y: 0 },
            { x: 100, y: 200 },
            { x: 200, y: 0 },
        ]);
        expect(points.length).toBeGreaterThan(10);
        // apex of a quadratic is at t=0.5: (100, 100)
        const apex = points.reduce((highest, point) => (point.y > highest.y ? point : highest));
        expect(apex.y).toBeCloseTo(100, 0);
    });

    it("perfect circle traces the circumscribed circle", () => {
        const controlPoints = [
            { x: 0, y: 0 },
            { x: 50, y: 50 },
            { x: 100, y: 0 },
        ];
        const arc = circularArcProperties(controlPoints);
        expect(arc.valid).toBe(true);
        expect(arc.centre.x).toBeCloseTo(50);
        expect(arc.centre.y).toBeCloseTo(0);
        expect(arc.radius).toBeCloseTo(50);
        for (const point of approximateCircularArc(controlPoints)) {
            expect(Math.hypot(point.x - 50, point.y)).toBeCloseTo(50, 5);
        }
    });

    it("collinear perfect circle is flagged invalid", () => {
        expect(
            circularArcProperties([
                { x: 0, y: 0 },
                { x: 50, y: 0 },
                { x: 100, y: 0 },
            ]).valid
        ).toBe(false);
    });

    it("catmull passes through its control points", () => {
        const controlPoints = [
            { x: 0, y: 0 },
            { x: 50, y: 30 },
            { x: 100, y: 0 },
        ];
        const points = approximateCatmull(controlPoints);
        expect(points.some((point) => Math.abs(point.x - 50) < 1e-6 && Math.abs(point.y - 30) < 1e-6)).toBe(true);
        expect(points.at(-1)?.x).toBeCloseTo(100);
    });
});

describe("createSliderPath", () => {
    it("linear path is truncated to the expected length", () => {
        const path = createSliderPath({ x: 0, y: 0 }, "L", [{ x: 100, y: 0 }], 60);
        expectWellFormed(path);
        expect(path.length).toBeCloseTo(60);
        expect(path.pointAt(1)).toEqual({ x: 60, y: 0 });
        expect(path.pointAt(0.5).x).toBeCloseTo(30);
    });

    it("extends the last segment when the expected length is longer", () => {
        const path = createSliderPath(
            { x: 0, y: 0 },
            "L",
            [
                { x: 50, y: 0 },
                { x: 50, y: 50 },
            ],
            150
        );
        expect(path.length).toBeCloseTo(150);
        const end = path.pointAt(1);
        expect(end.x).toBeCloseTo(50);
        expect(end.y).toBeCloseTo(100);
    });

    it("does not extend when the last two points coincide (stable quirk)", () => {
        const path = createSliderPath(
            { x: 0, y: 0 },
            "L",
            [
                { x: 50, y: 0 },
                { x: 50, y: 0 },
            ],
            200
        );
        expect(path.length).toBeCloseTo(50);
        expectWellFormed(path);
    });

    it("zero pixel length means the natural length", () => {
        const path = createSliderPath({ x: 0, y: 0 }, "L", [{ x: 30, y: 40 }], 0);
        expect(path.length).toBeCloseTo(50);
    });

    it("perfect curve arcs keep their length and fall back for collinear points", () => {
        const arc = createSliderPath(
            { x: 0, y: 0 },
            "P",
            [
                { x: 50, y: 50 },
                { x: 100, y: 0 },
            ],
            140
        );
        expectWellFormed(arc);
        expect(polylineLength(arc.points)).toBeCloseTo(140, 3);
        expect(arc.points.length).toBeGreaterThan(5);
        const line = createSliderPath(
            { x: 0, y: 0 },
            "P",
            [
                { x: 50, y: 0 },
                { x: 100, y: 0 },
            ],
            100
        );
        expectWellFormed(line);
        expect(line.pointAt(1).x).toBeCloseTo(100);
        expect(Math.abs(line.pointAt(0.5).y)).toBeLessThan(1e-9);
    });

    it("P with more than two control points becomes a bezier", () => {
        const path = createSliderPath(
            { x: 0, y: 0 },
            "P",
            [
                { x: 50, y: 50 },
                { x: 100, y: 0 },
                { x: 150, y: 50 },
            ],
            180
        );
        expectWellFormed(path);
        expect(path.length).toBeCloseTo(180);
    });

    it("red anchors split bezier segments and keep the kink vertex exact", () => {
        const path = createSliderPath(
            { x: 0, y: 0 },
            "B",
            [
                { x: 100, y: 0 },
                { x: 100, y: 0 },
                { x: 100, y: 100 },
            ],
            200
        );
        expectWellFormed(path);
        expect(path.points.some((point) => point.x === 100 && point.y === 0)).toBe(true);
        expect(path.pointAt(0.5).x).toBeCloseTo(100);
        expect(path.pointAt(0.5).y).toBeCloseTo(0);
    });

    it("straight linear segments produce no extra vertices", () => {
        const path = createSliderPath(
            { x: 0, y: 0 },
            "L",
            [
                { x: 100, y: 0 },
                { x: 100, y: 100 },
            ],
            200
        );
        expect(path.points).toHaveLength(3);
    });

    it("catmull sliders are supported", () => {
        const path = createSliderPath(
            { x: 0, y: 0 },
            "C",
            [
                { x: 50, y: 40 },
                { x: 100, y: 0 },
            ],
            0
        );
        expectWellFormed(path);
        expect(path.pointAt(1).x).toBeCloseTo(100);
    });

    it("degenerate paths collapse to the head", () => {
        for (const controlPoints of [[], [{ x: 10, y: 10 }]]) {
            const path = createSliderPath({ x: 10, y: 10 }, "B", controlPoints, 100);
            expect(path.points).toEqual([
                { x: 10, y: 10, t: 0 },
                { x: 10, y: 10, t: 1 },
            ]);
            expect(path.pointAt(0.5)).toEqual({ x: 10, y: 10 });
            expect(path.directionAt(0.5)).toEqual({ x: 1, y: 0 });
        }
    });

    it("directionAt returns unit tangents", () => {
        const path = createSliderPath(
            { x: 0, y: 0 },
            "L",
            [
                { x: 100, y: 0 },
                { x: 100, y: 100 },
            ],
            200
        );
        expect(path.directionAt(0.25)).toEqual({ x: 1, y: 0 });
        const direction = path.directionAt(0.75);
        expect(direction.x).toBeCloseTo(0);
        expect(direction.y).toBeCloseTo(1);
    });

    it("offsetSliderPath translates every point and pointAt", () => {
        const path = createSliderPath({ x: 0, y: 0 }, "L", [{ x: 100, y: 0 }], 100);
        const moved = offsetSliderPath(path, -3, -3);
        expect(moved.pointAt(0.5)).toEqual({ x: 47, y: -3 });
        expect(moved.length).toBe(path.length);
    });

    // Sharp/unnatural corners (ported from the old slider-shapes battery):
    // every shape must stay finite, keep its corners and match pixelLength.
    type Shape = readonly [name: string, type: CurveType, points: readonly [Vec2, ...Vec2[]], length: number];
    const SHAPES: readonly Shape[] = [
        [
            "L-left",
            "L",
            [
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 100, y: 100 },
            ],
            200,
        ],
        [
            "turn-135",
            "L",
            [
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 30, y: 70 },
            ],
            190,
        ],
        [
            "hairpin",
            "L",
            [
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 100, y: 8 },
                { x: 0, y: 8 },
            ],
            208,
        ],
        [
            "foldback",
            "L",
            [
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 0, y: 0 },
            ],
            200,
        ],
        [
            "square-loop",
            "L",
            [
                { x: 0, y: 0 },
                { x: 80, y: 0 },
                { x: 80, y: 80 },
                { x: 0, y: 80 },
                { x: 0, y: 0 },
            ],
            320,
        ],
        [
            "micro-seg",
            "L",
            [
                { x: 0, y: 0 },
                { x: 100, y: 0 },
                { x: 100.5, y: 0 },
                { x: 200, y: 0 },
            ],
            200,
        ],
        [
            "W-shape",
            "L",
            [
                { x: 0, y: 0 },
                { x: 30, y: 60 },
                { x: 60, y: 0 },
                { x: 90, y: 60 },
                { x: 120, y: 0 },
            ],
            268,
        ],
        [
            "bez-cusp",
            "B",
            [
                { x: 0, y: 0 },
                { x: 120, y: 0 },
                { x: 0, y: 0 },
            ],
            100,
        ],
        [
            "bez-S",
            "B",
            [
                { x: 0, y: 0 },
                { x: 60, y: 0 },
                { x: 60, y: 80 },
                { x: 120, y: 80 },
            ],
            150,
        ],
    ];
    for (const [name, type, [head, ...controlPoints], length] of SHAPES) {
        it(`shape ${name} is well formed`, () => {
            const path = createSliderPath(head, type, controlPoints, length);
            expectWellFormed(path);
            expect(path.length).toBeCloseTo(length, 3);
            expect(polylineLength(path.points)).toBeCloseTo(length, 3);
        });
    }

    for (const [name, , points, length] of SHAPES.filter(([, type]) => type === "L")) {
        it(`linear shape ${name} keeps its corners as vertices`, () => {
            const [head, ...controlPoints] = points;
            const path = createSliderPath(head, "L", controlPoints, length);
            const missing = cornersWithin(points, length).filter(
                (corner) => !path.points.some((point) => point.x === corner.x && point.y === corner.y)
            );
            expect(missing).toEqual([]);
        });
    }
});
