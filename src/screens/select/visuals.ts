import { FillGradient, type Graphics, Matrix, type Texture } from "pixi.js";
import { cssRgba } from "@/core/color";
import { clamp01 } from "@/core/math";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import { Colors, KangaColors } from "@/ui/theme";

/**
 * Small rendering helpers shared by song select panels: cover-fit texture
 * fills (no stencil masks needed for rounded shapes) and star rows.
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
/** Info wedge card opacity over the beatmap art: at its left edge (behind the title block) and its right edge. */
const WEDGE_CARD_LEFT_ALPHA = 0.95;
const WEDGE_CARD_RIGHT_ALPHA = 0.7;

let wedgeGradient: FillGradient | null = null;

/**
 * Info wedge card over the beatmap art: KangaColors.card, nearly opaque
 * behind the title block, letting the art through toward the right. One
 * shared gradient (local texture space stretches it to any size).
 */
export function wedgeCardGradient(): FillGradient {
    wedgeGradient ??= new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 1, y: 0 },
        colorStops: [
            { offset: 0, color: cssRgba(KangaColors.card, WEDGE_CARD_LEFT_ALPHA) },
            { offset: 1, color: cssRgba(KangaColors.card, WEDGE_CARD_RIGHT_ALPHA) },
        ],
        textureSpace: "local",
    });
    return wedgeGradient;
}

/** Shade gradients by their arguments: callers pass a few fixed alphas, so this stays small. */
const shadeGradients = new Map<string, FillGradient>();

/**
 * Black darkening over thumbnails so text stays readable: left to right, or
 * top to bottom when `vertical`. Shared per argument set, like wedgeCardGradient.
 */
export function shadeGradient(fromAlpha: number, toAlpha: number, vertical = false): FillGradient {
    const key = `${fromAlpha}|${toAlpha}|${vertical}`;
    let gradient = shadeGradients.get(key);
    if (gradient === undefined) {
        gradient = new FillGradient({
            type: "linear",
            start: { x: 0, y: 0 },
            end: vertical ? { x: 0, y: 1 } : { x: 1, y: 0 },
            colorStops: [
                { offset: 0, color: cssRgba(Colors.black, fromAlpha) },
                { offset: 1, color: cssRgba(Colors.black, toAlpha) },
            ],
            textureSpace: "local",
        });
        shadeGradients.set(key, gradient);
    }
    return gradient;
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
