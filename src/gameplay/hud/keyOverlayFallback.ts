import { cssRgba } from "@/core/color";
import { canvasTexture } from "@/graphics/canvasTexture";
import type { SkinTexture } from "@/skin/LegacySkin";
import { Colors, UiColors } from "@/ui/theme";

/**
 * kosu's own stand-ins for osu!'s inputoverlay-key and
 * inputoverlay-background (drawn here, not copied), at @2x and the
 * suggested sizes (43×46 and 193×55 units), so the legacy HUD layout
 * always has stable's key overlay even when a skin ships neither image.
 * The key is near-white so stable's press tints and the skin's
 * InputOverlayText colour (black by default) read on it.
 */
let key: SkinTexture | null = null;
let background: SkinTexture | null = null;

/** The key texture's size, px at @2x. */
const KEY_TEXTURE_WIDTH = 86;
const KEY_TEXTURE_HEIGHT = 92;
/** The keycap's inset from the texture edge on every side, its corner radius and outline width, px. */
const KEY_INSET = 3;
const KEY_CORNER_RADIUS = 14;
const KEY_OUTLINE_WIDTH = 3;
/** The top sheen: side and top insets (px), height as a fraction of the space inside them, corner radius (px). */
const SHEEN_SIDE_INSET = 9;
const SHEEN_TOP_INSET = 8;
const SHEEN_HEIGHT_FRACTION = 0.45;
const SHEEN_CORNER_RADIUS = 9;
/** The background strip's size, px at @2x, and the radius of its two rounded (screen-left) corners. */
const BACKGROUND_TEXTURE_WIDTH = 386;
const BACKGROUND_TEXTURE_HEIGHT = 110;
const BACKGROUND_CORNER_RADIUS = 18;

/** Opacity of a key's dark outline. */
const KEY_OUTLINE_ALPHA = 0.45;
/** Opacity of the white sheen across a key's top. */
const KEY_SHEEN_ALPHA = 0.55;
/** Opacity of the background well at its top and bottom (it darkens downwards). */
const WELL_TOP_ALPHA = 0.55;
const WELL_BOTTOM_ALPHA = 0.75;
/** Opacity of the well's light outline. */
const WELL_OUTLINE_ALPHA = 0.25;

export function fallbackKeyTexture(): SkinTexture {
    key ??= {
        texture: canvasTexture(KEY_TEXTURE_WIDTH, KEY_TEXTURE_HEIGHT, (g, w, h) => {
            const grad = g.createLinearGradient(0, 0, 0, h);
            grad.addColorStop(0, cssRgba(Colors.white, 1));
            grad.addColorStop(1, cssRgba(UiColors.keyOverlayFaceBottom, 1));
            rounded(g, KEY_INSET, KEY_INSET, w - 2 * KEY_INSET, h - 2 * KEY_INSET, KEY_CORNER_RADIUS);
            g.fillStyle = grad;
            g.fill();
            g.lineWidth = KEY_OUTLINE_WIDTH;
            g.strokeStyle = cssRgba(UiColors.keyOverlayOutline, KEY_OUTLINE_ALPHA);
            g.stroke();
            // A soft top sheen, like a keycap.
            rounded(
                g,
                SHEEN_SIDE_INSET,
                SHEEN_TOP_INSET,
                w - 2 * SHEEN_SIDE_INSET,
                (h - 2 * SHEEN_TOP_INSET) * SHEEN_HEIGHT_FRACTION,
                SHEEN_CORNER_RADIUS
            );
            g.fillStyle = cssRgba(Colors.white, KEY_SHEEN_ALPHA);
            g.fill();
        }),
        scale: 0.5,
    };
    return key;
}

export function fallbackBackgroundTexture(): SkinTexture {
    // Drawn unrotated: x runs down the screen, y = 0 is the screen's right edge.
    background ??= {
        texture: canvasTexture(BACKGROUND_TEXTURE_WIDTH, BACKGROUND_TEXTURE_HEIGHT, (g, w, h) => {
            g.beginPath();
            g.moveTo(0, 0);
            g.lineTo(w, 0);
            g.lineTo(w, h - BACKGROUND_CORNER_RADIUS);
            g.quadraticCurveTo(w, h, w - BACKGROUND_CORNER_RADIUS, h);
            g.lineTo(BACKGROUND_CORNER_RADIUS, h);
            g.quadraticCurveTo(0, h, 0, h - BACKGROUND_CORNER_RADIUS);
            g.closePath();
            const grad = g.createLinearGradient(0, 0, 0, h);
            grad.addColorStop(0, cssRgba(UiColors.keyOverlayWell, WELL_TOP_ALPHA));
            grad.addColorStop(1, cssRgba(UiColors.keyOverlayWell, WELL_BOTTOM_ALPHA));
            g.fillStyle = grad;
            g.fill();
            g.lineWidth = 2;
            g.strokeStyle = cssRgba(Colors.white, WELL_OUTLINE_ALPHA);
            g.stroke();
        }),
        scale: 0.5,
    };
    return background;
}

function rounded(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
}
