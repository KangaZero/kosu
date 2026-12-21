import { Container, Graphics, Rectangle, type Text } from "pixi.js";
import type { Bindable } from "@/core/Bindable";
import type { Labelled } from "@/core/labelled";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { Box } from "@/ui/Box";
import { icon } from "@/ui/icons";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { drawSheared, shearedHitArea } from "@/ui/ShearedButton";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { onTap, uiContext, uiSounds } from "@/ui/UIContext";

export interface DropdownOptions {
    /**
     * lazer's ShearedDropdown: lean (horizontal offset per pixel of height,
     * e.g. SHEAR) for a parallelogram header and menu. The menu continues
     * the header's slanted edges, its rows step along the slant and its
     * scrollbar leans with it. 0 (default) is the plain rounded dropdown.
     */
    shear?: number;
}

const ROW_H = 32;
const MENU_PAD = 4;
const MENU_GAP = 4;
/** Dropdown size until its owner resizes it, px. */
const INITIAL_WIDTH = 200;
const INITIAL_HEIGHT = 36;
/** Size of the header's chevron glyph, px. */
const CHEVRON_SIZE = 11;
/** Alpha of the header's black fill at rest and while hovered. */
const HEADER_IDLE_ALPHA = 0.5;
const HEADER_HOVER_ALPHA = 0.7;
/** Header width kept free beside the value text (padding and chevron), px. */
const VALUE_TEXT_RESERVED_WIDTH = 40;
/** Value text's left edge and chevron centre's distance from the right edge, at mid-height, px. */
const VALUE_TEXT_LEFT = 12;
const CHEVRON_RIGHT_INSET = 16;
/** Space the menu keeps from the bottom of the screen, px. */
const MENU_SCREEN_MARGIN = 8;
/** Menu height limits: never taller than the first, never squeezed below the second, px. */
const MENU_MAX_HEIGHT = 300;
const MENU_MIN_HEIGHT = 120;
/** Menu fade-in and fade-out duration, ms. */
const MENU_FADE_DURATION = 150;
/** Menu background alpha (its colour is KangaColors.background). */
const MENU_BACKGROUND_ALPHA = 0.97;
/** Corner radius of the sheared menu, px. */
const SHEARED_MENU_CORNER_RADIUS = 6;
/** Row hover highlight: inset from the row's sides and its corner radius, px. */
const ROW_HIGHLIGHT_INSET = 4;
const ROW_HIGHLIGHT_RADIUS = 4;
/** Space between a row's left edge and its label, also kept free on the right, px. */
const ROW_TEXT_PADDING = 14;

/**
 * osu!lazer's OsuDropdown: a header showing the current value; clicking
 * opens a menu in the popup layer (so scroll masks never clip it).
 */
export class Dropdown<T> extends UIComponent {
    /** Plain look: a rounded box. */
    private readonly header: Box | null = null;
    /** Sheared look: a parallelogram (fill + hover border). */
    private readonly shBg: Graphics | null = null;
    private readonly shBorder: Graphics | null = null;
    private readonly shear: number;
    private readonly valueText: Text;
    private readonly chevron: Text;
    private menu: DropdownMenu<T> | null = null;

    constructor(
        private items: Labelled<T>[],
        private readonly bindable: Bindable<T>,
        private readonly accent: number = KangaColors.strokeFrom,
        opts: DropdownOptions = {}
    ) {
        super();
        this.shear = opts.shear ?? 0;
        this.valueText = label("", { size: 14, weight: "600" });
        this.valueText.anchor.set(0, ANCHOR_CENTRE);
        this.chevron = icon("chevronDown", CHEVRON_SIZE, Colors.white);
        if (this.shear > 0) {
            this.shBg = new Graphics();
            this.shBg.tint = Colors.black;
            this.shBg.alpha = HEADER_IDLE_ALPHA;
            this.shBorder = new Graphics();
            this.shBorder.alpha = 0;
            this.addChild(this.shBg, this.shBorder, this.valueText, this.chevron);
        } else {
            this.header = new Box({ color: Colors.black, alpha: HEADER_IDLE_ALPHA, radius: Metrics.cornerRadius });
            this.addChild(this.header, this.valueText, this.chevron);
        }
        // Opening/closing have their own sounds.
        this.makeInteractive({ selectSample: null });
        this.disposer.add(bindable.bind(() => this.refresh(), true));
        this.resize(INITIAL_WIDTH, INITIAL_HEIGHT);
    }

    setItems(items: Labelled<T>[]): void {
        this.items = items;
        this.refresh();
    }

    private currentLabel(): string {
        return this.items.find((i) => Object.is(i.value, this.bindable.value))?.label ?? String(this.bindable.value);
    }

    private refresh(): void {
        fitText(this.valueText, this._w - VALUE_TEXT_RESERVED_WIDTH - this._h * this.shear, this.currentLabel());
    }

    protected override updateHitArea(): void {
        if (this.shear > 0) this.hitArea = shearedHitArea(this._w, this._h, this._h * this.shear);
        else super.updateHitArea();
    }

    protected override onResize(w: number, h: number): void {
        // Text sits at mid-height, where the slanted edges are half the lean in.
        const lean = h * this.shear;
        if (this.shBg && this.shBorder) {
            drawSheared(this.shBg.clear(), 0, 0, w, h, Metrics.cornerRadius, lean).fill(Colors.white);
            // The border runs 1px inside the fill, so its radius is 1px smaller to stay concentric.
            drawSheared(
                this.shBorder.clear(),
                1,
                1,
                w - 2,
                h - 2,
                Metrics.cornerRadius - 1,
                (h - 2) * this.shear
            ).stroke({
                width: 2,
                color: this.accent,
                alpha: 0.6,
            });
        }
        this.header?.resize(w, h);
        this.valueText.position.set(lean / 2 + VALUE_TEXT_LEFT, h / 2);
        this.chevron.position.set(w - lean / 2 - CHEVRON_RIGHT_INSET, h / 2);
        this.refresh();
    }

    protected override onHoverChange(hovered: boolean): void {
        if (this.shBg && this.shBorder) {
            tween(this.shBg, { alpha: hovered ? HEADER_HOVER_ALPHA : HEADER_IDLE_ALPHA }, { duration: 200 });
            tween(this.shBorder, { alpha: hovered ? 1 : 0 }, { duration: 200 });
            return;
        }
        if (!this.header) return;
        tween(this.header.g, { alpha: hovered ? HEADER_HOVER_ALPHA : HEADER_IDLE_ALPHA }, { duration: 200 });
        this.header.setBorder(hovered ? { width: 2, color: this.accent, alpha: 0.6 } : undefined);
    }

    protected override onClick(): void {
        if (this.menu) {
            this.closeMenu();
            return;
        }
        uiSounds()?.play("UI/dropdown-open");
        const menu = new DropdownMenu(
            this.items,
            this.bindable.value,
            (v) => {
                this.bindable.value = v;
                this.closeMenu();
            },
            this.accent,
            this.shear
        );
        const k = this.shear;
        const layer = uiContext().popupLayer;
        const vp = uiContext().viewport();
        // Work in header-local space, then convert (keeps any UI scale).
        let top = this._h + MENU_GAP;
        const bottomLimit = this.toLocal(layer.toGlobal({ x: 0, y: vp.height - MENU_SCREEN_MARGIN })).y;
        // Short screens: shrink to the space below (the list scrolls)
        // before resorting to overlapping the header.
        const menuH = Math.min(
            MENU_MAX_HEIGHT,
            this.items.length * ROW_H + MENU_PAD * 2,
            Math.max(MENU_MIN_HEIGHT, bottomLimit - top)
        );
        if (top + menuH > bottomLimit) top = Math.max(-menuH - MENU_GAP, bottomLimit - menuH);
        // Sheared: the menu continues the header's slanted edges, so its
        // top-left corner sits on the header's left edge line, x = (h − y)·k,
        // and it is as wide inside as the header.
        const lean = menuH * k;
        const x = (this._h - top) * k - lean;
        menu.resize(this._w - this._h * k + lean, menuH);
        const local = layer.toLocal(this.toGlobal({ x, y: top }));
        menu.position.set(local.x, local.y);
        this.menu = menu;
        uiContext().popups.open(menu, () => this.closeMenu());
        tween(this.chevron, { rotation: Math.PI }, { duration: 200 });
    }

    closeMenu(): void {
        const m = this.menu;
        if (!m) return;
        this.menu = null;
        uiSounds()?.play("UI/dropdown-close");
        tween(this.chevron, { rotation: 0 }, { duration: 200 });
        uiContext().popups.close(m);
        m.fadeOut(MENU_FADE_DURATION).finished.then(() => m.destroy());
    }

    override destroy(options?: Parameters<UIComponent["destroy"]>[0]): void {
        this.closeMenu();
        super.destroy(options);
    }
}

class DropdownMenu<T> extends UIComponent {
    private readonly bg = new Graphics();
    private readonly scroll: ScrollContainer;
    private readonly rows: { item: Labelled<T>; row: Container; hl: Graphics; text: Text }[] = [];

    constructor(
        items: Labelled<T>[],
        selected: T,
        onPick: (v: T) => void,
        accent: number,
        private readonly shear: number
    ) {
        super();
        this.scroll = new ScrollContainer({ shear });
        this.bg.tint = KangaColors.background;
        this.bg.alpha = MENU_BACKGROUND_ALPHA;
        this.addChild(this.bg, this.scroll);
        this.eventMode = "static";
        for (const item of items) {
            const row = new Container();
            row.eventMode = "static";
            row.cursor = "pointer";
            const hl = new Graphics();
            hl.alpha = 0;
            const text = label(item.label, {
                size: 14,
                weight: Object.is(item.value, selected) ? "700" : "500",
                color: Object.is(item.value, selected) ? accent : Colors.white,
            });
            text.anchor.set(0, ANCHOR_CENTRE);
            row.addChild(hl, text);
            row.on("pointerover", () => tween(hl, { alpha: 0.12 }, { duration: 100 }));
            row.on("pointerout", () => tween(hl, { alpha: 0 }, { duration: 300 }));
            onTap(row, () => onPick(item.value));
            this.scroll.content.addChild(row);
            this.rows.push({ item, row, hl, text });
        }
        // Sheared rows step along the slant as they scroll.
        if (shear > 0) this.scroll.scrolled.add(() => this.slantRows());
        this.alpha = 0;
        this.fadeIn(MENU_FADE_DURATION);
    }

    protected override onResize(w: number, h: number): void {
        const k = this.shear;
        // Clicks beside the slanted edges fall through (and close the menu).
        this.hitArea = k > 0 ? shearedHitArea(w, h, h * k) : new Rectangle(0, 0, w, h);
        if (k > 0) drawSheared(this.bg.clear(), 0, 0, w, h, SHEARED_MENU_CORNER_RADIUS, h * k).fill(Colors.white);
        else this.bg.clear().roundRect(0, 0, w, h, Metrics.cornerRadius).fill(Colors.white);
        // The scroll viewport is the same parallelogram, inset vertically:
        // shifting it right by pad·k keeps its slanted edges on the menu's.
        const sh = h - MENU_PAD * 2;
        const sw = w - MENU_PAD * 2 * k;
        this.scroll.position.set(MENU_PAD * k, MENU_PAD);
        this.scroll.resize(sw, sh);
        // Rows are as wide inside as the viewport, plus their own lean.
        const inner = sw - sh * k;
        const rowW = inner + ROW_H * k;
        const rowLean = ROW_H * k;
        let y = 0;
        for (const r of this.rows) {
            r.row.position.set(0, y);
            if (k > 0) {
                r.row.hitArea = shearedHitArea(rowW, ROW_H, rowLean);
                // Highlight inset from both slanted edges.
                drawSheared(
                    r.hl.clear(),
                    ROW_HIGHLIGHT_INSET,
                    1,
                    rowW - ROW_HIGHLIGHT_INSET * 2,
                    ROW_H - 2,
                    ROW_HIGHLIGHT_RADIUS,
                    (ROW_H - 2) * k
                ).fill(Colors.white);
            } else {
                r.row.hitArea = new Rectangle(0, 0, w, ROW_H);
                r.hl
                    .clear()
                    .roundRect(ROW_HIGHLIGHT_INSET, 1, w - ROW_HIGHLIGHT_INSET * 2, ROW_H - 2, ROW_HIGHLIGHT_RADIUS)
                    .fill(Colors.white);
            }
            r.text.position.set(ROW_TEXT_PADDING + rowLean / 2, ROW_H / 2);
            fitText(r.text, inner - ROW_TEXT_PADDING * 2, r.item.label);
            y += ROW_H;
        }
        this.scroll.contentHeight = y;
        this.slantRows();
    }

    /** Put each row's left edge on the viewport's slanted left edge, x = (H − y)·k. */
    private slantRows(): void {
        const k = this.shear;
        if (k <= 0) return;
        const H = this.scroll.h;
        const off = this.scroll.content.y;
        for (const r of this.rows) r.row.x = (H - (r.row.y + off + ROW_H)) * k;
    }
}
