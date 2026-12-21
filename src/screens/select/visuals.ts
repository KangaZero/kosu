import { FillGradient, type Graphics, Matrix, type Texture } from "pixi.js";
import { cssRgba } from "@/core/color";
import { clamp01 } from "@/core/math";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import { Colors } from "@/ui/theme";

/**
 * Small rendering helpers shared by song select panels: cover-fit texture
 * fills (no stencil masks needed for rounded/sheared shapes) and star rows.
 * Beatmap art itself comes from app/beatmapArt.
 */
/** Texture fill matrix that covers a w×h box at (x, y) (CSS object-fit: cover). */
export function coverMatrix(tex: Texture, x: number, y: number, w: number, h: number): Matrix {
    const tw = tex.width || 1,
        th = tex.height || 1;
    const s = Math.max(w / tw, h / th);
    return new Matrix(s, 0, 0, s, x + (w - tw * s) / 2, y + (h - th * s) / 2);
}

export function coverFill(tex: Texture, x: number, y: number, w: number, h: number) {
    return { texture: tex, matrix: coverMatrix(tex, x, y, w, h), textureSpace: "global" as const };
}

/**
 * Song select's top wedges (info wedge, filter control) extend this far
 * past the screen edge / under the toolbar, so only their free corners
 * show (lazer's CORNER_RADIUS_HIDE_OFFSET).
 */
export const EDGE_HIDE = 20;
/** Corner radius of the free corners of the top wedges. */
export const WEDGE_RADIUS = 12;

/** Info wedge shade opacity: behind the title block, at the clear middle, and at both edges of the clear band. */
const WEDGE_SHADE_LEFT_ALPHA = 0.62;
const WEDGE_SHADE_CLEAREST_ALPHA = 0.18;
const WEDGE_SHADE_EDGE_ALPHA = 0.38;

/**
 * Info wedge shading: darker behind the title block on the left, light in
 * the middle so the art shows, a touch darker again under the stat bars.
 */
export function wedgeShade(): FillGradient {
    return new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 1, y: 0 },
        colorStops: [
            { offset: 0, color: cssRgba(Colors.black, WEDGE_SHADE_LEFT_ALPHA) },
            { offset: 0.35, color: cssRgba(Colors.black, WEDGE_SHADE_EDGE_ALPHA) },
            { offset: 0.6, color: cssRgba(Colors.black, WEDGE_SHADE_CLEAREST_ALPHA) },
            { offset: 1, color: cssRgba(Colors.black, WEDGE_SHADE_EDGE_ALPHA) },
        ],
        textureSpace: "local",
    });
}

/** Left-to-right darkening used over thumbnails so text stays readable. */
export function shadeGradient(fromAlpha: number, toAlpha: number, vertical = false): FillGradient {
    return new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: vertical ? { x: 0, y: 1 } : { x: 1, y: 0 },
        colorStops: [
            { offset: 0, color: `rgba(0,0,0,${fromAlpha})` },
            { offset: 1, color: `rgba(0,0,0,${toAlpha})` },
        ],
        textureSpace: "local",
    });
}

/** Star row: distance between star centres, in multiples of the full star radius. */
const STAR_SPACING = 2.2;
/** Star row: an unlit star's radius and the extra radius a fully lit one gains, as fractions of the full radius. */
const UNLIT_STAR_SCALE = 0.45;
const LIT_STAR_SCALE_GAIN = 0.55;
/** Star row: points per star, and the inner (notch) radius as a fraction of the outer radius. */
const STAR_POINTS = 5;
const STAR_INNER_RADIUS_RATIO = 0.45;
/** Star row: opacity (0–1) of a star with no rating left to fill it. */
const UNLIT_STAR_ALPHA = 0.2;

/**
 * lazer's StarCounter: ten stars, partial stars scaled down, unlit ones
 * faint. Drawn into `g` starting at (x, y centre).
 */
export function drawStarRow(
    g: Graphics,
    x: number,
    y: number,
    stars: number | null,
    size: number,
    color: number
): number {
    const step = size * STAR_SPACING;
    for (let i = 0; i < 10; i++) {
        const v = stars === null ? 0 : clamp01(stars - i);
        const r = size * (UNLIT_STAR_SCALE + LIT_STAR_SCALE_GAIN * v);
        g.star(x + i * step + size, y, STAR_POINTS, r, r * STAR_INNER_RADIUS_RATIO).fill({
            color,
            alpha: v > 0 ? 1 : UNLIT_STAR_ALPHA,
        });
    }
    return step * 10;
}

export function formatLength(ms: number): string {
    const s = Math.max(0, Math.round(ms / MILLISECONDS_PER_SECOND));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function formatBpm(min: number, max: number, main: number, rate = 1): string {
    const r = (v: number) => Math.round(v * rate);
    if (Math.abs(max - min) < 1) return String(r(main));
    return `${r(min)}-${r(max)} (${r(main)})`;
}
