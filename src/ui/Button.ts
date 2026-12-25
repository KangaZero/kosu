import { Container, Graphics, type Text, type Texture } from "pixi.js";
import type { UISampleName } from "@/audio/UISounds";
import { lerpColor } from "@/core/color";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { Box, drawRoundedRect } from "@/ui/Box";
import { brandGradient } from "@/ui/brandGradient";
import { type IconName, Icons, icon } from "@/ui/icons";
import { Triangles } from "@/ui/Triangles";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, KangaMetrics, Metrics } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";

/** Button caption size when `fontSize` isn't given, px. */
const DEFAULT_FONT_SIZE = 15;
/** Button width when `width` isn't given, px. */
const DEFAULT_WIDTH = 140;
/** How far the drifting shapes' light and dark colours mix toward white and black, 0–1. */
const DRIFT_SHADE_AMOUNT = 0.12;
/** The card's outline: its width (px) and colour, so a button stands out on a card-coloured panel. */
const CARD_BORDER_WIDTH = 1;
/** Gap between a button's icon and its caption, px. */
const ICON_GAP = 8;
/** Width kept free around a button's caption, both sides together, px. */
const CAPTION_HORIZONTAL_PADDING = 16;
/** Alpha of the white overlay on a hovered icon button. */
const HOVER_HIGHLIGHT_ALPHA = 0.12;
/** Button hover accent: fade-in and fade-out durations, ms. */
const HOVER_FADE_IN_DURATION = 200;
const HOVER_FADE_OUT_DURATION = 500;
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
/** Back button: width of the card tab at rest, before the hover extension, px. */
const BACK_TAB_WIDTH = 120;
/** How far the back button's tab slides out on hover, px. */
const BACK_HOVER_EXTEND = 20;
/** Back button arrow colour change on hover, ms. */
const BACK_ARROW_TINT_DURATION = 200;

/** A button's accent: a colour, or "brand" for the cyan → pink gradient strip (a screen's primary action). */
export type ButtonAccent = number | "brand";

/** The single colour standing in for an accent where a gradient can't go (icon, hover tint, drifting shapes). */
function accentTint(accent: ButtonAccent): number {
    return accent === "brand" ? KangaColors.strokeMid : accent;
}

export interface ButtonOptions {
    /** Accent: the top edge strip, the icon, the hover tint and the drifting shapes. */
    color?: ButtonAccent;
    textColor?: number;
    radius?: number;
    fontSize?: number;
    weight?: "400" | "500" | "600" | "700" | "800";
    icon?: IconName | undefined;
    /** Texture of the drifting outline shapes over the card (pass skin.tex("hexagonOutline")). */
    driftTexture?: Texture;
    width?: number;
    height?: number;
    /** Sample played when pressed (default: lazer's button-select). */
    selectSample?: UISampleName;
}

/**
 * kosu's rounded button (after osu!lazer's): a dark card with an accent
 * strip along its top edge, the accent faded over the card on hover, a
 * white flash on click and an elastic squash on press. Content scales
 * around the centre via an inner container so the button's own position
 * stays put.
 *
 * The strip needs no mask: an accent box sits under the card, and the card
 * (with the hover tint and the drifting shapes) starts accentEdgeHeight lower
 * with the same rounding, so the accent shows along the top, tapers around
 * the corners and is never covered.
 */
export class Button extends UIComponent {
    protected readonly body = new Container();
    private readonly edge = new Graphics();
    protected readonly bg: Box;
    private readonly hoverTint: Box;
    protected readonly flash = new Graphics();
    protected readonly text: Text;
    protected readonly iconText: Text | null = null;
    protected drift: Triangles | null = null;
    private accent: ButtonAccent;
    private fullText: string;

    constructor(
        content: string,
        protected opts: ButtonOptions
    ) {
        super();
        this.fullText = content;
        this.accent = opts.color ?? KangaColors.strokeFrom;
        const tint = accentTint(this.accent);
        const radius = opts.radius ?? Metrics.cornerRadius;
        this.bg = new Box({
            color: KangaColors.card,
            radius,
            border: { width: CARD_BORDER_WIDTH, color: KangaColors.border },
        });
        this.hoverTint = new Box({ color: tint, radius, alpha: 0 });
        this.bg.y = this.hoverTint.y = KangaMetrics.accentEdgeHeight;
        this.body.addChild(this.edge, this.bg, this.hoverTint);
        if (opts.driftTexture) {
            this.drift = new Triangles(opts.driftTexture, {
                colorLight: lerpColor(tint, Colors.white, DRIFT_SHADE_AMOUNT),
                colorDark: lerpColor(tint, Colors.black, DRIFT_SHADE_AMOUNT),
                maskRadius: radius,
                velocity: 0.6,
                density: 0.9,
                alpha: KangaMetrics.driftAlpha,
            });
            this.drift.y = KangaMetrics.accentEdgeHeight;
            this.body.addChild(this.drift);
        }
        this.flash.alpha = 0;
        this.body.addChild(this.flash);
        this.text = label(content, {
            size: opts.fontSize ?? DEFAULT_FONT_SIZE,
            weight: opts.weight ?? "700",
            color: opts.textColor ?? KangaColors.foreground,
        });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.body.addChild(this.text);
        if (opts.icon) {
            // Drawn white and tinted, so the color setter can swap the tint without multiplying two colours.
            this.iconText = icon(opts.icon, (opts.fontSize ?? DEFAULT_FONT_SIZE) + 1, Colors.white);
            this.iconText.tint = opts.textColor ?? tint;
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

    set color(accent: ButtonAccent) {
        this.accent = accent;
        const tint = accentTint(accent);
        this.hoverTint.color = tint;
        if (this.iconText && this.opts.textColor === undefined) this.iconText.tint = tint;
        this.drift?.setColors(
            lerpColor(tint, Colors.white, DRIFT_SHADE_AMOUNT),
            lerpColor(tint, Colors.black, DRIFT_SHADE_AMOUNT)
        );
        this.drawEdge(this._w, this._h);
    }

    get color(): ButtonAccent {
        return this.accent;
    }

    /** The accent strip, as a full-size rounded shape under the card (which covers all but its top). */
    private drawEdge(width: number, height: number): void {
        const edge = this.edge.clear();
        if (width <= 0 || height <= 0) return;
        drawRoundedRect(edge, 0, 0, width, height, this.opts.radius ?? Metrics.cornerRadius).fill(
            this.accent === "brand" ? brandGradient("horizontal") : this.accent
        );
    }

    protected override onResize(w: number, h: number): void {
        this.body.pivot.set(w / 2, h / 2);
        this.body.position.set(w / 2, h / 2);
        this.drawEdge(w, h);
        const cardHeight = h - KangaMetrics.accentEdgeHeight;
        this.bg.resize(w, cardHeight);
        this.hoverTint.resize(w, cardHeight);
        this.drift?.resize(w, cardHeight);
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
            this.hoverTint,
            { fillAlpha: hovered ? KangaMetrics.hoverAccent : 0 },
            { duration: hovered ? HOVER_FADE_IN_DURATION : HOVER_FADE_OUT_DURATION }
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
        tween(this.flash, { alpha: 0 }, { duration: 400 });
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

    set active(isActive: boolean) {
        this._active = isActive;
        this.glyph.tint = isActive ? KangaColors.strokeFrom : Colors.white;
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
 * lazer's bottom-left back button as a kosu card: a bordered tab, flush
 * with the screen's left edge, with an arrow and "back" label. On hover the
 * tab slides out further and the muted arrow lights up.
 */
export class BackButton extends UIComponent {
    private readonly tab = new Box({
        color: KangaColors.card,
        radius: Metrics.cornerRadius,
        border: { width: CARD_BORDER_WIDTH, color: KangaColors.border },
        corners: "right",
    });
    private readonly arrow: Text;
    private readonly caption: Text;
    private readonly content = new Container();
    extend = 0;

    constructor() {
        super();
        this.addChild(this.tab);
        // Drawn white and tinted, so hover can tween the tint.
        this.arrow = icon("chevronLeft", BACK_TEXT_SIZE, Colors.white);
        this.arrow.tint = KangaColors.muted;
        this.caption = label(strings().app.back, {
            size: BACK_TEXT_SIZE,
            weight: "600",
            color: KangaColors.foreground,
        });
        this.caption.anchor.set(0, ANCHOR_CENTRE);
        this.content.addChild(this.arrow, this.caption);
        this.addChild(this.content);
        // osu!stable skins have the back button's own sounds.
        this.makeInteractive({ skinSounds: { hover: ["back-button-hover"], select: ["back-button-click"] } });
        this.resize(BACK_BUTTON_WIDTH, BACK_BUTTON_HEIGHT);
    }

    protected override onResize(_width: number, height: number): void {
        this.resizeTab();
        this.arrow.position.set(BACK_ARROW_X, height / 2);
        this.caption.position.set(BACK_CAPTION_X, height / 2);
    }

    private resizeTab(): void {
        this.tab.resize(BACK_TAB_WIDTH + this.extend, this._h);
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
                    this.resizeTab();
                },
            }
        );
        tweenTint(this.arrow, hovered ? KangaColors.foreground : KangaColors.muted, BACK_ARROW_TINT_DURATION);
    }
}
