import { Container, Graphics, Rectangle, type Text } from "pixi.js";
import type { Bindable } from "@/core/Bindable";
import { lerpColor } from "@/core/color";
import type { Labelled } from "@/core/labelled";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { Box, type BoxOptions } from "@/ui/Box";
import { brandGradient } from "@/ui/brandGradient";
import { icon } from "@/ui/icons";
import { reducedMotion } from "@/ui/motion";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, KangaMetrics, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { onTap, uiContext, uiSounds } from "@/ui/UIContext";

/** Open header's outline and the selected row's text and check. */
const ACCENT = KangaColors.strokeFrom;
/** A hovered header or row: the card mixed toward the accent. */
const HOVER_COLOR = lerpColor(KangaColors.card, KangaColors.strokeMid, KangaMetrics.hoverAccent);
/** Width of the header's and the menu's outline, px. */
const BORDER_WIDTH = 1;
/** Outline of a closed header and of the menu. */
const RESTING_BORDER: NonNullable<BoxOptions["border"]> = { width: BORDER_WIDTH, color: KangaColors.border };
/** Outline of the header while its menu is open. */
const OPEN_BORDER: NonNullable<BoxOptions["border"]> = { width: BORDER_WIDTH, color: ACCENT };
const ROW_H = 32;
const MENU_PAD = 4;
const MENU_GAP = 4;
/** Dropdown size until its owner resizes it, px. */
const INITIAL_WIDTH = 200;
const INITIAL_HEIGHT = 36;
/** Size of the header's chevron glyph, px. */
const CHEVRON_SIZE = 11;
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
/** Menu fade-in and fade-out duration, also the chevron's turn, ms. */
const MENU_FADE_DURATION = 150;
/** Row hover highlight: inset from the row's sides and its corner radius, px. */
const ROW_HIGHLIGHT_INSET = 4;
const ROW_HIGHLIGHT_RADIUS = 4;
/** Row highlight fade in and out, ms. */
const ROW_HOVER_IN_DURATION = 100;
const ROW_HOVER_OUT_DURATION = 300;
/** Space between a row's left edge and its label, also kept free on the right, px. */
const ROW_TEXT_PADDING = 14;
/** Selected row's brand-gradient rail: width and its inset from the row's top and bottom, px. */
const SELECTED_RAIL_WIDTH = 3;
const SELECTED_RAIL_VERTICAL_INSET = 6;
/** Size of the selected row's check glyph, px. */
const CHECK_ICON_SIZE = 12;
/** Width a selected row keeps free on its right for the check, px. */
const CHECK_COLUMN_WIDTH = 24;

/**
 * osu!lazer's OsuDropdown: a header showing the current value; clicking
 * opens a menu in the popup layer (so scroll masks never clip it).
 */
export class Dropdown<T> extends UIComponent {
    private readonly header = new Box({
        color: KangaColors.card,
        radius: Metrics.cornerRadius,
        border: RESTING_BORDER,
    });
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
        this.chevron.tint = KangaColors.muted;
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
        return (
            this.items.find((item) => Object.is(item.value, this.bindable.value))?.label ?? String(this.bindable.value)
        );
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
        this.header.color = hovered ? HOVER_COLOR : KangaColors.card;
        this.chevron.tint = hovered ? KangaColors.foreground : KangaColors.muted;
    }

    /** Outline and chevron for an open or closed menu; the chevron snaps under reduced motion. */
    private showOpen(open: boolean): void {
        this.header.setBorder(open ? OPEN_BORDER : RESTING_BORDER);
        tween(
            this.chevron,
            { rotation: open ? Math.PI : 0 },
            { duration: reducedMotion.value ? 0 : MENU_FADE_DURATION }
        );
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
        const viewport = uiContext().viewport();
        // Work in header-local space, then convert (keeps any UI scale).
        let top = this._h + MENU_GAP;
        const bottomLimit = this.toLocal(layer.toGlobal({ x: 0, y: viewport.height - MENU_SCREEN_MARGIN })).y;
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
        this.showOpen(true);
    }

    closeMenu(): void {
        const menu = this.menu;
        if (!menu) return;
        this.menu = null;
        uiSounds()?.play("UI/dropdown-close");
        this.showOpen(false);
        uiContext().popups.close(menu);
        menu.fadeOut(MENU_FADE_DURATION).finished.then(() => menu.destroy());
    }

    override destroy(options?: Parameters<UIComponent["destroy"]>[0]): void {
        this.closeMenu();
        super.destroy(options);
    }
}

/** One menu row: its highlight, label, and, when it holds the current value, the rail and check. */
interface MenuRow<T> {
    readonly item: Labelled<T>;
    readonly row: Container;
    readonly highlight: Graphics;
    readonly text: Text;
    readonly selectedMarks: { readonly rail: Graphics; readonly check: Text } | null;
}

class DropdownMenu<T> extends UIComponent {
    private readonly background = new Box({
        color: KangaColors.card,
        radius: Metrics.cornerRadius,
        border: RESTING_BORDER,
    });
    private readonly scroll = new ScrollContainer();
    private readonly rows: MenuRow<T>[] = [];

    constructor(items: Labelled<T>[], selected: T, onPick: (value: T) => void) {
        super();
        this.addChild(this.background, this.scroll);
        this.eventMode = "static";
        for (const item of items) this.rows.push(this.createRow(item, Object.is(item.value, selected), onPick));
        this.alpha = 0;
        this.fadeIn(MENU_FADE_DURATION);
    }

    /**
     * A row whose highlight fades in on hover. The selected row is told
     * apart by more than colour: bold text, a gradient rail and a check.
     */
    private createRow(item: Labelled<T>, isSelected: boolean, onPick: (value: T) => void): MenuRow<T> {
        const row = new Container();
        row.eventMode = "static";
        row.cursor = "pointer";
        const highlight = new Graphics();
        highlight.tint = HOVER_COLOR;
        highlight.alpha = 0;
        const text = label(item.label, {
            size: 14,
            weight: isSelected ? "700" : "500",
            color: isSelected ? ACCENT : KangaColors.foreground,
        });
        text.anchor.set(0, ANCHOR_CENTRE);
        row.addChild(highlight, text);
        const selectedMarks = isSelected
            ? { rail: new Graphics(), check: icon("check", CHECK_ICON_SIZE, ACCENT) }
            : null;
        if (selectedMarks) row.addChild(selectedMarks.rail, selectedMarks.check);
        row.on("pointerover", () => tween(highlight, { alpha: 1 }, { duration: ROW_HOVER_IN_DURATION }));
        row.on("pointerout", () => tween(highlight, { alpha: 0 }, { duration: ROW_HOVER_OUT_DURATION }));
        onTap(row, () => onPick(item.value));
        this.scroll.content.addChild(row);
        return { item, row, highlight, text, selectedMarks };
    }

    protected override onResize(width: number, height: number): void {
        this.hitArea = new Rectangle(0, 0, width, height);
        this.background.resize(width, height);
        // Rows span the full width (their highlight is inset); the list is inset vertically.
        this.scroll.position.set(0, MENU_PAD);
        this.scroll.resize(width, height - MENU_PAD * 2);
        let rowTop = 0;
        for (const entry of this.rows) {
            entry.row.position.set(0, rowTop);
            entry.row.hitArea = new Rectangle(0, 0, width, ROW_H);
            entry.highlight
                .clear()
                .roundRect(ROW_HIGHLIGHT_INSET, 1, width - ROW_HIGHLIGHT_INSET * 2, ROW_H - 2, ROW_HIGHLIGHT_RADIUS)
                .fill(Colors.white);
            entry.text.position.set(ROW_TEXT_PADDING, ROW_H / 2);
            const checkWidth = entry.selectedMarks ? CHECK_COLUMN_WIDTH : 0;
            fitText(entry.text, width - ROW_TEXT_PADDING * 2 - checkWidth, entry.item.label);
            if (entry.selectedMarks) this.layoutSelectedMarks(entry.selectedMarks, width);
            rowTop += ROW_H;
        }
        this.scroll.contentHeight = rowTop;
    }

    /** The rail sits on the highlight's left edge; the check is centred in its column at the right. */
    private layoutSelectedMarks(marks: NonNullable<MenuRow<T>["selectedMarks"]>, width: number): void {
        marks.rail
            .clear()
            .roundRect(
                ROW_HIGHLIGHT_INSET,
                SELECTED_RAIL_VERTICAL_INSET,
                SELECTED_RAIL_WIDTH,
                ROW_H - SELECTED_RAIL_VERTICAL_INSET * 2,
                SELECTED_RAIL_WIDTH / 2
            )
            .fill(brandGradient("vertical"));
        marks.check.position.set(width - ROW_TEXT_PADDING - CHECK_COLUMN_WIDTH / 2, ROW_H / 2);
    }
}
