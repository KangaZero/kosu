import type { Graphics } from "pixi.js";
import { SHEAR } from "@/ui/theme";

/** Hit test of a sheared shape (corner rounding ignored). */
export interface ShearedHitArea {
    contains(x: number, y: number): boolean;
}

/**
 * Parallelogram with rounded corners, `width` wide including the lean (the
 * top edge spans [shear, width], the bottom edge [0, width - shear]).
 */
export function drawSheared(
    graphics: Graphics,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
    shear = height * SHEAR
): Graphics {
    const cornerRadius = Math.max(0, Math.min(radius, height / 2, (width - shear) / 2));
    const points = [
        { x: x + shear, y },
        { x: x + width, y },
        { x: x + width - shear, y: y + height },
        { x, y: y + height },
    ];
    return cornerRadius > 0 ? graphics.roundShape(points, cornerRadius) : graphics.poly(points);
}

/** Hit test matching `drawSheared` (corner rounding ignored). */
export function shearedHitArea(width: number, height: number, shear = height * SHEAR): ShearedHitArea {
    return {
        contains: (x: number, y: number) => {
            if (y < 0 || y > height) return false;
            const offset = shear * (1 - y / height);
            return x >= offset && x <= width - shear + offset;
        },
    };
}
