import { Container, Graphics, Sprite, type Text } from "pixi.js";
import { clamp01, damp } from "@/core/math";
import { scaleToReferenceHeight } from "@/core/referenceScreen";
import { elementAt } from "@/core/typeHelpers";
import type { SkinTexture } from "@/skin/LegacySkin";
import { opaqueBounds, type PixelRect } from "@/skin/opaqueBounds";
import { icon } from "@/ui/icons";
import { label } from "@/ui/text";
import { UIComponent } from "@/ui/UIComponent";

const BUTTON_WIDTH = 220;
const BUTTON_HEIGHT = 64;
/** Unskinned button's gap from the bottom-right corner. */
const FALLBACK_RIGHT_MARGIN = 24;
const FALLBACK_BOTTOM_MARGIN = 130;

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
 * lazer's SkipOverlay button (bottom-right): "Skip" with chevrons that
 * fades in while a long intro is skippable; a thin bar shows how much
 * of the skippable stretch is left. Space or a click triggers it.
 *
 * With a skin's play-skip it is stable's instead: the (animatable) image
 * anchored to the screen's bottom-right corner at stable's size (768-high
 * units), lighting up while hovered. Its bounds (x, y, w, h) are the
 * image's visible pixels, so a full-frame play-skip is only clickable
 * where the button is drawn.
 */
export class SkipButton extends UIComponent {
    private readonly bg = new Graphics();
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
        this.caption = label("Skip", { size: 22, weight: "700" });
        this.caption.anchor.set(0, 0.5);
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
            for (let i = 0; i < 3; i++) {
                const c = icon("chevronRight", 16, 0xffffff);
                this.chevrons.push(c);
                this.content.addChild(c);
            }
            this.addChild(this.bg, this.content, this.bar);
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
        this.bg
            .clear()
            .roundRect(0, 0, w, h, 10)
            .fill({ color: 0x000000, alpha: 0.5 })
            .roundRect(0, 0, w, h, 10)
            .stroke({ width: 2, color: 0xffffff, alpha: 0.25 });
        this.caption.position.set(w / 2 - 50, h / 2 - 2);
        this.chevrons.forEach((c, i) => {
            c.position.set(w / 2 + 22 + i * 13, h / 2 - 2);
        });
    }

    update(dt: number): void {
        this.clock += dt;
        this.shownAlpha = damp(this.shownAlpha, this.available ? 1 : 0, 80, dt);
        this.alpha = this.shownAlpha;
        this.visible = this.shownAlpha > 0.01;
        this.eventMode = this.available ? "static" : "none";
        if (this.skinned) {
            const { skip, sprite, hover } = this.skinned;
            const frameIndex = Math.floor(this.clock / skip.frameDuration) % skip.frames.length;
            sprite.texture = hover.texture = elementAt(skip.frames, frameIndex).texture;
            this.hoverGlow = damp(this.hoverGlow, this.hovered ? 0.3 : 0, 60, dt);
            hover.alpha = this.hoverGlow;
            return;
        }
        // Chevrons ripple left to right; brighter while hovered.
        this.chevrons.forEach((c, i) => {
            const phase = (this.clock / 600 - i * 0.2) % 1;
            c.alpha = (this.hovered ? 0.6 : 0.35) + 0.4 * Math.max(0, Math.sin(phase * Math.PI));
        });
        if (!this.visible) return;
        const w = this._w,
            h = this._h;
        // Redraw the countdown bar only when its width moves by a visible amount (each rebuild allocates geometry).
        const barW = Math.round((w - 20) * clamp01(this.remaining) * 4) / 4;
        if (barW === this.drawnBarW && h === this.drawnBarH) return;
        this.drawnBarW = barW;
        this.drawnBarH = h;
        this.bar
            .clear()
            .roundRect(10, h - 7, barW, 3, 1.5)
            .fill({ color: 0xffffff, alpha: 0.7 });
    }

    protected override onHoverChange(hovered: boolean): void {
        if (!this.skinned) this.content.scale.set(hovered ? 1.05 : 1);
    }
}
