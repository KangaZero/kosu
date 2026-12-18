import { CHANNEL_MAX } from "@/core/color";
import { clamp } from "@/core/math";
// Procedural osu!-style slider ball + cursor trail textures (ported verbatim
// from the tuned scripts/sliderBall.js; shading constants are deliberate).
// The atlas sliderb.png center is ~12% opaque black: the clipped body
// edge shows straight through the "thumb", reading as the slider being
// cut off underneath it. Stable's ball is an opaque white core with
// pronounced top-light shading (bright crown fading to a dim base), a
// soft specular sheen upper-left, a defined gray rim and a feathered
// edge, sized to the track width. Shading stays grayscale (stable's
// ball is untinted white); tests pin the core near-white.
//
// Pure functions (no PIXI import) so tests can assert the profiles
// headlessly. Buffers are premultiplied RGBA: declare alphaMode
// 'premultiplied-alpha' on upload, or v8 double-premultiplies and the
// sprite renders dark (same lesson as the slider gradient texture).
export const BALL_SIZE = 256;
const CENTER = (BALL_SIZE - 1) / 2; // 127.5: pixel-center symmetric
/** Ball rings (px from the centre): the opaque core, the gray rim around it, then the feathered edge. */
const CORE_RADIUS = 96;
const RIM_OUTER_RADIUS = 108;
const EDGE_OUTER_RADIUS = 126;
const RIM_WIDTH = RIM_OUTER_RADIUS - CORE_RADIUS;
const EDGE_WIDTH = EDGE_OUTER_RADIUS - RIM_OUTER_RADIUS;
/** Core shading (0–255 levels): the radial falloff from white, and the top light's crown / base swing. */
const CORE_FALLOFF = 18;
const TOP_LIGHT_STRENGTH = 20;
/** Specular sheen: its centre (px up and left of the ball's), radius (px) and peak brightening (levels). */
const SHEEN_OFFSET_X = 30;
const SHEEN_OFFSET_Y = 38;
const SHEEN_RADIUS = 55;
const SHEEN_STRENGTH = 8;
/** Gray rim levels: where it meets the core (white less the core falloff) and its outer edge, which the feather keeps. */
const RIM_INNER_LEVEL = CHANNEL_MAX - CORE_FALLOFF;
const RIM_OUTER_LEVEL = 140;
/** Premultiplied RGBA bytes; alpha is the fourth. */
const RGBA_CHANNELS = 4;
const ALPHA_OFFSET = 3;

export function makeSliderBallData(): { data: Uint8Array; width: number; height: number } {
    const S = BALL_SIZE;
    const buff = new Uint8Array(S * S * RGBA_CHANNELS);
    for (let y = 0; y < S; ++y) {
        for (let x = 0; x < S; ++x) {
            const d = Math.hypot(x - CENTER, y - CENTER);
            let rgb: number, alpha: number;
            if (d <= CORE_RADIUS) {
                // opaque core: radial falloff (255 -> 237), pronounced
                // top-light gradient (crown +20, base -20, fading out at
                // the rim so it meets the gray rim exactly), plus a soft
                // specular sheen upper-left
                const u = d / CORE_RADIUS;
                const dir = ((CENTER - y) / CORE_RADIUS) * (1 - u * u) * TOP_LIGHT_STRENGTH;
                const hx = x - (CENTER - SHEEN_OFFSET_X),
                    hy = y - (CENTER - SHEEN_OFFSET_Y);
                const hd = Math.hypot(hx, hy) / SHEEN_RADIUS;
                const sheen = hd >= 1 ? 0 : SHEEN_STRENGTH * (1 - hd * hd) * (1 - hd * hd);
                rgb = Math.round(clamp(CHANNEL_MAX - CORE_FALLOFF * u * u + dir + sheen, 0, CHANNEL_MAX));
                alpha = CHANNEL_MAX;
            } else if (d <= RIM_OUTER_RADIUS) {
                // defined gray rim (237 -> 140), still opaque
                const u = (d - CORE_RADIUS) / RIM_WIDTH;
                rgb = Math.round(RIM_INNER_LEVEL - (RIM_INNER_LEVEL - RIM_OUTER_LEVEL) * u);
                alpha = CHANNEL_MAX;
            } else if (d < EDGE_OUTER_RADIUS) {
                // soft feathered edge to transparent
                const u = (d - RIM_OUTER_RADIUS) / EDGE_WIDTH;
                rgb = RIM_OUTER_LEVEL;
                alpha = Math.round(CHANNEL_MAX * (1 - u));
            } else {
                rgb = 0;
                alpha = 0;
            }
            // premultiply (white/gray source: rgb >= alpha blend base)
            const o = (y * S + x) * RGBA_CHANNELS;
            buff[o] = Math.round((rgb * alpha) / CHANNEL_MAX);
            buff[o + 1] = Math.round((rgb * alpha) / CHANNEL_MAX);
            buff[o + 2] = Math.round((rgb * alpha) / CHANNEL_MAX);
            buff[o + ALPHA_OFFSET] = alpha;
        }
    }
    return { data: buff, width: S, height: S };
}
