import { Container, Graphics, Sprite } from "pixi.js";
import { STABLE_MAGIC_SCALE } from "@/app/cursor/CursorSkin";
import { scaleColor } from "@/core/color";
import { clamp } from "@/core/math";
import { comboNumber } from "@/gameplay/drawables/context";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { INITIAL_CONTROL_WIDTH } from "@/overlays/settings/rows";
import type { SkinTexture } from "@/skin/LegacySkin";
import { SkinChain } from "@/skin/SkinChain";
import type { SkinManager } from "@/skin/SkinManager";
import { Box } from "@/ui/Box";
import { Colors, UiColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** A hit circle's diameter in osu! units. */
const CIRCLE_DIAMETER_OSU_UNITS = 128;
/** Circle radius in the preview (px); osu! units scale so a circle is 128 of them. */
const R = 24;
const UNIT = (R * 2) / CIRCLE_DIAMETER_OSU_UNITS;
const HEIGHT = 150;

/** Combo and slider-border colour when the skin sets none. */
const FALLBACK_COMBO_COLOUR = Colors.white;
const FALLBACK_SLIDER_BORDER = Colors.white;
/**
 * Slider look when the skin has no kosu extras: border thickness as a
 * fraction of the circle radius, and the body's edge and centre opacity (0–1).
 */
const FALLBACK_BORDER_WIDTH = 0.128;
const FALLBACK_EDGE_OPACITY = 0.8;
const FALLBACK_CENTRE_OPACITY = 0.3;

/** Row width (px) the scene is laid out for, and the clamp on how far other widths stretch it. */
const DESIGN_WIDTH = 380;
const LAYOUT_SCALE_MIN = 0.8;
const LAYOUT_SCALE_MAX = 1.3;

/** The slider: its left margin, length at layout scale 1, and drop below the row's middle (px). */
const SLIDER_LEFT_MARGIN = 18;
const SLIDER_LENGTH = 150;
const SLIDER_DROP = 22;
/** Points along the slider (0–1 of its length): the two ticks and the ball. */
const FIRST_TICK_PROGRESS = 0.3;
const SECOND_TICK_PROGRESS = 0.48;
const BALL_PROGRESS = 0.72;

/**
 * The two circles after the slider: the second's gap from the slider end
 * (circle radii), its minimum x (0–1 of the row width) and rise above the
 * middle (px); the third's distance from the second (radii), drop below the
 * middle (px), combo number, and approach circle scale (× the hit circle).
 */
const SECOND_CIRCLE_GAP = 2.2;
const SECOND_CIRCLE_MIN_X = 0.6;
const SECOND_CIRCLE_RISE = 24;
const THIRD_CIRCLE_SPACING = 2.3;
const THIRD_CIRCLE_DROP = 18;
const THIRD_CIRCLE_NUMBER = 3;
const APPROACH_CIRCLE_SCALE = 1.7;

/**
 * Judgements: the 100's x offset from the slider head (radii) and rise above
 * the middle (px); the miss's right margin and rise (px).
 */
const HIT100_OFFSET = 1.4;
const HIT100_RISE = 30;
const MISS_RIGHT_MARGIN = 22;
const MISS_RISE = 34;

/** Extra scale on the cursor and its trail, on top of stable's magic scale and the osu!-unit scale. */
const CURSOR_SIZE_FACTOR = 0.5;
/** The cursor's right margin and drop below the middle (px). */
const CURSOR_RIGHT_MARGIN = 26;
const CURSOR_DROP = 44;
/**
 * Cursor trail: sprite count, each sprite's step left and down from the
 * cursor (px), and the exponent of its alpha falloff.
 */
const TRAIL_LENGTH = 14;
const TRAIL_STEP_X = 5;
const TRAIL_STEP_Y = 0.8;
const TRAIL_FADE_EXPONENT = 1.7;

/**
 * A small still of kosu's skin as the options make it: a slider with
 * its ball, ticks and reverse arrow, two circles (one approaching), a 100
 * and a miss, and the cursor with its trail. Redrawn whenever the skin is.
 */
export class KosuSkinPreview extends UIComponent {
    private readonly bg = new Box({
        color: UiColors.skinPreviewBackground,
        radius: 8,
        border: { width: 1, color: Colors.white, alpha: 0.08 },
    });
    private readonly scene = new Container();

    constructor(private readonly skins: SkinManager) {
        super();
        this.addChild(this.bg, this.scene);
        this.scene.eventMode = "none";
        this.disposer.add(skins.defaultChanged.add(() => this.draw()));
        if (!skins.loaded) void skins.ready.then(() => !this.destroyed && this.draw());
        this.resize(INITIAL_CONTROL_WIDTH, HEIGHT);
    }

    protected override onResize(w: number, h: number): void {
        this.bg.resize(w, h);
        this.draw();
    }

    private draw(): void {
        for (const c of this.scene.removeChildren()) c.destroy({ children: true });
        if (!this.skins.loaded || this._w <= 0) return;
        const skin = this.skins.default;
        const chain = new SkinChain([{ skin }]);
        const tex = (name: string): SkinTexture | null => skin.texture(name);
        const colours = skin.config.comboColours ?? [FALLBACK_COMBO_COLOUR];
        const colour = (index: number): number => colours[index % colours.length] ?? FALLBACK_COMBO_COLOUR;
        const extras = skin.extras?.slider;
        const sprite = (
            t: SkinTexture | null,
            x: number,
            y: number,
            scale = UNIT,
            tint: number = Colors.white
        ): Sprite | null => {
            if (!t) return null;
            const s = new Sprite(t.texture);
            s.anchor.set(ANCHOR_CENTRE);
            s.position.set(x, y);
            s.scale.set(t.scale * scale);
            s.tint = tint;
            this.scene.addChild(s);
            return s;
        };
        const hitCircle = (x: number, y: number, n: number, c: number) => {
            sprite(tex("hitcircle"), x, y, UNIT, c);
            sprite(tex("hitcircleoverlay"), x, y);
            const num = comboNumber(chain, n, R);
            if (num) {
                num.position.set(x, y);
                this.scene.addChild(num);
            }
        };

        // Lay the scene out across the row's width.
        const w = this._w,
            cy = HEIGHT / 2;
        const layoutScale = clamp(w / DESIGN_WIDTH, LAYOUT_SCALE_MIN, LAYOUT_SCALE_MAX);

        // The slider: border, then the track (kosu's body profile), ticks, ball, reverse arrow.
        const sliderStartX = SLIDER_LEFT_MARGIN + R,
            sliderEndX = sliderStartX + SLIDER_LENGTH * layoutScale,
            sliderY = cy + SLIDER_DROP;
        const border = extras?.comboBorder ? colour(0) : (skin.config.sliderBorder ?? FALLBACK_SLIDER_BORDER);
        const track = skin.config.sliderTrackOverride ?? colour(0);
        const shade = 1 - (extras?.shade ?? 0);
        const shaded = scaleColor(track, shade);
        const inner = R * (1 - (extras?.borderWidth ?? FALLBACK_BORDER_WIDTH));
        const body = new Graphics()
            .moveTo(sliderStartX, sliderY)
            .lineTo(sliderEndX, sliderY)
            .stroke({ width: R * 2, color: border, cap: "round" })
            .moveTo(sliderStartX, sliderY)
            .lineTo(sliderEndX, sliderY)
            .stroke({ width: inner * 2, color: UiColors.skinPreviewBackground, cap: "round" })
            .moveTo(sliderStartX, sliderY)
            .lineTo(sliderEndX, sliderY)
            .stroke({
                width: inner * 2,
                color: shaded,
                cap: "round",
                alpha:
                    ((extras?.edgeOpacity ?? FALLBACK_EDGE_OPACITY) +
                        (extras?.centreOpacity ?? FALLBACK_CENTRE_OPACITY)) /
                    2,
            });
        this.scene.addChild(body);
        for (const progress of [FIRST_TICK_PROGRESS, SECOND_TICK_PROGRESS]) {
            sprite(tex("sliderscorepoint"), sliderStartX + (sliderEndX - sliderStartX) * progress, sliderY);
        }
        const arrow = sprite(tex("reversearrow"), sliderEndX, sliderY);
        if (arrow) arrow.rotation = Math.PI;
        sprite(tex("sliderb"), sliderStartX + (sliderEndX - sliderStartX) * BALL_PROGRESS, sliderY);
        hitCircle(sliderStartX, sliderY, 1, colour(0));

        // Two circles: the second still approaching.
        const secondCircleX = Math.max(sliderEndX + R * SECOND_CIRCLE_GAP, w * SECOND_CIRCLE_MIN_X),
            secondCircleY = cy - SECOND_CIRCLE_RISE;
        hitCircle(secondCircleX, secondCircleY, 2, colour(1));
        const thirdCircleX = secondCircleX + R * THIRD_CIRCLE_SPACING,
            thirdCircleY = cy + THIRD_CIRCLE_DROP;
        hitCircle(thirdCircleX, thirdCircleY, THIRD_CIRCLE_NUMBER, colour(2));
        sprite(tex("approachcircle"), thirdCircleX, thirdCircleY, UNIT * APPROACH_CIRCLE_SCALE, colour(2));

        // Judgements over the first circle's spot and beside the last.
        const j100 = tex("hit100");
        if (j100 && j100.texture.width > 2) sprite(j100, sliderStartX + R * HIT100_OFFSET, cy - HIT100_RISE);
        sprite(tex("hit0"), Math.min(w - MISS_RIGHT_MARGIN, thirdCircleX + R * 2), cy - MISS_RISE);

        // The cursor, its trail trailing in from the left.
        const cursorScale = (CURSOR_SIZE_FACTOR / STABLE_MAGIC_SCALE) * UNIT * 2;
        const cursorX = Math.min(w - CURSOR_RIGHT_MARGIN, thirdCircleX + R * 2),
            cursorY = cy + CURSOR_DROP;
        const trail = tex("cursortrail");
        if (trail) {
            for (let i = 1; i <= TRAIL_LENGTH; i++) {
                const t = sprite(trail, cursorX - i * TRAIL_STEP_X, cursorY + i * TRAIL_STEP_Y, cursorScale);
                if (t) {
                    t.alpha = (1 - i / (TRAIL_LENGTH + 1)) ** TRAIL_FADE_EXPONENT;
                    t.blendMode = "add";
                }
            }
        }
        sprite(tex("cursor"), cursorX, cursorY, cursorScale);
        sprite(tex("cursormiddle"), cursorX, cursorY, cursorScale);
    }
}
