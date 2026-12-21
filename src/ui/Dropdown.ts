import { Container, Graphics, Rectangle, type Text } from "pixi.js";
import type { Bindable } from "@/core/Bindable";
import type { Labelled } from "@/core/labelled";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { Box } from "@/ui/Box";
import { icon } from "@/ui/icons";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { onTap, uiContext, uiSounds } from "@/ui/UIContext";

/** Hover outline and selected row colour. */
const ACCENT = KangaColors.strokeFrom;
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
    private readonly header = new Box({ color: Colors.black, alpha: HEADER_IDLE_ALPHA, radius: Metrics.cornerRadius });
    private readonly valueText: Text;
    private readonly chevron: Text;
    private menu: DropdownMenu<T> | null = null;

    constructor(
        private items: Labelled<T>[],
        private readonly bindable: Bindable<T>
    ) {
        super();
        this.valueText = label("", { size: 14, weight: "600" });
        this.valueText.anchor.set(0, ANCHOR_CENTRE);
        this.chevron = icon("chevronDown", CHEVRON_SIZE, Colors.white);
        this.addChild(this.header, this.valueText, this.chevron);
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
        fitText(this.valueText, this._w - VALUE_TEXT_RESERVED_WIDTH, this.currentLabel());
    }

    protected override onResize(width: number, height: number): void {
        this.header.resize(width, height);
        this.valueText.position.set(VALUE_TEXT_LEFT, height / 2);
        this.chevron.position.set(width - CHEVRON_RIGHT_INSET, height / 2);
        this.refresh();
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(this.header.g, { alpha: hovered ? HEADER_HOVER_ALPHA : HEADER_IDLE_ALPHA }, { duration: 200 });
        this.header.setBorder(hovered ? { width: 2, color: ACCENT, alpha: 0.6 } : undefined);
    }

    protected override onClick(): void {
        if (this.menu) {
            this.closeMenu();
            return;
        }
        uiSounds()?.play("UI/dropdown-open");
        const menu = new DropdownMenu(this.items, this.bindable.value, (value) => {
            this.bindable.value = value;
            this.closeMenu();
        });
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
        menu.resize(this._w, menuH);
        const local = layer.toLocal(this.toGlobal({ x: 0, y: top }));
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
    private readonly scroll = new ScrollContainer();
    private readonly rows: { item: Labelled<T>; row: Container; hl: Graphics; text: Text }[] = [];

    constructor(items: Labelled<T>[], selected: T, onPick: (value: T) => void) {
        super();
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
                color: Object.is(item.value, selected) ? ACCENT : Colors.white,
            });
            text.anchor.set(0, ANCHOR_CENTRE);
            row.addChild(hl, text);
            row.on("pointerover", () => tween(hl, { alpha: 0.12 }, { duration: 100 }));
            row.on("pointerout", () => tween(hl, { alpha: 0 }, { duration: 300 }));
            onTap(row, () => onPick(item.value));
            this.scroll.content.addChild(row);
            this.rows.push({ item, row, hl, text });
        }
        this.alpha = 0;
        this.fadeIn(MENU_FADE_DURATION);
    }

    protected override onResize(width: number, height: number): void {
        this.hitArea = new Rectangle(0, 0, width, height);
        this.bg.clear().roundRect(0, 0, width, height, Metrics.cornerRadius).fill(Colors.white);
        // Rows span the full width (their highlight is inset); the list is inset vertically.
        this.scroll.position.set(0, MENU_PAD);
        this.scroll.resize(width, height - MENU_PAD * 2);
        let rowTop = 0;
        for (const entry of this.rows) {
            entry.row.position.set(0, rowTop);
            entry.row.hitArea = new Rectangle(0, 0, width, ROW_H);
            entry.hl
                .clear()
                .roundRect(ROW_HIGHLIGHT_INSET, 1, width - ROW_HIGHLIGHT_INSET * 2, ROW_H - 2, ROW_HIGHLIGHT_RADIUS)
                .fill(Colors.white);
            entry.text.position.set(ROW_TEXT_PADDING, ROW_H / 2);
            fitText(entry.text, width - ROW_TEXT_PADDING * 2, entry.item.label);
            rowTop += ROW_H;
        }
        this.scroll.contentHeight = rowTop;
    }
}
