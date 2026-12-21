import { Graphics, type Text } from "pixi.js";
import { lerpColor } from "@/core/color";
import { formatMultiplier } from "@/core/format";
import { type ModSet, scoreMultiplier, sortedMods } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { ModIconRow, modCategoryColor } from "@/overlays/mods/ModIcon";
import { menuSkin } from "@/skin/MenuSkin";
import { AccentCard } from "@/ui/AccentCard";
import { BackButton, type ButtonAccent } from "@/ui/Button";
import { label } from "@/ui/text";
import { Colors, KangaColors, KangaMetrics, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

export const FOOTER_HEIGHT = Metrics.footerHeight;
const BUTTON_WIDTH = 140;
/** Footer width until the screen's first layout gives the real one (px). */
const INITIAL_FOOTER_WIDTH = 800;
/** Space between the footer band's top and bottom edges and its buttons, and between neighbouring buttons (px). */
const BUTTON_VERTICAL_INSET = 6;
const BUTTON_GAP = 8;
/** Height of a footer button: the band less its insets (px). */
const BUTTON_HEIGHT = FOOTER_HEIGHT - BUTTON_VERTICAL_INSET * 2;
/** x of the first footer button, right of the back button (px). */
const FIRST_BUTTON_LEFT = 150;
/** Height of the band's top border line (px). */
const TOP_BORDER_HEIGHT = 1;
/** Mods button: active mod icon height (px). */
const MOD_ICON_HEIGHT = 18;
/** Mods button: gap between the caption and the mod icons, and between the icons and the multiplier (px). */
const CAPTION_ICONS_GAP = 12;
const ICONS_MULTIPLIER_GAP = 10;
/** Mods button: left padding before the caption, and left and right padding around its content together (px). */
const CONTENT_LEFT_PADDING = 16;
const CONTENT_PADDING_TOTAL = 32;
/** Score multipliers past these thresholds get the "increase" or "reduction" colour; between them, none. */
const MULTIPLIER_INCREASE_THRESHOLD = 1.0001;
const MULTIPLIER_REDUCTION_THRESHOLD = 0.9999;

/**
 * lazer's (classic) FooterButton as a kosu card: a caption on a bordered
 * card under an accent strip (the brand gradient for the primary action).
 * Hovering, or its popup being open, mixes the card toward the brand.
 */
export class FooterButton extends UIComponent {
    private readonly card: AccentCard;
    protected readonly text: Text;
    private isSelected = false;

    constructor(caption: string, accent: ButtonAccent) {
        super();
        this.card = new AccentCard(accent, Metrics.cornerRadius);
        this.text = label(caption, { size: 17, weight: "600", color: KangaColors.foreground });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.addChild(this.card, this.text);
        // What they open (mods, options, random) has its own sound.
        this.makeInteractive({ sounds: "button", selectSample: null });
        // A subclass sizes itself at the end of its own constructor, once its fields exist (see ToolbarButton).
        if (new.target === FooterButton) this.sizeToContent();
    }

    /** The plain button size. Each subclass calls it last in its constructor. */
    protected sizeToContent(): void {
        this.resize(BUTTON_WIDTH, BUTTON_HEIGHT);
    }

    set caption(v: string) {
        if (this.text.text === v) return;
        this.text.text = v;
        this.relayout();
    }

    protected override onResize(width: number, height: number): void {
        this.card.resize(width, height);
        this.layoutContent(width, height);
    }

    /** Vertical centre of the card below the accent strip. */
    protected contentCentreY(height: number): number {
        return (height + KangaMetrics.accentEdgeHeight) / 2;
    }

    protected layoutContent(width: number, height: number): void {
        this.text.position.set(width / 2, this.contentCentreY(height));
    }

    protected override onHoverChange(): void {
        this.applyCardColor();
    }

    /** Light the button while its popup is open. */
    set selected(selected: boolean) {
        this.isSelected = selected;
        this.applyCardColor();
    }

    private applyCardColor(): void {
        this.card.cardColor =
            this.hovered || this.isSelected
                ? lerpColor(KangaColors.card, KangaColors.strokeMid, KangaMetrics.hoverAccent)
                : KangaColors.card;
    }
}

/** "mods" plus the active mod icons and the score multiplier. */
export class FooterModsButton extends FooterButton {
    private readonly icons = new ModIconRow(MOD_ICON_HEIGHT, 2, true);
    private readonly multiplier: Text;
    private mods: ModSet | null = null;
    /** Width changes when mods change; the footer re-flows. */
    onWidthChange: (() => void) | null = null;

    constructor() {
        super("mods", "brand");
        // Drawn white and tinted by the multiplier's direction.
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
                  : KangaColors.foreground;
        const content = list.length
            ? this.text.width +
              CAPTION_ICONS_GAP +
              this.icons.rowWidth +
              ICONS_MULTIPLIER_GAP +
              this.multiplier.width +
              CONTENT_PADDING_TOTAL
            : 0;
        const w = Math.max(BUTTON_WIDTH, Math.ceil(content));
        if (w !== this._w) {
            this.resize(w, BUTTON_HEIGHT);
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
        const centreY = this.contentCentreY(h);
        let x = CONTENT_LEFT_PADDING;
        this.text.position.set(x + this.text.width / 2, centreY);
        x += this.text.width + CAPTION_ICONS_GAP;
        this.icons.position.set(x, centreY - MOD_ICON_HEIGHT / 2);
        x += this.icons.rowWidth + ICONS_MULTIPLIER_GAP;
        this.multiplier.position.set(x, centreY);
    }
}

/**
 * Song select's bottom bar: back button, then mods / random / options, on
 * a background band with a border line along its top. The bar itself
 * swallows clicks so nothing behind it reacts.
 */
export class SongSelectFooter extends UIComponent {
    readonly back = new BackButton();
    readonly mods = new FooterModsButton();
    readonly random = new FooterButton("random", KangaColors.border);
    readonly options = new FooterButton("options", KangaColors.border);
    private readonly band = new Graphics();
    private readonly buttons: FooterButton[] = [this.mods, this.random, this.options];

    constructor() {
        super();
        this.mods.onWidthChange = () => this.relayout();
        this.addChild(this.band, ...this.buttons, this.back);
        this.eventMode = "static";
        this.resize(INITIAL_FOOTER_WIDTH, FOOTER_HEIGHT);
    }

    protected override onResize(width: number, height: number): void {
        this.band
            .clear()
            .rect(0, 0, width, height)
            .fill(KangaColors.background)
            .rect(0, 0, width, TOP_BORDER_HEIGHT)
            .fill(KangaColors.border);
        this.back.position.set(0, 0);
        let buttonLeft = FIRST_BUTTON_LEFT;
        for (const button of this.buttons) {
            button.position.set(buttonLeft, BUTTON_VERTICAL_INSET);
            buttonLeft += button.w + BUTTON_GAP;
        }
    }
}
