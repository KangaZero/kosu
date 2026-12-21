import { Container, type FederatedPointerEvent, Graphics, type Text } from "pixi.js";
import { menuButtonSounds, type StableMenuButton } from "@/audio/stableUISounds";
import type { UISampleName } from "@/audio/UISounds";
import { clamp01 } from "@/core/math";
import { type Tween, tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { type IconName, icon } from "@/ui/icons";
import { label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** lazer's ButtonSystem.BUTTON_WIDTH is 140; a little wider so the bar breathes. */
export const MENU_BUTTON_WIDTH = 160;
/** lazer ButtonArea.BUTTON_AREA_HEIGHT. */
export const MENU_BUTTON_HEIGHT = 100;
/** lazer ButtonSystem.WEDGE_WIDTH: horizontal shear offset, and the (negative) flow spacing. */
export const MENU_WEDGE = 20;

const HOVER_SCALE = 1.2;
const BOUNCE_COMPRESSION = 0.9;
/** Icon tilt on each beat bounce, in degrees; π radians is a half turn of 180°. */
const BOUNCE_ROTATION_DEGREES = 8;
const DEGREES_PER_HALF_TURN = 180;
const BOUNCE_ROTATION = (BOUNCE_ROTATION_DEGREES * Math.PI) / DEGREES_PER_HALF_TURN;
/** Icon glyph size (px). */
const ICON_SIZE = 32;
/** Icon centre sits this far (px) above the button's vertical centre. */
const ICON_RAISE = 6;
/** Caption's bottom-centre anchor: x offset from the content centre, and distance above the button's bottom (px). */
const CAPTION_OFFSET_X = -3;
const CAPTION_BOTTOM_PADDING = 7;
/** Below this width scale the button ignores the pointer (it is still growing or shrinking). */
const MIN_CLICKABLE_WIDTH_SCALE = 0.8;
/** The slab is sheared around this fraction of its height (its vertical centre). */
const SHEAR_PIVOT = 0.5;
/** Contracting: alpha fade-out (ms), slower when entering a mode (ContractStyle 1). */
const CONTRACT_FADE_DURATION = 500;
const CONTRACT_SLOW_FADE_DURATION = 800;
/** Expanding: the slot widens over this many ms and fades in over a sixth of it. */
const EXPAND_DURATION = 500;
const EXPAND_FADE_IN_DIVISOR = 6;
/** Exploding (the menu moved past this button's level): alpha fade-out (ms). */
const EXPLODE_FADE_DURATION = 150;
/** Content fades in as the width scale grows from 0.5 over the next 0.3. */
const CONTENT_FADE_START = 0.5;
const CONTENT_FADE_RANGE = 0.3;
/** Width change (px) too small to be worth redrawing the slab for. */
const REDRAW_THRESHOLD = 0.01;
/** Sideways spread (px) of the three stacked shadow layers, outermost first. */
const SHADOW_OUTER_SPREAD = 8;
const SHADOW_MIDDLE_SPREAD = 5;
const SHADOW_INNER_SPREAD = 2;
/** Accent strip along the top edge: its height as a fraction of the button's. */
const ACCENT_EDGE_HEIGHT = 0.05;
/** Shear offset left at the strip's bottom edge, as a fraction of the top edge's (the strip follows the slant). */
const ACCENT_EDGE_SHEAR = 1 - 2 * ACCENT_EDGE_HEIGHT;
/** Hover: how much of the accent is laid over the card (alpha), and the fade (ms). */
const HOVER_ACCENT_ALPHA = 0.3;
const HOVER_ACCENT_DURATION = 200;
/** Icon tilt duration (ms) on hover when there is no beat to time it to. */
const UNTIMED_TILT_DURATION = 300;
/** Flash alpha while pressed, and at the moment of a click. */
const PRESSED_FLASH_ALPHA = 0.1;
const CLICK_FLASH_ALPHA = 0.9;

export type MenuButtonState = "contracted" | "expanded" | "exploded";

/** A button's colours on its dark card: the top-edge strip and hover tint, and the icon. */
export interface MenuButtonColors {
    accent: number;
    icon: number;
}

export interface MenuBeat {
    beatLength: number;
    phase: number;
}

/**
 * lazer's MainMenuButton, in kosu's colours: a sheared dark card with an
 * accent strip along its top edge, an accent-tinted icon over its caption,
 * and the accent laid faintly over the card on hover. The button never positions itself: `widthScale` (animated by
 * state changes and hover) gives its current slot width, and the menu
 * lays every button out from those widths in one pass per frame, so
 * neighbours move with the elastic hover exactly (no gaps, no overlap).
 *
 * The slot spans x ∈ [0, slotWidth]; the slab is sheared around its
 * vertical centre (top edge +WEDGE/2, bottom edge −WEDGE/2), like lazer's
 * `Shear = WEDGE_WIDTH / height` background.
 */
export class MenuButton extends UIComponent {
    private readonly shadow = new Graphics();
    private readonly slab = new Graphics();
    private readonly hoverTint = new Graphics();
    private readonly flash = new Graphics();
    private readonly content = new Container();
    private readonly iconHolder = new Container();
    private readonly glyph: Text;
    private readonly caption: Text;
    /** Width with padding at scale 1 (lazer's initialSize.X). */
    readonly baseWidth: number;
    /** Current slot width = baseWidth × widthScale; animated. */
    widthScale = 0;
    private drawnWidth = -1;
    private _state: MenuButtonState = "contracted";
    private rightward = false;
    private glyphChain: Tween | null = null;
    readonly hotkeys: string[];
    /** Beat timing for the hover icon bounce (time until the next beat). */
    beatSource: (() => MenuBeat) | null = null;

    constructor(
        text: string,
        iconName: IconName,
        private readonly colors: MenuButtonColors,
        hotkeys: string[],
        private readonly pad: { left?: number; right?: number } = {},
        /** lazer's MainMenuButton sampleName (play uses its own). */
        selectSample: UISampleName = "Menu/button-default-select",
        /** osu!stable's button of the same role, for a skin's menu-<name>-hover / -click sounds. */
        stableSounds: StableMenuButton | null = null
    ) {
        super();
        this.hotkeys = hotkeys;
        this.baseWidth = MENU_BUTTON_WIDTH + (pad.left ?? 0) + (pad.right ?? 0);
        this.glyph = icon(iconName, ICON_SIZE, colors.icon);
        this.caption = label(text, { size: 16, weight: "600", color: KangaColors.foreground, shadow: true });
        this.caption.anchor.set(ANCHOR_CENTRE, 1);
        this.hoverTint.alpha = 0;
        this.flash.alpha = 0;
        this.flash.blendMode = "add";
        this.iconHolder.addChild(this.glyph);
        this.content.addChild(this.iconHolder, this.caption);
        this.addChild(this.shadow, this.slab, this.hoverTint, this.flash, this.content);
        const skin = stableSounds ? menuButtonSounds(stableSounds) : null;
        this.makeInteractive({
            sounds: "menu",
            selectSample,
            skinSounds: skin ? { hover: [skin.hover], select: [skin.click] } : undefined,
        });
        this._h = MENU_BUTTON_HEIGHT;
        this.alpha = 0;
        this.visible = false;
        this.hitArea = {
            contains: (x: number, y: number) => {
                if (this._state !== "expanded" || this.widthScale < MIN_CLICKABLE_WIDTH_SCALE) return false;
                const h = MENU_BUTTON_HEIGHT;
                if (y < 0 || y > h) return false;
                const off = MENU_WEDGE * (SHEAR_PIVOT - y / h);
                return x >= off && x <= this.slotWidth + off;
            },
        };
        this.sync();
    }

    get state(): MenuButtonState {
        return this._state;
    }

    get slotWidth(): number {
        return Math.max(0, this.baseWidth * this.widthScale);
    }

    /** Takes part in the flow (lazer's IsPresent). */
    get present(): boolean {
        return this._state === "expanded" || this.alpha > 0;
    }

    /** lazer MainMenuButton.animateState. `contractSlow` = ContractStyle 1 (entering a mode). */
    setState(s: MenuButtonState, opts: { delay?: number; contractSlow?: boolean }): void {
        const delay = opts.delay ?? 0;
        if (s === this._state) return;
        this._state = s;
        this.enabled = s === "expanded";
        switch (s) {
            case "contracted":
                if (opts.contractSlow) tween(this, { widthScale: 0 }, { duration: 400, ease: "InSine", delay });
                else tween(this, { widthScale: 0 }, { duration: 500, ease: "OutExpo", delay });
                this.fadeOutTo(opts.contractSlow ? CONTRACT_SLOW_FADE_DURATION : CONTRACT_FADE_DURATION, delay);
                break;
            case "expanded":
                this.visible = true;
                tween(this, { widthScale: 1 }, { duration: EXPAND_DURATION, ease: "OutExpo", delay });
                tween(this, { alpha: 1 }, { duration: EXPAND_DURATION / EXPAND_FADE_IN_DIVISOR, ease: "None", delay });
                break;
            case "exploded":
                tween(this, { widthScale: 2 }, { duration: 200, ease: "OutExpo", delay });
                this.fadeOutTo(EXPLODE_FADE_DURATION, delay);
                break;
        }
    }

    /** Jump all state animations to their end (used for instant layout). */
    finishState(): void {
        this.widthScale = this._state === "expanded" ? 1 : this._state === "exploded" ? 2 : 0;
        this.alpha = this._state === "expanded" ? 1 : 0;
        tween(this, { widthScale: this.widthScale, alpha: this.alpha }, { duration: 0 });
        this.visible = this._state === "expanded";
        this.sync();
    }

    private fadeOutTo(duration: number, delay: number): void {
        const t = tween(this, { alpha: 0 }, { duration, ease: "None", delay });
        t.finished.then(() => {
            if (!t.cancelled && !this.destroyed && this._state !== "expanded") this.visible = false;
        });
    }

    /** Redraw for the current animated width. Called by the menu's layout pass. */
    sync(): void {
        const w = this.slotWidth;
        this.content.alpha = clamp01((this.widthScale - CONTENT_FADE_START) / CONTENT_FADE_RANGE);
        if (Math.abs(w - this.drawnWidth) < REDRAW_THRESHOLD) return;
        this.drawnWidth = w;
        this.draw(w);
    }

    private draw(w: number): void {
        const h = MENU_BUTTON_HEIGHT;
        const half = MENU_WEDGE / 2;
        const pts = [half, 0, w + half, 0, w - half, h, -half, h];
        this.shadow.clear();
        this.slab.clear();
        this.hoverTint.clear();
        this.flash.clear();
        if (w <= 0) return;
        // lazer's EdgeEffect shadow (black 0.2, radius 8), as stacked soft layers.
        // Spread sideways only: the band is exactly button height, so a shadow
        // above or below it would show as dark tabs over the background.
        for (const spread of [SHADOW_OUTER_SPREAD, SHADOW_MIDDLE_SPREAD, SHADOW_INNER_SPREAD]) {
            this.shadow
                .poly([half - spread, 0, w + half + spread, 0, w - half + spread, h, -half - spread, h])
                .fill({ color: Colors.black, alpha: 0.07 });
        }
        this.slab.poly(pts).fill(KangaColors.card);
        this.slab
            .poly([
                half,
                0,
                w + half,
                0,
                w + half * ACCENT_EDGE_SHEAR,
                h * ACCENT_EDGE_HEIGHT,
                half * ACCENT_EDGE_SHEAR,
                h * ACCENT_EDGE_HEIGHT,
            ])
            .fill(this.colors.accent);
        this.hoverTint.poly(pts).fill(this.colors.accent);
        this.flash.poly(pts).fill(Colors.white);
        const padL = this.pad.left ?? 0,
            padR = this.pad.right ?? 0;
        this.content.position.set(padL + (w - padL - padR) / 2, 0);
        this.iconHolder.position.set(0, h / 2 - ICON_RAISE);
        this.caption.position.set(CAPTION_OFFSET_X, h - CAPTION_BOTTOM_PADDING);
    }

    // ------------------------------------------------------------------

    protected override onHoverChange(hovered: boolean): void {
        const tinted = hovered && this._state === "expanded";
        tween(
            this.hoverTint,
            { alpha: tinted ? HOVER_ACCENT_ALPHA : 0 },
            { duration: HOVER_ACCENT_DURATION, ease: "Out" }
        );
        if (hovered) {
            if (this._state !== "expanded") return;
            const b = this.beatSource?.();
            const untilBeat = b && b.beatLength > 0 ? (1 - b.phase) * b.beatLength : UNTIMED_TILT_DURATION;
            this.stopGlyph();
            tween(
                this.glyph,
                { rotation: this.rightward ? -BOUNCE_ROTATION : BOUNCE_ROTATION },
                { duration: untilBeat, ease: "InOutSine" }
            );
            tween(
                this.glyph,
                { scaleX: HOVER_SCALE, scaleY: HOVER_SCALE * BOUNCE_COMPRESSION },
                { duration: untilBeat, ease: "Out" }
            );
            tween(this, { widthScale: 1.5 }, { duration: 500, ease: "OutElastic" });
        } else {
            this.stopGlyph();
            tween(this.glyph, { rotation: 0, y: 0 }, { duration: 500, ease: "Out" });
            tween(this.glyph, { scaleX: 1, scaleY: 1 }, { duration: 200, ease: "Out" });
            if (this._state === "expanded") tween(this, { widthScale: 1 }, { duration: 500, ease: "OutElastic" });
        }
    }

    protected override onPressChange(pressed: boolean, _e?: FederatedPointerEvent): void {
        tween(this.flash, { alpha: pressed ? PRESSED_FLASH_ALPHA : 0 }, { duration: 1000, ease: "OutQuint" });
    }

    protected override onClick(): void {
        this.flash.alpha = CLICK_FLASH_ALPHA;
        tween(this.flash, { alpha: 0 }, { duration: 800, ease: "OutExpo" });
    }

    private stopGlyph(): void {
        this.glyphChain?.cancel();
        this.glyphChain = null;
    }

    /** lazer OnNewBeat: only the hovered button's icon bounces. */
    onBeat(beatLength: number): void {
        if (!this.hovered || this._state !== "expanded" || beatLength <= 0) return;
        const duration = beatLength / 2;
        tween(
            this.glyph,
            { rotation: this.rightward ? BOUNCE_ROTATION : -BOUNCE_ROTATION },
            { duration: duration * 2, ease: "InOutSine" }
        );
        this.stopGlyph();
        const up = tween(this.glyph, { y: -10, scaleX: HOVER_SCALE, scaleY: HOVER_SCALE }, { duration, ease: "Out" });
        this.glyphChain = up;
        up.finished.then(() => {
            if (up.cancelled || this.destroyed || this.glyphChain !== up) return;
            this.glyphChain = tween(
                this.glyph,
                { y: 0, scaleX: HOVER_SCALE, scaleY: HOVER_SCALE * BOUNCE_COMPRESSION },
                { duration, ease: "In" }
            );
        });
        this.rightward = !this.rightward;
    }
}
