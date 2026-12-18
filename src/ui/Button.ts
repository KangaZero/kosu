import { Container, Graphics, type Text, type Texture } from "pixi.js";
import type { UISampleName } from "@/audio/UISounds";
import { lerpColor } from "@/core/color";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { Box, drawRoundedRect } from "@/ui/Box";
import { type IconName, Icons, icon } from "@/ui/icons";
import { Triangles } from "@/ui/Triangles";
import { fitText, label } from "@/ui/text";
import { Colors, Metrics, SHEAR } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";

/** Button caption size when `fontSize` isn't given, px. */
const DEFAULT_FONT_SIZE = 15;
/** Button width when `width` isn't given, px. */
const DEFAULT_WIDTH = 140;
/** How far the drifting triangles' light and dark colours mix toward white and black, 0–1. */
const TRIANGLE_SHADE_AMOUNT = 0.12;
/** Gap between a button's icon and its caption, px. */
const ICON_GAP = 8;
/** Width kept free around a button's caption, both sides together, px. */
const CAPTION_HORIZONTAL_PADDING = 16;
/** Alpha of the white overlay on a hovered button or icon button. */
const HOVER_HIGHLIGHT_ALPHA = 0.12;
/** Button hover flash: fade-in and fade-out durations, ms. */
const HOVER_FLASH_IN_DURATION = 200;
const HOVER_FLASH_OUT_DURATION = 500;
/** How far a hovered button's body colour mixes toward white, 0–1. */
const HOVER_LIGHTEN_AMOUNT = 0.1;
/** Duration of the body colour change on hover and unhover, ms. */
const HOVER_TINT_DURATION = 200;
/** Scale of a held button's body. */
const PRESSED_SCALE = 0.95;
/** Alpha of the white flash the moment a button is clicked. */
const CLICK_FLASH_ALPHA = 0.35;
/** Alpha of a disabled button. */
const DISABLED_ALPHA = 0.5;

/** Icon button size when `size` isn't given, px. */
const ICON_BUTTON_DEFAULT_SIZE = 36;
/** Icon button glyph size when `iconSize` isn't given, as a fraction of the button size. */
const ICON_BUTTON_GLYPH_FRACTION = 0.45;
/** Scale of a held icon button's glyph. */
const ICON_BUTTON_PRESSED_SCALE = 0.85;
/** Icon button glyph squash on press and spring back on release, ms. */
const ICON_BUTTON_PRESS_DURATION = 200;
const ICON_BUTTON_RELEASE_DURATION = 500;
/** Alpha of a disabled icon button. */
const ICON_BUTTON_DISABLED_ALPHA = 0.4;

/** Back button: size of the arrow glyph and the "back" caption, px. */
const BACK_TEXT_SIZE = 18;
/** Back button hit area, px. */
const BACK_BUTTON_WIDTH = 140;
const BACK_BUTTON_HEIGHT = 50;
/** Back button: x of the arrow's centre and of the caption's left edge, px. */
const BACK_ARROW_X = 32;
const BACK_CAPTION_X = 52;
/** Back button: width of the pink tab at rest, before the hover extension, px. */
const BACK_TAB_WIDTH = 120;
/** Back button dark edge strip: starts this far inside the tab's right edge and overhangs it by the second value, px. */
const BACK_EDGE_INSET = 8;
const BACK_EDGE_OVERHANG = 4;
/** How far the back button's tab slides out on hover, px. */
const BACK_HOVER_EXTEND = 20;

export interface ButtonOptions {
    color?: number;
    textColor?: number;
    radius?: number;
    fontSize?: number;
    weight?: "400" | "500" | "600" | "700" | "800";
    icon?: IconName | undefined;
    /** Texture for lazer-style drifting triangles (pass skin.tex('triangle')). */
    triangles?: Texture;
    width?: number;
    height?: number;
    /** Sample played when pressed (default: lazer's button-select). */
    selectSample?: UISampleName;
}

/**
 * osu!lazer's rounded (triangle) button: coloured body, white flash on
 * hover, elastic squash on press. Content scales around the centre via
 * an inner container so the button's own position stays put.
 */
export class Button extends UIComponent {
    protected readonly body = new Container();
    protected readonly bg: Box;
    protected readonly flash = new Graphics();
    protected readonly text: Text;
    protected readonly iconText: Text | null = null;
    protected triangles: Triangles | null = null;
    private baseColor: number;
    private fullText: string;

    constructor(
        content: string,
        protected opts: ButtonOptions
    ) {
        super();
        this.fullText = content;
        this.baseColor = opts.color ?? Colors.pink;
        this.bg = new Box({ color: this.baseColor, radius: opts.radius ?? Metrics.cornerRadius });
        this.body.addChild(this.bg);
        if (opts.triangles) {
            this.triangles = new Triangles(opts.triangles, {
                colorLight: lerpColor(this.baseColor, Colors.white, TRIANGLE_SHADE_AMOUNT),
                colorDark: lerpColor(this.baseColor, Colors.black, TRIANGLE_SHADE_AMOUNT),
                maskRadius: opts.radius ?? Metrics.cornerRadius,
                velocity: 0.6,
                density: 0.9,
            });
            this.body.addChild(this.triangles);
        }
        this.flash.alpha = 0;
        this.body.addChild(this.flash);
        this.text = label(content, {
            size: opts.fontSize ?? DEFAULT_FONT_SIZE,
            weight: opts.weight ?? "700",
            color: opts.textColor ?? Colors.white,
        });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.body.addChild(this.text);
        if (opts.icon) {
            this.iconText = icon(opts.icon, (opts.fontSize ?? DEFAULT_FONT_SIZE) + 1, opts.textColor ?? Colors.white);
            this.body.addChild(this.iconText);
        }
        this.addChild(this.body);
        this.makeInteractive({ sounds: "button", selectSample: opts.selectSample });
        this.resize(opts.width ?? DEFAULT_WIDTH, opts.height ?? Metrics.buttonHeight);
    }

    set caption(v: string) {
        this.fullText = v;
        this.relayout();
    }

    get caption(): string {
        return this.fullText;
    }

    set color(c: number) {
        this.baseColor = c;
        this.bg.color = c;
        this.triangles?.setColors(
            lerpColor(c, Colors.white, TRIANGLE_SHADE_AMOUNT),
            lerpColor(c, Colors.black, TRIANGLE_SHADE_AMOUNT)
        );
    }

    get color(): number {
        return this.baseColor;
    }

    protected override onResize(w: number, h: number): void {
        this.body.pivot.set(w / 2, h / 2);
        this.body.position.set(w / 2, h / 2);
        this.bg.resize(w, h);
        this.triangles?.resize(w, h);
        this.flash.clear();
        drawRoundedRect(this.flash, 0, 0, w, h, this.opts.radius ?? Metrics.cornerRadius).fill(Colors.white);
        const iconW = this.iconText ? this.iconText.width + ICON_GAP : 0;
        fitText(this.text, w - CAPTION_HORIZONTAL_PADDING - iconW, this.fullText);
        const total = iconW + this.text.width;
        const startX = (w - total) / 2;
        if (this.iconText) this.iconText.position.set(startX + this.iconText.width / 2, h / 2);
        this.text.position.set(startX + iconW + this.text.width / 2, h / 2);
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(
            this.flash,
            { alpha: hovered ? HOVER_HIGHLIGHT_ALPHA : 0 },
            { duration: hovered ? HOVER_FLASH_IN_DURATION : HOVER_FLASH_OUT_DURATION }
        );
        tweenTint(
            this.bg.g,
            hovered ? lerpColor(this.baseColor, Colors.white, HOVER_LIGHTEN_AMOUNT) : this.baseColor,
            HOVER_TINT_DURATION
        );
    }

    protected override onPressChange(pressed: boolean): void {
        tween(
            this.body,
            { scale: pressed ? PRESSED_SCALE : 1 },
            pressed ? { duration: 1000, ease: "OutQuint" } : { duration: 600, ease: "OutElastic" }
        );
    }

    protected override onClick(): void {
        this.flash.alpha = CLICK_FLASH_ALPHA;
        tween(this.flash, { alpha: this.hovered ? HOVER_HIGHLIGHT_ALPHA : 0 }, { duration: 400 });
    }

    protected override onEnabledChange(enabled: boolean): void {
        tween(this, { alpha: enabled ? 1 : DISABLED_ALPHA }, { duration: 200 });
        this.eventMode = enabled ? "static" : "none";
    }
}

/** Square/circular icon-only button (toolbar, player controls). */
export class IconButton extends UIComponent {
    readonly glyph: Text;
    private readonly hoverBg = new Graphics();
    private _active = false;

    constructor(
        name: IconName,
        private readonly opts: {
            size?: number;
            iconSize?: number;
            color?: number;
            hoverColor?: number;
            circle?: boolean;
            activeColor?: number;
        }
    ) {
        super();
        const size = opts.size ?? ICON_BUTTON_DEFAULT_SIZE;
        this.hoverBg.alpha = 0;
        this.addChild(this.hoverBg);
        this.glyph = icon(
            name,
            opts.iconSize ?? Math.round(size * ICON_BUTTON_GLYPH_FRACTION),
            opts.color ?? Colors.white
        );
        this.addChild(this.glyph);
        this.makeInteractive();
        this.resize(size, size);
    }

    setIcon(name: IconName): void {
        this.glyph.text = Icons[name];
    }

    set active(v: boolean) {
        this._active = v;
        this.glyph.tint = v ? (this.opts.activeColor ?? Colors.pink) : Colors.white;
    }

    get active(): boolean {
        return this._active;
    }

    protected override onResize(w: number, h: number): void {
        this.glyph.position.set(w / 2, h / 2);
        this.hoverBg.clear();
        if (this.opts.circle) this.hoverBg.circle(w / 2, h / 2, Math.min(w, h) / 2);
        else this.hoverBg.rect(0, 0, w, h);
        this.hoverBg.fill(this.opts.hoverColor ?? Colors.white);
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(this.hoverBg, { alpha: hovered ? HOVER_HIGHLIGHT_ALPHA : 0 }, { duration: 200 });
    }

    protected override onPressChange(pressed: boolean): void {
        tween(
            this.glyph,
            { scale: pressed ? ICON_BUTTON_PRESSED_SCALE : 1 },
            {
                duration: pressed ? ICON_BUTTON_PRESS_DURATION : ICON_BUTTON_RELEASE_DURATION,
                ease: pressed ? "OutQuint" : "OutElastic",
            }
        );
    }

    protected override onEnabledChange(enabled: boolean): void {
        this.alpha = enabled ? 1 : ICON_BUTTON_DISABLED_ALPHA;
        this.eventMode = enabled ? "static" : "none";
    }
}

/**
 * lazer's bottom-left back button: a pink sheared tab with an arrow and
 * "back" label that slides out further on hover.
 */
export class BackButton extends UIComponent {
    private readonly shape = new Graphics();
    private readonly arrow: Text;
    private readonly caption: Text;
    private readonly content = new Container();
    extend = 0;

    constructor() {
        super();
        this.addChild(this.shape);
        this.arrow = icon("chevronLeft", BACK_TEXT_SIZE, Colors.white);
        this.caption = label("back", { size: BACK_TEXT_SIZE, weight: "600" });
        this.caption.anchor.set(0, ANCHOR_CENTRE);
        this.content.addChild(this.arrow, this.caption);
        this.addChild(this.content);
        // osu!stable skins have the back button's own sounds.
        this.makeInteractive({ skinSounds: { hover: ["back-button-hover"], select: ["back-button-click"] } });
        this.resize(BACK_BUTTON_WIDTH, BACK_BUTTON_HEIGHT);
    }

    protected override onResize(_w: number, h: number): void {
        this.redraw();
        this.arrow.position.set(BACK_ARROW_X, h / 2);
        this.caption.position.set(BACK_CAPTION_X, h / 2);
    }

    private redraw(): void {
        const h = this._h;
        const w = BACK_TAB_WIDTH + this.extend;
        const shear = h * SHEAR;
        const g = this.shape;
        g.clear();
        g.poly([0, 0, w + shear, 0, w, h, 0, h]).fill(Colors.pink);
        g.poly([
            w - BACK_EDGE_INSET + shear,
            0,
            w + shear + BACK_EDGE_OVERHANG,
            0,
            w + BACK_EDGE_OVERHANG,
            h,
            w - BACK_EDGE_INSET,
            h,
        ]).fill({ color: Colors.pinkDark });
    }

    protected override onHoverChange(hovered: boolean): void {
        // One animated value drives the shape and the label, so they never drift apart.
        tween(
            this,
            { extend: hovered ? BACK_HOVER_EXTEND : 0 },
            {
                duration: 400,
                ease: "OutElastic",
                onUpdate: () => {
                    this.content.x = this.extend / 2;
                    this.redraw();
                },
            }
        );
    }
}
