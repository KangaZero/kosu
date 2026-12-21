import { Container, Graphics, Sprite, type Text } from "pixi.js";
import { lerpColor } from "@/core/color";
import { clamp01, damp } from "@/core/math";
import { scaleToReferenceHeight } from "@/core/referenceScreen";
import { elementAt } from "@/core/typeHelpers";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { SkinTexture } from "@/skin/LegacySkin";
import { opaqueBounds, type PixelRect } from "@/skin/opaqueBounds";
import { AccentCard } from "@/ui/AccentCard";
import { icon } from "@/ui/icons";
import { label } from "@/ui/text";
import { KangaColors, KangaMetrics, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const BUTTON_WIDTH = 220;
const BUTTON_HEIGHT = 64;
/** Unskinned button's gap from the bottom-right corner. */
const FALLBACK_RIGHT_MARGIN = 24;
const FALLBACK_BOTTOM_MARGIN = 130;
/** The unskinned button's chevrons: how many, their size and spacing (px). */
const CHEVRON_COUNT = 3;
const CHEVRON_SIZE = 16;
const CHEVRON_SPACING = 13;
/** The caption starts this far left of the button's centre; the chevrons this far right of it (px). */
const CAPTION_OFFSET = 50;
const CHEVRONS_OFFSET = 22;
/** Caption and chevrons sit this far above the vertical centre (px). */
const CONTENT_LIFT = 2;
/** Half-life of the show / hide fade (ms). */
const FADE_HALF_LIFE = 80;
/** Below this opacity (0–1) the button stops drawing. */
const MIN_VISIBLE_ALPHA = 0.01;
/** Skinned: the additive hover copy's opacity (0–1) while hovered, and its fade half-life (ms). */
const HOVER_GLOW_ALPHA = 0.3;
const HOVER_GLOW_HALF_LIFE = 60;
/** One chevron ripple takes this long (ms); each chevron trails the previous by this fraction of it. */
const RIPPLE_PERIOD = 600;
const RIPPLE_STAGGER = 0.2;
/** Chevron opacity (0–1) at rest while hovered and not, plus the ripple's peak addition. */
const CHEVRON_HOVER_ALPHA = 0.6;
const CHEVRON_IDLE_ALPHA = 0.35;
const CHEVRON_RIPPLE_ALPHA = 0.4;
/** The countdown bar: inset from the left and right edges, height, and its top above the bottom edge (px). */
const BAR_MARGIN = 10;
const BAR_HEIGHT = 3;
const BAR_BOTTOM_OFFSET = 7;
/** The countdown bar's width snaps to this many steps per pixel (redraws only on a visible change). */
const BAR_STEPS_PER_PIXEL = 4;
/** The unskinned button's content scale while hovered. */
const HOVER_SCALE = 1.05;
/** The unskinned button's card fill while hovered: mixed toward the brand like a Button's hover. */
const HOVER_CARD_COLOR = lerpColor(KangaColors.card, KangaColors.strokeMid, KangaMetrics.hoverAccent);

/** A skin's play-skip (play-skip-N frames) and how fast they animate. */
export interface SkinSkip {
    frames: SkinTexture[];
    frameDuration: number;
}

/** A skin's play-skip, its two sprites, and the union of its frames' visible pixels (texture units). */
interface SkinnedSkip {
    skip: SkinSkip;
    sprite: Sprite;
    hover: Sprite;
    bounds: PixelRect;
}

/** The smallest rectangle holding both. */
function unionRect(first: PixelRect, second: PixelRect): PixelRect {
    const x = Math.min(first.x, second.x);
    const y = Math.min(first.y, second.y);
    return {
        x,
        y,
        width: Math.max(first.x + first.width, second.x + second.width) - x,
        height: Math.max(first.y + first.height, second.y + second.height) - y,
    };
}

/**
 * lazer's SkipOverlay button (bottom-right): "Skip" with chevrons on a
 * kosu card with the brand gradient strip, fading in while a long intro is
 * skippable; a thin bar shows how much of the skippable stretch is left.
 * Space or a click triggers it.
 *
 * With a skin's play-skip it is stable's instead: the (animatable) image
 * anchored to the screen's bottom-right corner at stable's size (768-high
 * units), lighting up while hovered. Its bounds (x, y, w, h) are the
 * image's visible pixels, so a full-frame play-skip is only clickable
 * where the button is drawn.
 */
export class SkipButton extends UIComponent {
    private readonly card = new AccentCard("brand", Metrics.cornerRadius);
    private readonly bar = new Graphics();
    private readonly content = new Container();
    private readonly caption: Text;
    private readonly chevrons: Text[] = [];
    private readonly skinned: SkinnedSkip | null = null;
    private shownAlpha = 0;
    private hoverGlow = 0;
    private clock = 0;
    /** Countdown bar size last drawn (NaN: never). */
    private drawnBarW = NaN;
    private drawnBarH = NaN;
    available = false;
    /** 0..1 of the skippable stretch remaining. */
    remaining = 1;

    constructor(skin: SkinSkip | null) {
        super();
        this.caption = label("Skip", { size: 22, weight: "700", color: KangaColors.foreground });
        this.caption.anchor.set(0, ANCHOR_CENTRE);
        if (skin?.frames.length) {
            const first = elementAt(skin.frames, 0);
            const sprite = new Sprite(first.texture);
            const hover = new Sprite(first.texture);
            hover.blendMode = "add";
            hover.alpha = 0;
            const bounds = skin.frames.map((frame) => opaqueBounds(frame.texture)).reduce(unionRect);
            this.skinned = { skip: skin, sprite, hover, bounds };
            this.addChild(sprite, hover);
        } else {
            this.content.addChild(this.caption);
            for (let i = 0; i < CHEVRON_COUNT; i++) {
                const c = icon("chevronRight", CHEVRON_SIZE, KangaColors.foreground);
                this.chevrons.push(c);
                this.content.addChild(c);
            }
            this.addChild(this.card, this.content, this.bar);
        }
        this.makeInteractive({ sounds: "button" });
        this.resize(BUTTON_WIDTH, BUTTON_HEIGHT);
        this.alpha = 0;
        this.visible = false;
    }

    /** Place the button on a w×h screen. */
    layout(screenWidth: number, screenHeight: number): void {
        if (!this.skinned) {
            this.position.set(
                screenWidth - BUTTON_WIDTH - FALLBACK_RIGHT_MARGIN,
                screenHeight - BUTTON_HEIGHT - FALLBACK_BOTTOM_MARGIN
            );
            return;
        }
        // Bottom-right origin at the screen's corner; this component spans the visible part.
        const { skip, sprite, hover, bounds } = this.skinned;
        const firstFrame = elementAt(skip.frames, 0);
        const scale = scaleToReferenceHeight(screenHeight) * firstFrame.scale;
        const left = screenWidth - firstFrame.texture.width * scale;
        const top = screenHeight - firstFrame.texture.height * scale;
        this.position.set(left + bounds.x * scale, top + bounds.y * scale);
        for (const layer of [sprite, hover]) {
            layer.scale.set(scale);
            layer.position.set(-bounds.x * scale, -bounds.y * scale);
        }
        this.resize(bounds.width * scale, bounds.height * scale);
    }

    protected override onResize(w: number, h: number): void {
        if (this.skinned) return;
        this.card.resize(w, h);
        this.caption.position.set(w / 2 - CAPTION_OFFSET, h / 2 - CONTENT_LIFT);
        this.chevrons.forEach((c, i) => {
            c.position.set(w / 2 + CHEVRONS_OFFSET + i * CHEVRON_SPACING, h / 2 - CONTENT_LIFT);
        });
    }

    update(dt: number): void {
        this.clock += dt;
        this.shownAlpha = damp(this.shownAlpha, this.available ? 1 : 0, FADE_HALF_LIFE, dt);
        this.alpha = this.shownAlpha;
        this.visible = this.shownAlpha > MIN_VISIBLE_ALPHA;
        this.eventMode = this.available ? "static" : "none";
        if (this.skinned) {
            const { skip, sprite, hover } = this.skinned;
            const frameIndex = Math.floor(this.clock / skip.frameDuration) % skip.frames.length;
            sprite.texture = hover.texture = elementAt(skip.frames, frameIndex).texture;
            this.hoverGlow = damp(this.hoverGlow, this.hovered ? HOVER_GLOW_ALPHA : 0, HOVER_GLOW_HALF_LIFE, dt);
            hover.alpha = this.hoverGlow;
            return;
        }
        // Chevrons ripple left to right; brighter while hovered.
        this.chevrons.forEach((c, i) => {
            const phase = (this.clock / RIPPLE_PERIOD - i * RIPPLE_STAGGER) % 1;
            c.alpha =
                (this.hovered ? CHEVRON_HOVER_ALPHA : CHEVRON_IDLE_ALPHA) +
                CHEVRON_RIPPLE_ALPHA * Math.max(0, Math.sin(phase * Math.PI));
        });
        if (!this.visible) return;
        const w = this._w,
            h = this._h;
        // Redraw the countdown bar only when its width moves by a visible amount (each rebuild allocates geometry).
        const barW =
            Math.round((w - BAR_MARGIN * 2) * clamp01(this.remaining) * BAR_STEPS_PER_PIXEL) / BAR_STEPS_PER_PIXEL;
        if (barW === this.drawnBarW && h === this.drawnBarH) return;
        this.drawnBarW = barW;
        this.drawnBarH = h;
        this.bar
            .clear()
            .roundRect(BAR_MARGIN, h - BAR_BOTTOM_OFFSET, barW, BAR_HEIGHT, BAR_HEIGHT / 2)
            .fill({ color: KangaColors.foreground, alpha: 0.7 });
    }

    protected override onHoverChange(hovered: boolean): void {
        if (this.skinned) return;
        this.content.scale.set(hovered ? HOVER_SCALE : 1);
        this.card.cardColor = hovered ? HOVER_CARD_COLOR : KangaColors.card;
    }
}
