/**
 * A tiny software rasterizer for wosu!'s generated skin: shapes are signed
 * distance functions (pixels, negative inside), painted with analytic
 * anti-aliasing (coverage = 0.5 − distance at the pixel centre) into a
 * premultiplied RGBA float buffer. No canvas, so the same code draws the
 * skin in the browser (uploaded straight to the GPU) and in Node
 * (tools/default-skin writes it out as PNGs), pixel for pixel.
 */

import { CHANNEL_MAX } from "@/core/color";
import { clamp01 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";

/** Floats per pixel in `Raster.data`: red, green, blue, alpha. */
const CHANNELS_PER_PIXEL = 4;
/** Where each channel sits within a pixel's floats (red is at the pixel's own offset). */
const GREEN_CHANNEL = 1;
const BLUE_CHANNEL = 2;
const ALPHA_CHANNEL = 3;
/** Pixel (x, y) covers [x, x + 1); shapes are sampled at its centre. */
const PIXEL_CENTRE = 0.5;
/** Coverage ramps from 0 to 1 across the pixel straddling an edge: half a pixel either side of it. */
const ANTIALIAS_HALF_WIDTH = 0.5;
/** Bit offsets of red and green in 0xRRGGBB (blue is the low byte); the layout core/color reads. */
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const FULL_TURN = 2 * Math.PI;

/** Signed distance in pixels from a point to a shape's edge; negative inside. */
export type Sdf = (x: number, y: number) => number;
/** A colour (0xRRGGBB), or one per pixel (gradients). */
export type Paint = number | ((x: number, y: number) => number);

/** Pixel bounds to paint within (inclusive start, exclusive end); defaults to the whole image. */
export interface Box {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

export class Raster {
    /** Premultiplied RGBA, 0..1. */
    readonly data: Float32Array;
    /** Display scale as an osu! skin image: 0.5 for @2x (the default), 1 for a normal-resolution image. */
    scale = 0.5;

    constructor(
        readonly width: number,
        readonly height: number
    ) {
        this.data = new Float32Array(width * height * CHANNELS_PER_PIXEL);
    }

    /**
     * Composite `paint` at `alpha` × `coverage(x, y)` over the image
     * (source-over), or with `erase`, remove that much of what's there.
     * `coverage` and `paint` get pixel-centre coordinates.
     */
    fill(coverage: (x: number, y: number) => number, paint: Paint, alpha: number, box?: Box, erase = false): void {
        const imageWidth = this.width,
            data = this.data;
        const startX = Math.max(0, Math.floor(box?.x0 ?? 0)),
            startY = Math.max(0, Math.floor(box?.y0 ?? 0));
        const endX = Math.min(imageWidth, Math.ceil(box?.x1 ?? imageWidth)),
            endY = Math.min(this.height, Math.ceil(box?.y1 ?? this.height));
        const paintAt = typeof paint === "number" ? null : paint;
        let red = 0,
            green = 0,
            blue = 0;
        if (typeof paint === "number") [red, green, blue] = rgb(paint);
        for (let pixelY = startY; pixelY < endY; pixelY++) {
            const sampleY = pixelY + PIXEL_CENTRE;
            for (let pixelX = startX; pixelX < endX; pixelX++) {
                const sampleX = pixelX + PIXEL_CENTRE;
                const covered = coverage(sampleX, sampleY);
                if (covered <= 0) continue;
                const opacity = alpha * (covered > 1 ? 1 : covered);
                const remaining = 1 - opacity;
                const offset = (pixelY * imageWidth + pixelX) * CHANNELS_PER_PIXEL;
                // The box is clamped to the image, so these reads never miss; `?? 0` only satisfies the checker
                // (cheaper than elementAt per channel, and a missed read's write would be dropped anyway).
                if (erase) {
                    data[offset] = (data[offset] ?? 0) * remaining;
                    data[offset + GREEN_CHANNEL] = (data[offset + GREEN_CHANNEL] ?? 0) * remaining;
                    data[offset + BLUE_CHANNEL] = (data[offset + BLUE_CHANNEL] ?? 0) * remaining;
                    data[offset + ALPHA_CHANNEL] = (data[offset + ALPHA_CHANNEL] ?? 0) * remaining;
                    continue;
                }
                if (paintAt) [red, green, blue] = rgb(paintAt(sampleX, sampleY));
                data[offset] = red * opacity + (data[offset] ?? 0) * remaining;
                data[offset + GREEN_CHANNEL] = green * opacity + (data[offset + GREEN_CHANNEL] ?? 0) * remaining;
                data[offset + BLUE_CHANNEL] = blue * opacity + (data[offset + BLUE_CHANNEL] ?? 0) * remaining;
                data[offset + ALPHA_CHANNEL] = opacity + (data[offset + ALPHA_CHANNEL] ?? 0) * remaining;
            }
        }
    }

    /** Fill a shape, anti-aliased. */
    shape(sdf: Sdf, paint: Paint, alpha = 1, box?: Box): void {
        this.fill((x, y) => ANTIALIAS_HALF_WIDTH - sdf(x, y), paint, alpha, box);
    }

    /** Cut a shape out of what's been painted (destination-out). */
    cut(sdf: Sdf, alpha = 1, box?: Box): void {
        this.fill((x, y) => ANTIALIAS_HALF_WIDTH - sdf(x, y), 0, alpha, box, true);
    }

    /**
     * A soft glow around (and over) a shape: full inside, falling off as
     * (1 − d / radius)² over `radius` pixels outside.
     */
    glow(sdf: Sdf, paint: Paint, alpha: number, radius: number, box?: Box): void {
        this.fill(
            (x, y) => {
                const dist = sdf(x, y);
                if (dist <= 0) return 1;
                const t = 1 - dist / radius;
                return t > 0 ? t * t : 0;
            },
            paint,
            alpha,
            box
        );
    }

    /** 8-bit RGBA: premultiplied (for the GPU) or straight (for PNG files). */
    rgba8(premultiplied: boolean): Uint8Array {
        const data = this.data,
            bytes = new Uint8Array(data.length);
        // `?? 0` only satisfies the checker: the length is a multiple of 4, so every read is in range.
        for (let offset = 0; offset < data.length; offset += CHANNELS_PER_PIXEL) {
            const alpha = data[offset + ALPHA_CHANNEL] ?? 0;
            const channelScale = premultiplied || alpha <= 0 ? CHANNEL_MAX : CHANNEL_MAX / alpha;
            bytes[offset] = clampByte((data[offset] ?? 0) * channelScale);
            bytes[offset + GREEN_CHANNEL] = clampByte((data[offset + GREEN_CHANNEL] ?? 0) * channelScale);
            bytes[offset + BLUE_CHANNEL] = clampByte((data[offset + BLUE_CHANNEL] ?? 0) * channelScale);
            bytes[offset + ALPHA_CHANNEL] = clampByte(alpha * CHANNEL_MAX);
        }
        return bytes;
    }
}

/** Vector length (Math.hypot is several times slower, and this runs per pixel). */
export const len = (x: number, y: number): number => Math.sqrt(x * x + y * y);

const clampByte = (value: number): number => (value <= 0 ? 0 : value >= CHANNEL_MAX ? CHANNEL_MAX : Math.round(value));

/** A colour's channels as 0–1 fractions. Kept here, not core/color's `normalizedChannels`: it runs per pixel. */
export function rgb(colour: number): [number, number, number] {
    return [
        ((colour >> RED_SHIFT) & CHANNEL_MAX) / CHANNEL_MAX,
        ((colour >> GREEN_SHIFT) & CHANNEL_MAX) / CHANNEL_MAX,
        (colour & CHANNEL_MAX) / CHANNEL_MAX,
    ];
}

/** Mix two colours (progress 0 → `from`, 1 → `to`). */
export function mix(from: number, to: number, progress: number): number {
    const amount = clamp01(progress);
    const channel = (shift: number) =>
        Math.round(((from >> shift) & CHANNEL_MAX) * (1 - amount) + ((to >> shift) & CHANNEL_MAX) * amount);
    return (channel(RED_SHIFT) << RED_SHIFT) | (channel(GREEN_SHIFT) << GREEN_SHIFT) | channel(0);
}

// ---------------------------------------------------------------------------
// Shapes (pixel coordinates)
// ---------------------------------------------------------------------------

export const circle =
    (cx: number, cy: number, r: number): Sdf =>
    (x, y) =>
        len(x - cx, y - cy) - r;

/** A ring of width `w` centred on radius `r`. */
export const ring =
    (cx: number, cy: number, r: number, w: number): Sdf =>
    (x, y) =>
        Math.abs(len(x - cx, y - cy) - r) - w / 2;

/** An ellipse (approximate distance, exact on the axes: fine for glows and soft shapes). */
export const ellipse = (cx: number, cy: number, rx: number, ry: number): Sdf => {
    const m = Math.min(rx, ry);
    return (x, y) => (len((x - cx) / rx, (y - cy) / ry) - 1) * m;
};

/**
 * Distance from (x, y) to the segment starting at (startX, startY) and
 * running (deltaX, deltaY), whose squared length is `lengthSquared`.
 * Taking the delta and length precomputed lets `strokes` work them out
 * once per segment instead of once per pixel.
 */
function distanceAlong(
    x: number,
    y: number,
    startX: number,
    startY: number,
    deltaX: number,
    deltaY: number,
    lengthSquared: number
): number {
    const progress = clamp01(lengthSquared > 0 ? ((x - startX) * deltaX + (y - startY) * deltaY) / lengthSquared : 0);
    return len(x - (startX + deltaX * progress), y - (startY + deltaY * progress));
}

/** Distance from (x, y) to the segment from (startX, startY) to (endX, endY). */
export function segmentDistance(
    x: number,
    y: number,
    startX: number,
    startY: number,
    endX: number,
    endY: number
): number {
    const deltaX = endX - startX,
        deltaY = endY - startY;
    return distanceAlong(x, y, startX, startY, deltaX, deltaY, deltaX * deltaX + deltaY * deltaY);
}

/** A circular arc from angle a0 to a1 (radians, y grows downwards), for strokes. */
export interface Arc {
    cx: number;
    cy: number;
    r: number;
    a0: number;
    a1: number;
}

/** One piece of a stroke: a polyline (x0, y0, x1, y1…; a single point is a dot) or an arc. */
export type StrokePath = readonly number[] | Arc;

export const isArc = (path: StrokePath): path is Arc => !Array.isArray(path);

/** A polyline piece with its direction and squared length worked out once. */
interface Segment {
    readonly startX: number;
    readonly startY: number;
    readonly deltaX: number;
    readonly deltaY: number;
    readonly lengthSquared: number;
}

function toSegment(startX: number, startY: number, endX: number, endY: number): Segment {
    const deltaX = endX - startX,
        deltaY = endY - startY;
    return { startX, startY, deltaX, deltaY, lengthSquared: deltaX * deltaX + deltaY * deltaY };
}

/** A polyline's segments. A single point is a dot: a zero-length segment, so its distance is the point's. */
function polylineSegments(polyline: readonly number[]): Segment[] {
    if (polyline.length < 2 || polyline.length % 2 !== 0) {
        throw new RangeError(`A stroke polyline needs whole x, y points; got ${polyline.length} numbers.`);
    }
    const pointX = (point: number): number => elementAt(polyline, point * 2);
    const pointY = (point: number): number => elementAt(polyline, point * 2 + 1);
    const lastPoint = polyline.length / 2 - 1;
    if (lastPoint === 0) return [toSegment(pointX(0), pointY(0), pointX(0), pointY(0))];
    return Array.from({ length: lastPoint }, (_, point) =>
        toSegment(pointX(point), pointY(point), pointX(point + 1), pointY(point + 1))
    );
}

/** An arc with its angles ordered and its end points worked out once. */
interface PreparedArc {
    readonly centreX: number;
    readonly centreY: number;
    readonly radius: number;
    readonly lowAngle: number;
    readonly highAngle: number;
    readonly fullCircle: boolean;
    readonly startPointX: number;
    readonly startPointY: number;
    readonly endPointX: number;
    readonly endPointY: number;
}

function prepareArc(arc: Arc): PreparedArc {
    const lowAngle = Math.min(arc.a0, arc.a1),
        highAngle = Math.max(arc.a0, arc.a1);
    return {
        centreX: arc.cx,
        centreY: arc.cy,
        radius: arc.r,
        lowAngle,
        highAngle,
        fullCircle: highAngle - lowAngle >= FULL_TURN,
        startPointX: arc.cx + arc.r * Math.cos(arc.a0),
        startPointY: arc.cy + arc.r * Math.sin(arc.a0),
        endPointX: arc.cx + arc.r * Math.cos(arc.a1),
        endPointY: arc.cy + arc.r * Math.sin(arc.a1),
    };
}

/** Distance from (x, y) to an arc: to the circle within its angles, else to the nearer end point. */
function distanceToArc(x: number, y: number, arc: PreparedArc): number {
    const offsetX = x - arc.centreX,
        offsetY = y - arc.centreY;
    if (arc.fullCircle) return Math.abs(len(offsetX, offsetY) - arc.radius);
    const angle = Math.atan2(offsetY, offsetX);
    // The angle moved into [lowAngle, lowAngle + one turn), so one comparison says whether it's within the arc.
    const wrappedAngle = arc.lowAngle + ((((angle - arc.lowAngle) % FULL_TURN) + FULL_TURN) % FULL_TURN);
    if (wrappedAngle <= arc.highAngle) return Math.abs(len(offsetX, offsetY) - arc.radius);
    return Math.min(len(x - arc.startPointX, y - arc.startPointY), len(x - arc.endPointX, y - arc.endPointY));
}

/**
 * A stroke of `width` along paths, with round caps and joins. The paths are
 * split into segments and arcs (and checked) once here; the returned
 * function, called per pixel, only measures distances.
 */
export function strokes(paths: readonly StrokePath[], width: number): Sdf {
    const halfWidth = width / 2;
    const arcs: PreparedArc[] = [];
    const segments: Segment[] = [];
    for (const path of paths) {
        if (isArc(path)) arcs.push(prepareArc(path));
        else segments.push(...polylineSegments(path));
    }
    return (x, y) => {
        let nearest = Infinity;
        for (const segment of segments) {
            const distance = distanceAlong(
                x,
                y,
                segment.startX,
                segment.startY,
                segment.deltaX,
                segment.deltaY,
                segment.lengthSquared
            );
            if (distance < nearest) nearest = distance;
        }
        for (const arc of arcs) {
            const distance = distanceToArc(x, y, arc);
            if (distance < nearest) nearest = distance;
        }
        return nearest - halfWidth;
    };
}

/** A rounded rectangle. */
export const roundRect = (x0: number, y0: number, x1: number, y1: number, r: number): Sdf => {
    const cx = (x0 + x1) / 2,
        cy = (y0 + y1) / 2,
        hx = (x1 - x0) / 2 - r,
        hy = (y1 - y0) / 2 - r;
    return (x, y) => {
        const qx = Math.abs(x - cx) - hx,
            qy = Math.abs(y - cy) - hy;
        return len(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    };
};

/** The box around a circle of radius r (plus a margin). */
export const around = (cx: number, cy: number, r: number): Box => ({
    x0: cx - r - 1,
    y0: cy - r - 1,
    x1: cx + r + 1,
    y1: cy + r + 1,
});
