import type { Graphics } from "pixi.js";
import { Colors } from "@/ui/theme";

/** Ring stroke width and dot radius, as fractions of the glyph's radius. */
const RING_WIDTH_FRACTION = 0.24;
const DOT_RADIUS_FRACTION = 0.4;

/**
 * osu!standard's ruleset glyph (lazer's OsuIcon.RulesetOsu): a ring
 * around a solid dot, centred on (x, y) with diameter `size`.
 */
export function drawRulesetIcon(
    g: Graphics,
    x: number,
    y: number,
    size: number,
    color: number = Colors.white,
    alpha = 1
): Graphics {
    const r = size / 2;
    const stroke = Math.max(1, r * RING_WIDTH_FRACTION);
    g.circle(x, y, r - stroke / 2).stroke({ width: stroke, color, alpha });
    g.circle(x, y, r * DOT_RADIUS_FRACTION).fill({ color, alpha });
    return g;
}
