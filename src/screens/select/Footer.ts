import { Graphics, Sprite, type Text, type Texture } from "pixi.js";
import { formatMultiplier } from "@/core/format";
import { tween } from "@/core/Tweener";
import { type ModSet, scoreMultiplier, sortedMods } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { ModIconRow, modCategoryColor } from "@/overlays/mods/ModIcon";
import { menuSkin } from "@/skin/MenuSkin";
import { BackButton } from "@/ui/Button";
import { label } from "@/ui/text";
import { Colors, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

export const FOOTER_HEIGHT = Metrics.footerHeight;
const BUTTON_WIDTH = 140;
/** Footer width until the screen's first layout gives the real one (px). */
const INITIAL_FOOTER_WIDTH = 800;
/** Height of a button's top light strip; its glow starts just below it (px). */
const LIGHT_HEIGHT = 3;
/** Light strip opacity (0–1) while the button is neither hovered nor selected. */
const LIGHT_IDLE_ALPHA = 0.6;
/** Height of the glow under the light strip, as a fraction of the button's height. */
const GLOW_HEIGHT_FRACTION = 0.6;
/** Glow opacity (0–1) while hovered, and while selected but not hovered. */
const GLOW_HOVER_ALPHA = 0.35;
const GLOW_SELECTED_ALPHA = 0.25;
/** Colour wash opacity (0–1) while hovered, and the flash a click starts from. */
const WASH_HOVER_ALPHA = 0.1;
const WASH_CLICK_ALPHA = 0.3;
/** How long the wash and glow take to fade in on hover, and out after it (ms). */
const HOVER_IN_DURATION = 200;
const HOVER_OUT_DURATION = 400;
/** Mods button: active mod icon height (px). */
const MOD_ICON_HEIGHT = 18;
/** Mods button: gap between the caption and the mod icons (px). */
const CAPTION_ICONS_GAP = 12;
/** Mods button: left and right padding around its content, together (px). */
const CONTENT_PADDING_TOTAL = 32;
/** Score multipliers past these thresholds get the "increase" or "reduction" colour; between them, none. */
const MULTIPLIER_INCREASE_THRESHOLD = 1.0001;
const MULTIPLIER_REDUCTION_THRESHOLD = 0.9999;

/**
 * lazer's (classic) FooterButton: a caption under a thin light strip in
 * the button's colour; hovering lights the strip up and washes the
 * button in its colour.
 */
export class FooterButton extends UIComponent {
    protected readonly wash = new Graphics();
    protected readonly light = new Graphics();
    protected readonly glow: Sprite;
    protected readonly text: Text;

    constructor(
        caption: string,
        protected readonly color: number,
        glowTexture: Texture
    ) {
        super();
        this.wash.alpha = 0;
        this.glow = new Sprite(glowTexture);
        this.glow.tint = color;
        this.glow.alpha = 0;
        this.text = label(caption, { size: 17, weight: "600" });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.light.alpha = LIGHT_IDLE_ALPHA;
        this.addChild(this.wash, this.glow, this.light, this.text);
        // What they open (mods, options, random) has its own sound.
        this.makeInteractive({ sounds: "button", selectSample: null });
        // A subclass sizes itself at the end of its own constructor, once its fields exist (see ToolbarButton).
        if (new.target === FooterButton) this.sizeToContent();
    }

    /** The plain button size. Each subclass calls it last in its constructor. */
    protected sizeToContent(): void {
        this.resize(BUTTON_WIDTH, FOOTER_HEIGHT);
    }

    set caption(v: string) {
        if (this.text.text === v) return;
        this.text.text = v;
        this.relayout();
    }

    protected override onResize(w: number, h: number): void {
        this.wash.clear().rect(0, 0, w, h).fill(this.color);
        this.light.clear().rect(0, 0, w, LIGHT_HEIGHT).fill(this.color);
        this.glow.position.set(0, LIGHT_HEIGHT);
        this.glow.width = w;
        this.glow.height = h * GLOW_HEIGHT_FRACTION;
        this.layoutContent(w, h);
    }

    protected layoutContent(w: number, h: number): void {
        this.text.position.set(w / 2, h / 2 + 1);
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(
            this.wash,
            { alpha: hovered ? WASH_HOVER_ALPHA : 0 },
            { duration: hovered ? HOVER_IN_DURATION : HOVER_OUT_DURATION }
        );
        tween(this.light, { alpha: hovered ? 1 : LIGHT_IDLE_ALPHA }, { duration: 200 });
        tween(
            this.glow,
            { alpha: hovered ? GLOW_HOVER_ALPHA : 0 },
            { duration: hovered ? HOVER_IN_DURATION : HOVER_OUT_DURATION }
        );
    }

    protected override onClick(): void {
        this.wash.alpha = WASH_CLICK_ALPHA;
        tween(this.wash, { alpha: this.hovered ? WASH_HOVER_ALPHA : 0 }, { duration: 500, ease: "OutQuint" });
    }

    /** Light the button while its popup is open. */
    set selected(v: boolean) {
        tween(this.light, { alpha: v || this.hovered ? 1 : LIGHT_IDLE_ALPHA }, { duration: 200 });
        tween(this.glow, { alpha: v ? GLOW_SELECTED_ALPHA : this.hovered ? GLOW_HOVER_ALPHA : 0 }, { duration: 200 });
    }
}

/** "mods" plus the active mod icons and the score multiplier. */
export class FooterModsButton extends FooterButton {
    private readonly icons = new ModIconRow(MOD_ICON_HEIGHT, 2, true);
    private readonly multiplier: Text;
    private mods: ModSet | null = null;
    /** Width changes when mods change; the footer re-flows. */
    onWidthChange: (() => void) | null = null;

    constructor(glowTexture: Texture) {
        super("mods", Colors.yellow, glowTexture);
        this.multiplier = label("", { size: 14, weight: "700", color: Colors.white });
        this.multiplier.anchor.set(0, ANCHOR_CENTRE);
        // No mods until setMods: the plain caption layout.
        this.icons.visible = false;
        this.multiplier.visible = false;
        this.addChild(this.icons, this.multiplier);
        // The menu skin's mod icons (selection-mod-*) follow skin changes.
        this.disposer.add(
            menuSkin.bind(() => {
                if (this.mods) this.setMods(this.mods);
            })
        );
        this.sizeToContent();
    }

    setMods(mods: ModSet): void {
        this.mods = mods;
        const list = sortedMods(mods);
        this.icons.setMods(list, mods.settings);
        const m = scoreMultiplier(mods);
        this.multiplier.visible = list.length > 0;
        this.icons.visible = list.length > 0;
        this.multiplier.text = formatMultiplier(m);
        this.multiplier.tint =
            m > MULTIPLIER_INCREASE_THRESHOLD
                ? modCategoryColor("increase")
                : m < MULTIPLIER_REDUCTION_THRESHOLD
                  ? modCategoryColor("reduction")
                  : Colors.white;
        const content = list.length
            ? this.text.width +
              CAPTION_ICONS_GAP +
              this.icons.rowWidth +
              10 +
              this.multiplier.width +
              CONTENT_PADDING_TOTAL
            : 0;
        const w = Math.max(BUTTON_WIDTH, Math.ceil(content));
        if (w !== this._w) {
            this.resize(w, FOOTER_HEIGHT);
            this.onWidthChange?.();
        } else {
            this.relayout();
        }
    }

    protected override layoutContent(w: number, h: number): void {
        if (!this.icons.visible) {
            super.layoutContent(w, h);
            return;
        }
        let x = 16;
        this.text.position.set(x + this.text.width / 2, h / 2 + 1);
        x += this.text.width + CAPTION_ICONS_GAP;
        this.icons.position.set(x, h / 2 - MOD_ICON_HEIGHT / 2);
        x += this.icons.rowWidth + 10;
        this.multiplier.position.set(x, h / 2 + 1);
    }
}

/**
 * Song select's bottom bar: back button, then mods / random / options.
 * The bar itself swallows clicks so nothing behind it reacts.
 */
export class SongSelectFooter extends UIComponent {
    readonly back = new BackButton();
    readonly mods: FooterModsButton;
    readonly random: FooterButton;
    readonly options: FooterButton;
    private readonly bg = new Graphics();
    private readonly buttons: FooterButton[];

    constructor(glowTexture: Texture) {
        super();
        this.mods = new FooterModsButton(glowTexture);
        this.random = new FooterButton("random", Colors.green, glowTexture);
        this.options = new FooterButton("options", Colors.blue, glowTexture);
        this.buttons = [this.mods, this.random, this.options];
        this.mods.onWidthChange = () => this.relayout();
        this.addChild(this.bg, ...this.buttons, this.back);
        this.eventMode = "static";
        this.resize(INITIAL_FOOTER_WIDTH, FOOTER_HEIGHT);
    }

    protected override onResize(w: number, h: number): void {
        this.bg
            .clear()
            .rect(0, 0, w, h)
            .fill({ color: Colors.black, alpha: 0.6 })
            .rect(0, 0, w, 1)
            .fill({ color: Colors.white, alpha: 0.08 });
        this.back.position.set(0, 0);
        let x = 150;
        for (const b of this.buttons) {
            b.position.set(x, 0);
            x += b.w;
        }
    }
}
