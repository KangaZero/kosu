import { FillGradient } from "pixi.js";
import { KangaColors } from "@/ui/theme";

/** Which way the gradient runs across a shape: left → right, top → bottom, or top-left → bottom-right. */
export type GradientDirection = "horizontal" | "vertical" | "diagonal";

/** Start and end points of each direction, in a shape's local 0–1 space. */
const DIRECTION_ENDS: Readonly<
    Record<GradientDirection, { start: { x: number; y: number }; end: { x: number; y: number } }>
> = {
    horizontal: { start: { x: 0, y: 0 }, end: { x: 1, y: 0 } },
    vertical: { start: { x: 0, y: 0 }, end: { x: 0, y: 1 } },
    diagonal: { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } },
};

const gradients = new Map<GradientDirection, FillGradient>();

/**
 * kosu's cyan → pink brand gradient, for fills and strokes. Each direction
 * is created once, on first use (when Pixi is ready), and shared: in local
 * texture space one gradient stretches to any shape, so redrawing or
 * resizing never allocates another gradient texture.
 */
export function brandGradient(direction: GradientDirection): FillGradient {
    const cached = gradients.get(direction);
    if (cached) return cached;
    const gradient = new FillGradient({
        type: "linear",
        ...DIRECTION_ENDS[direction],
        colorStops: [
            { offset: 0, color: KangaColors.strokeFrom },
            { offset: 1, color: KangaColors.strokeTo },
        ],
        textureSpace: "local",
    });
    gradients.set(direction, gradient);
    return gradient;
}
