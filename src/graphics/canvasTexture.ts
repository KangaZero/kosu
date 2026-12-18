import { Texture } from "pixi.js";

/** Draws onto a fresh 2D canvas of the given size. */
export type CanvasPainter = (context: CanvasRenderingContext2D, width: number, height: number) => void;

/**
 * Paints a `width`×`height` canvas and wraps it in a texture.
 * Falls back to `Texture.WHITE` when the browser gives no 2D context.
 */
export function canvasTexture(width: number, height: number, paint: CanvasPainter): Texture {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return Texture.WHITE;
    paint(context, width, height);
    return Texture.from(canvas);
}
