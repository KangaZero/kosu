/**
 * CPU side of the slider renderer (pure functions, unit tested).
 *
 * A slider body is the union of capsules (segment ± radius) along its
 * path. Each path segment becomes one quad, extended by the radius at
 * both ends so the rounded caps/joins fit inside it; the GPU prepass
 * then writes a per-fragment distance coverage with MAX blending, which
 * resolves overlaps, kinks and folds exactly without CPU geometry work.
 */

import type { PathPoint } from "@/beatmap/types";
import { CHANNEL_MAX, normalizedChannels, scaleColor } from "@/core/color";
import { elementAt } from "@/core/typeHelpers";
import { Colors } from "@/ui/theme";

/** Capsule quad layout: four corners of two floats (x, y) each, drawn as two triangles of three indices. */
const CORNERS_PER_QUAD = 4;
const FLOATS_PER_VERTEX = 2;
const INDICES_PER_TRIANGLE = 3;
export const FLOATS_PER_QUAD = CORNERS_PER_QUAD * FLOATS_PER_VERTEX;
export const INDICES_PER_QUAD = 2 * INDICES_PER_TRIANGLE;
const LAST_QUAD_CORNER = CORNERS_PER_QUAD - 1;
/**
 * A quad's two triangles, as corner numbers: corners run start − across, start + across, end − across,
 * end + across (for a screen-aligned quad: top-left, top-right, bottom-left, bottom-right).
 */
export const QUAD_TRIANGLE_CORNERS: readonly number[] = [0, 1, 2, 2, 1, LAST_QUAD_CORNER];

/** Path progress (t) differences below this count as zero. */
const PROGRESS_EPSILON = 1e-12;
/** Positions (osu! px) closer than this on both axes are exact duplicates. */
const DUPLICATE_POSITION_EPSILON = 1e-9;
/** Points (osu! px) closer than this on both axes are near-coincident, and the later one is dropped. */
const MIN_POINT_SPACING = 1e-5;
/** Length (osu! px) of the stand-in segment a fully degenerate path becomes. */
const DEGENERATE_SEGMENT_LENGTH = 0.001;

/** Gradient LUT texels are RGBA bytes; alpha is the fourth. */
const RGBA_CHANNELS = 4;
const ALPHA_OFFSET = 3;
/** Track and border colour when neither the skin nor the combo gives one. */
const FALLBACK_SLIDER_COLOR = Colors.white;

export interface CapsuleQuads {
    pos: Float32Array;
    segA: Float32Array;
    segB: Float32Array;
    index: Uint32Array;
    quads: number;
}

export interface Bounds {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}

/**
 * Snaking: the visible part of the path [fromT, toT] with exact
 * interpolated end points, so the moving head is a true round cap.
 * `pts` must be sorted by t.
 */
export function partialPoints(pts: readonly PathPoint[], fromT: number, toT: number): PathPoint[] {
    const out: PathPoint[] = [];
    const n = pts.length;
    if (!n) return out;
    const first = elementAt(pts, 0);
    const last = elementAt(pts, n - 1);
    const at = (t: number): PathPoint => {
        if (t <= first.t) return { x: first.x, y: first.y, t };
        if (t >= last.t) return { x: last.x, y: last.y, t };
        let lo = 0,
            hi = n - 1;
        while (hi - lo > 1) {
            const mid = (lo + hi) >> 1;
            if (elementAt(pts, mid).t <= t) lo = mid;
            else hi = mid;
        }
        const segmentStart = elementAt(pts, lo),
            segmentEnd = elementAt(pts, hi);
        const span = segmentEnd.t - segmentStart.t;
        const fraction = span > PROGRESS_EPSILON ? (t - segmentStart.t) / span : 0;
        return {
            x: segmentStart.x + (segmentEnd.x - segmentStart.x) * fraction,
            y: segmentStart.y + (segmentEnd.y - segmentStart.y) * fraction,
            t,
        };
    };
    if (fromT > first.t + PROGRESS_EPSILON) out.push(at(fromT));
    for (const point of pts) if (point.t >= fromT && point.t <= toT) out.push(point);
    if (toT < last.t - PROGRESS_EPSILON) out.push(at(toT));
    // An on-grid cut duplicates that point (kept + interpolated); drop exact
    // consecutive duplicates. The first point has no previous one and stays.
    return out.filter((point, index) => {
        const previous = out[index - 1];
        return (
            previous === undefined ||
            Math.abs(point.x - previous.x) > DUPLICATE_POSITION_EPSILON ||
            Math.abs(point.y - previous.y) > DUPLICATE_POSITION_EPSILON ||
            Math.abs(point.t - previous.t) > PROGRESS_EPSILON
        );
    });
}

/**
 * One quad per segment, extended by `radius` along the segment at both
 * ends. Near-coincident points are dropped (neighbouring quads cover the
 * joint); a fully degenerate path becomes a tiny segment so the mesh is
 * never empty and never produces NaN normals.
 */
export function capsuleQuads(pts0: readonly { x: number; y: number }[], radius: number): CapsuleQuads {
    let pts: { x: number; y: number }[] = [];
    for (let pointIndex = 0; pointIndex < pts0.length; pointIndex++) {
        const point = elementAt(pts0, pointIndex);
        // The first point has no previous one and is always kept.
        const previous = pts0[pointIndex - 1];
        if (
            previous === undefined ||
            Math.abs(point.x - previous.x) > MIN_POINT_SPACING ||
            Math.abs(point.y - previous.y) > MIN_POINT_SPACING
        ) {
            pts.push(point);
        }
    }
    if (pts.length < 2) {
        const p0 = pts0[0] ?? { x: 0, y: 0 };
        pts = [
            { x: p0.x, y: p0.y },
            { x: p0.x + DEGENERATE_SEGMENT_LENGTH, y: p0.y },
        ];
    }
    const quads = pts.length - 1;
    const pos = new Float32Array(quads * FLOATS_PER_QUAD);
    const segA = new Float32Array(quads * FLOATS_PER_QUAD);
    const segB = new Float32Array(quads * FLOATS_PER_QUAD);
    const index = new Uint32Array(quads * INDICES_PER_QUAD);
    for (let quadIndex = 0; quadIndex < quads; quadIndex++) {
        const segmentStart = elementAt(pts, quadIndex),
            segmentEnd = elementAt(pts, quadIndex + 1);
        const deltaX = segmentEnd.x - segmentStart.x,
            deltaY = segmentEnd.y - segmentStart.y;
        const segmentLength = Math.hypot(deltaX, deltaY);
        const radiusScale = radius / segmentLength;
        const alongX = deltaX * radiusScale,
            alongY = deltaY * radiusScale; // direction × radius
        const acrossX = -alongY,
            acrossY = alongX; // normal × radius
        const extendedStartX = segmentStart.x - alongX,
            extendedStartY = segmentStart.y - alongY;
        const extendedEndX = segmentEnd.x + alongX,
            extendedEndY = segmentEnd.y + alongY;
        const vertexOffset = quadIndex * FLOATS_PER_QUAD;
        // Corners in vertex order: extended start − across, start + across, end − across, end + across.
        const startPlusOffset = vertexOffset + FLOATS_PER_VERTEX,
            endMinusOffset = startPlusOffset + FLOATS_PER_VERTEX,
            endPlusOffset = endMinusOffset + FLOATS_PER_VERTEX;
        pos[vertexOffset] = extendedStartX - acrossX;
        pos[vertexOffset + 1] = extendedStartY - acrossY;
        pos[startPlusOffset] = extendedStartX + acrossX;
        pos[startPlusOffset + 1] = extendedStartY + acrossY;
        pos[endMinusOffset] = extendedEndX - acrossX;
        pos[endMinusOffset + 1] = extendedEndY - acrossY;
        pos[endPlusOffset] = extendedEndX + acrossX;
        pos[endPlusOffset + 1] = extendedEndY + acrossY;
        for (let corner = 0; corner < CORNERS_PER_QUAD; corner++) {
            segA[vertexOffset + 2 * corner] = segmentStart.x;
            segA[vertexOffset + 2 * corner + 1] = segmentStart.y;
            segB[vertexOffset + 2 * corner] = segmentEnd.x;
            segB[vertexOffset + 2 * corner + 1] = segmentEnd.y;
        }
        // The two triangles of QUAD_TRIANGLE_CORNERS, offset to this quad's corners.
        const indexOffset = quadIndex * INDICES_PER_QUAD,
            secondTriangleOffset = indexOffset + INDICES_PER_TRIANGLE,
            firstVertex = quadIndex * CORNERS_PER_QUAD;
        index[indexOffset] = firstVertex;
        index[indexOffset + 1] = firstVertex + 1;
        index[indexOffset + 2] = firstVertex + 2;
        index[secondTriangleOffset] = firstVertex + 2;
        index[secondTriangleOffset + 1] = firstVertex + 1;
        index[secondTriangleOffset + 2] = firstVertex + LAST_QUAD_CORNER;
    }
    return { pos, segA, segB, index, quads };
}

export function boundsOf(pos: Float32Array): Bounds {
    let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
    for (let index = 0; index < pos.length; index += 2) {
        const vertexX = elementAt(pos, index);
        const vertexY = elementAt(pos, index + 1);
        if (vertexX < x0) x0 = vertexX;
        if (vertexX > x1) x1 = vertexX;
        if (vertexY < y0) y0 = vertexY;
        if (vertexY > y1) y1 = vertexY;
    }
    return { x0, y0, x1, y1 };
}

/** A slider body's profile across its width (kosu's generated skin can change it; osu! skins can't). */
export interface SliderProfile {
    /** Border width as a fraction of the radius. */
    borderWidth: number;
    edgeOpacity: number;
    centreOpacity: number;
    /** Mix the track colour this far towards black. */
    shade: number;
    /** Border in each row's combo colour instead of `border`. */
    comboBorder: boolean;
}

/** osu!'s own profile (what every osu! skin gets). */
export const LEGACY_SLIDER_PROFILE: SliderProfile = {
    borderWidth: 0.128,
    edgeOpacity: 0.8,
    centreOpacity: 0.3,
    shade: 0,
    comboBorder: false,
};

/**
 * Gradient LUT rows (one per combo colour), premultiplied RGBA, sampled
 * by (1 − coverage). Ported from the tuned legacy profile: white border
 * (12.8%), inner track fading 0.8 → 0.3 opacity toward the centre, tiny
 * blur bands at the rim and the border/track boundary. `profile` changes
 * the widths and opacities (kosu's skin options).
 */
export function sliderLutData(
    colors: readonly number[],
    trackOverride: number | null,
    border: number | null,
    profile: SliderProfile
): { data: Uint8Array; width: number; height: number } {
    const borderwidth = profile.borderWidth;
    const innerPortion = 1 - borderwidth;
    const edgeOpacity = profile.edgeOpacity;
    const centerOpacity = profile.centreOpacity;
    const blurrate = 0.015;
    const width = 200;
    const rows = Math.max(1, colors.length);
    const buff = new Uint8Array(rows * width * RGBA_CHANNELS);
    for (let k = 0; k < rows; k++) {
        const base = trackOverride ?? colors[k] ?? FALLBACK_SLIDER_COLOR;
        const keep = 1 - profile.shade;
        const tint = scaleColor(base, keep);
        const bordertint = profile.comboBorder
            ? (colors[k] ?? FALLBACK_SLIDER_COLOR)
            : (border ?? FALLBACK_SLIDER_COLOR);
        const [borderR, borderG, borderB] = normalizedChannels(bordertint);
        const borderA = 1.0;
        const [innerR, innerG, innerB] = normalizedChannels(tint);
        const innerA = 1.0;
        for (let i = 0; i < width; i++) {
            const position = i / width;
            let R: number, G: number, B: number, A: number;
            if (position >= innerPortion) {
                R = borderR;
                G = borderG;
                B = borderB;
                A = borderA;
            } else {
                R = innerR;
                G = innerG;
                B = innerB;
                A = innerA * (((edgeOpacity - centerOpacity) * position) / innerPortion + centerOpacity);
            }
            R *= A;
            G *= A;
            B *= A;
            if (1 - position < blurrate) {
                const f = (1 - position) / blurrate;
                R *= f;
                G *= f;
                B *= f;
                A *= f;
            }
            if (innerPortion - position > 0 && innerPortion - position < blurrate) {
                const mu = (innerPortion - position) / blurrate;
                R = mu * R + (1 - mu) * borderR * borderA;
                G = mu * G + (1 - mu) * borderG * borderA;
                B = mu * B + (1 - mu) * borderB * borderA;
                A = mu * innerA + (1 - mu) * borderA;
            }
            const o = (k * width + i) * RGBA_CHANNELS;
            buff[o] = R * CHANNEL_MAX;
            buff[o + 1] = G * CHANNEL_MAX;
            buff[o + 2] = B * CHANNEL_MAX;
            buff[o + ALPHA_OFFSET] = A * CHANNEL_MAX;
        }
    }
    return { data: buff, width, height: rows };
}
