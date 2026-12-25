import { Container, Graphics, Rectangle, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import { formatMultiplier } from "@/core/format";
import { tween, tweener } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import {
    extendedModInfo,
    MODS,
    type ModCategory,
    type ModSet,
    modInfo,
    NO_MODS,
    scoreMultiplier,
    toggleMod,
    withModSetting,
} from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { Action } from "@/input/bindings";
import { strings } from "@/localisation";
import { MOD_COLUMN_SPAN, ModColumn } from "@/overlays/mods/ModColumn";
import { CUSTOMISATION_PANEL_WIDTH, ModCustomisationPanel } from "@/overlays/mods/ModCustomisationPanel";
import { ModPanel } from "@/overlays/mods/ModPanel";
import { Box } from "@/ui/Box";
import { BackButton, Button } from "@/ui/Button";
import { label } from "@/ui/text";
import { Colors, KangaColors, Metrics, UiColors } from "@/ui/theme";
import { tweenTint } from "@/ui/UIComponent";

const HEADER = 78;
const FOOTER = Metrics.footerHeight;
const COLUMN_GAP = 14;
/** Space between the last mod row and the footer. */
const COLUMN_FOOTER_GAP = 14;
/** lazer's column order (Fun isn't in kosu); Conversion has no hotkey row. */
const CATEGORIES: ModCategory[] = ["reduction", "increase", "automation", "conversion"];
/** lazer's sequential hotkeys: one keyboard row per column. */
const HOTKEY_ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];
/** Opacity (0–1) of the dimming backdrop behind the overlay. */
const BACKDROP_ALPHA = 0.5;
/** Column tint behind the expanded customisation panel (lazer's Gray(0.5)), and its tween duration (ms). */
const DIMMED_COLUMN_TINT = UiColors.modsDimmedColumn;
const COLUMN_DIM_DURATION = 400;
/** Screen width (px) below which the narrow side margin applies, then the narrow and wide side margins (px). */
const NARROW_LAYOUT_MAX_WIDTH = 1000;
const NARROW_MARGIN = 24;
const WIDE_MARGIN = 50;
/** Header text tops (px), below the toolbar offset. */
const TITLE_TOP = 12;
const DESCRIPTION_TOP = 48;
/** Least gap (px) between the description and the multiplier; closer than this, the description hides. */
const DESCRIPTION_MULTIPLIER_GAP = 20;
/** Gap (px) the customisation panel keeps from the header above and the footer below. */
const CUSTOMISATION_MARGIN = 15;
/** Least x (px) of the customisation panel's left edge. */
const CUSTOMISATION_MIN_LEFT = 16;
/** Horizontal space (px) kept free beside the column group, both sides together. */
const COLUMN_GROUP_HORIZONTAL_PADDING = 32;
/** Smallest scale the column group shrinks to. */
const MIN_COLUMN_SCALE = 0.3;
/** The columns stack only when that scales them more than this factor larger than side by side. */
const STACK_PREFERENCE_RATIO = 1.15;
/** x (px) of the deselect-all button in the footer. */
const DESELECT_BUTTON_X = 170;
/** Distance (px) the columns slide up from when popping in, and down by when popping out. */
const COLUMN_SLIDE_DISTANCE = 120;
/** Delay (ms) between successive columns popping in. */
const COLUMN_STAGGER_DELAY = 40;
/** Width (px) of the line between the header or footer and the columns, and of the multiplier card's outline. */
const EDGE_LINE_WIDTH = 1;
/** Multiplier card layout (px): corner radius, and the caption's and value's inset from the left and right edges. */
const MULTIPLIER_CORNER_RADIUS = 8;
const MULTIPLIER_SIDE_PADDING = 14;

/**
 * lazer's ModSelectOverlay: slides up over song select with a header,
 * a row of mod panel columns (one per mod type) and a footer
 * with back / deselect-all. Toggling goes through `toggleMod`, so
 * incompatible mods drop out immediately and the panels follow
 * `game.mods`. Each column's mods also toggle from one keyboard row.
 * The "Customise" panel at the top right edits the selected mods'
 * settings (lazer's ModCustomisationPanel); while it is open the columns
 * dim and a click anywhere else closes it.
 */
export class ModSelectOverlay extends Overlay {
    protected override readonly popInSample = "SongSelect/mod-column-pop-in";
    protected override readonly popOutSample = "SongSelect/mod-select-overlay-pop-out";
    override readonly exclusive = false;
    private readonly headerLayer = new Container();
    private readonly headerBg = new Graphics();
    private readonly title: Text;
    private readonly description: Text;
    private readonly multiplier = new MultiplierDisplay();
    private readonly columnLayer = new Container();
    private readonly columns: ModColumn[];
    private readonly footerLayer = new Container();
    private readonly footerBg = new Graphics();
    private readonly back = new BackButton();
    private readonly deselect: Button;
    private readonly panels: ModPanel[] = [];
    private readonly hotkeys = new Map<string, ModPanel>();
    private readonly customisation = new ModCustomisationPanel();
    /** Catches clicks outside the expanded customisation panel (lazer: the panel's OnClick). */
    private readonly customisationBlocker = new Graphics();
    /** Resting y of each column (animations start from here). */
    private readonly columnY: number[] = [];

    constructor(game: Game) {
        super(game);
        this.backdropAlpha = BACKDROP_ALPHA;
        const text = strings().mods.select;
        this.title = label(text.title, { size: 26, weight: "700", color: KangaColors.foreground });
        this.description = label(text.description, { size: 13, weight: "500", color: KangaColors.muted });
        this.headerLayer.addChild(this.headerBg, this.title, this.description, this.multiplier);
        this.headerLayer.eventMode = "static";

        this.columns = CATEGORIES.map(
            (c) =>
                new ModColumn(
                    c,
                    MODS.filter((m) => m.category === c)
                )
        );
        this.columns.forEach((col, ci) => {
            this.columnLayer.addChild(col);
            col.panels.forEach((p, pi) => {
                p.onToggle = () => this.togglePanel(p);
                p.onCustomise = () => this.customisation.expandByMod();
                const key = HOTKEY_ROWS[ci]?.[pi];
                if (key) this.hotkeys.set(`Key${key}`, p);
                this.panels.push(p);
            });
        });
        this.columnLayer.eventMode = "passive";

        this.back.onActivate = () => {
            this.hide();
        };
        this.deselect = new Button(text.deselectAll, {
            color: KangaColors.strokeFrom,
            height: 38,
            width: 190,
            fontSize: 15,
        });
        this.deselect.onActivate = () => (this.game.mods.value = NO_MODS);
        this.footerLayer.addChild(this.footerBg, this.back, this.deselect);
        this.footerLayer.eventMode = "passive";
        this.footerBg.eventMode = "static";

        this.customisation.onSettingChanged = (a, key, v) => {
            this.game.mods.value = withModSetting(this.game.mods.value, a, key, v);
        };
        this.customisation.onStateChanged = (state) => {
            const open = state !== "collapsed";
            this.customisationBlocker.eventMode = open ? "static" : "none";
            // lazer fades the columns to Gray(0.5) behind the expanded panel.
            tweenTint(this.columnLayer, open ? DIMMED_COLUMN_TINT : Colors.white, COLUMN_DIM_DURATION);
        };
        this.customisationBlocker.eventMode = "none";
        this.customisationBlocker.on("pointertap", () => (this.customisation.state = "collapsed"));

        this.addChild(
            this.columnLayer,
            this.customisationBlocker,
            this.customisation,
            this.headerLayer,
            this.footerLayer
        );
        this.disposer.add(game.mods.bind((m) => this.sync(m), true));
        // Difficulty Adjust's sliders show the selected beatmap's values until changed.
        this.disposer.add(
            game.selection.bind((sel) => this.customisation.setBeatmapDifficulty(sel?.diff ?? null), true)
        );
    }

    private togglePanel(p: ModPanel): void {
        const next = toggleMod(this.game.mods.value, p.mod.acronym);
        ModPanel.playToggleSound(next.has(p.mod.acronym));
        this.game.mods.value = next;
        // lazer's Mod.RequiresConfiguration (Difficulty Adjust): open its settings right away.
        if (next.has(p.mod.acronym) && p.mod.requiresConfiguration) this.customisation.expandByMod();
    }

    private sync(mods: ModSet): void {
        for (const p of this.panels) {
            const a = p.mod.acronym;
            const active = mods.has(a);
            const clashes = active
                ? []
                : [...mods].filter((m) => p.mod.incompatible.includes(m) || modInfo(m).incompatible.includes(a));
            p.setState(
                active,
                clashes.map((clash) => modInfo(clash).name)
            );
            p.setExtended(active ? extendedModInfo(a, mods.settings) : "");
        }
        this.customisation.sync(mods);
        this.multiplier.setValue(scoreMultiplier(mods));
        this.deselect.enabled = mods.size > 0;
    }

    // ------------------------------------------------------------------

    protected layout(w: number, h: number): void {
        const top = this.game.toolbarOffset;
        const margin = w < NARROW_LAYOUT_MAX_WIDTH ? NARROW_MARGIN : WIDE_MARGIN;
        this.headerBg
            .clear()
            .rect(0, top, w, HEADER)
            .fill(KangaColors.background)
            .rect(0, top + HEADER, w, EDGE_LINE_WIDTH)
            .fill(KangaColors.border);
        this.title.position.set(margin, top + TITLE_TOP);
        this.description.position.set(margin, top + DESCRIPTION_TOP);
        this.multiplier.position.set(w - margin - this.multiplier.w, top + (HEADER - this.multiplier.h) / 2);
        this.description.visible =
            this.description.x + this.description.width < this.multiplier.x - DESCRIPTION_MULTIPLIER_GAP;
        // lazer's aboveColumnsContent: the customisation panel hangs from the top right.
        const panelTop = top + HEADER + CUSTOMISATION_MARGIN;
        this.customisation.position.set(
            Math.max(CUSTOMISATION_MIN_LEFT, w - margin - CUSTOMISATION_PANEL_WIDTH),
            panelTop
        );
        this.customisation.setMaxHeight(h - FOOTER - CUSTOMISATION_MARGIN - panelTop);
        this.customisationBlocker.clear().rect(0, 0, w, h).fill({ color: Colors.black, alpha: 0 });
        this.customisationBlocker.hitArea = new Rectangle(0, 0, w, h);

        // lazer anchors the column flow to the bottom: the panels end just
        // above the footer and the column bodies run on down behind it to
        // the screen's bottom edge, so the group grows upward. Side by
        // side, the columns share the tallest one's height; on narrow
        // (portrait) screens they stack instead. Either way the group
        // scales down when it doesn't fit.
        const availTop = top + HEADER + 24;
        const availBottom = h - FOOTER - COLUMN_FOOTER_GAP;
        const availH = availBottom - availTop;
        const behind = h - availBottom; // screen px hidden behind the footer
        const n = this.columns.length;
        const heights = this.columns.map((c) => c.contentHeight);
        const colH = Math.max(...heights);
        const stackH = heights.reduce((a, b) => a + b, 0) + (n - 1) * COLUMN_GAP;
        const wideWidth = n * MOD_COLUMN_SPAN + (n - 1) * COLUMN_GAP;
        const stackWidth = MOD_COLUMN_SPAN;
        const fitScale = (groupWidth: number, groupHeight: number) =>
            Math.max(
                MIN_COLUMN_SCALE,
                Math.min(1, (w - COLUMN_GROUP_HORIZONTAL_PADDING) / groupWidth, availH / groupHeight)
            );
        const wideScale = fitScale(wideWidth, colH);
        const stackScale = fitScale(stackWidth, stackH);
        this.columnY.length = 0;
        if (stackScale > wideScale * STACK_PREFERENCE_RATIO) {
            const extension = behind / stackScale;
            let y = 0;
            this.columns.forEach((column, index) => {
                column.setHeight(column.contentHeight + (index === n - 1 ? extension : 0));
                column.x = 0;
                this.columnY.push(y);
                y += column.h + COLUMN_GAP;
            });
            this.columnLayer.scale.set(stackScale);
            this.columnLayer.position.set(
                Math.round((w - stackWidth * stackScale) / 2),
                Math.round(availBottom - stackH * stackScale)
            );
        } else {
            const extension = behind / wideScale;
            this.columns.forEach((column, index) => {
                column.setHeight(colH + extension);
                column.x = index * (MOD_COLUMN_SPAN + COLUMN_GAP);
                this.columnY.push(0);
            });
            this.columnLayer.scale.set(wideScale);
            this.columnLayer.position.set(
                Math.round((w - wideWidth * wideScale) / 2),
                Math.round(availBottom - colH * wideScale)
            );
        }
        this.columns.forEach((c, i) => {
            if (!tweener.isTweening(c, "y")) c.y = elementAt(this.columnY, i);
        });

        this.footerBg
            .clear()
            .rect(0, h - FOOTER, w, FOOTER)
            .fill(KangaColors.background)
            .rect(0, h - FOOTER, w, EDGE_LINE_WIDTH)
            .fill(KangaColors.border);
        this.back.position.set(0, h - FOOTER);
        this.deselect.position.set(DESELECT_BUTTON_X, h - FOOTER + (FOOTER - this.deselect.h) / 2);
    }

    protected popIn(): void {
        this.relayout();
        this.customisation.state = "collapsed";
        this.customisation.alpha = 0;
        tween(this.customisation, { alpha: 1 }, { duration: 300, ease: "OutQuint" });
        this.headerLayer.y = -HEADER;
        this.headerLayer.alpha = 0;
        tween(this.headerLayer, { y: 0, alpha: 1 }, { duration: 400, ease: "OutQuint" });
        this.footerLayer.y = FOOTER;
        tween(this.footerLayer, { y: 0 }, { duration: 400, ease: "OutQuint" });
        this.columnLayer.alpha = 1;
        this.columns.forEach((c, i) => {
            c.y = elementAt(this.columnY, i) + COLUMN_SLIDE_DISTANCE;
            c.alpha = 0;
            tween(
                c,
                { y: elementAt(this.columnY, i), alpha: 1 },
                { duration: 500, delay: i * COLUMN_STAGGER_DELAY, ease: "OutQuint" }
            );
        });
    }

    protected async popOut(): Promise<void> {
        tween(this.headerLayer, { y: -HEADER, alpha: 0 }, { duration: 300, ease: "OutQuint" });
        tween(this.footerLayer, { y: FOOTER }, { duration: 300, ease: "OutQuint" });
        this.customisation.state = "collapsed";
        tween(this.customisation, { alpha: 0 }, { duration: 300, ease: "OutQuint" });
        this.columns.forEach((c, i) => {
            tween(c, { y: elementAt(this.columnY, i) + COLUMN_SLIDE_DISTANCE }, { duration: 300, ease: "OutQuint" });
        });
        await tween(this.columnLayer, { alpha: 0 }, { duration: 250, ease: "OutQuint" }).finished;
    }

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        if (this.customisation.expanded) {
            // lazer: the expanded panel takes Back (collapse) and blocks every other key.
            if (action === "back") this.customisation.state = "collapsed";
            return true;
        }
        if (action === "back" || action === "select" || this.game.input.matches(e, "toggleMods")) {
            this.hide();
            return true;
        }
        if (this.game.input.matches(e, "deselectAllMods")) {
            this.game.mods.value = NO_MODS;
            return true;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return false;
        const panel = this.hotkeys.get(e.code);
        if (panel) {
            // Holding a hotkey must not flip the mod on every key repeat.
            if (!e.repeat) this.togglePanel(panel);
            return true;
        }
        // Swallow other typing so song select's type-to-search stays shut.
        return e.key.length === 1;
    }
}

/** lazer's score multiplier, as a kosu card: a muted caption and the value. */
class MultiplierDisplay extends Container {
    readonly w = 230;
    readonly h = 42;
    private readonly card = new Box({
        color: KangaColors.card,
        radius: MULTIPLIER_CORNER_RADIUS,
        border: { width: EDGE_LINE_WIDTH, color: KangaColors.border },
    });
    private readonly caption: Text;
    private readonly value: Text;

    constructor() {
        super();
        this.card.resize(this.w, this.h);
        this.caption = label(strings().mods.select.scoreMultiplier, {
            size: 14,
            weight: "700",
            color: KangaColors.muted,
        });
        this.caption.anchor.set(0, ANCHOR_CENTRE);
        this.caption.position.set(MULTIPLIER_SIDE_PADDING, this.h / 2);
        this.value = label("1.00x", { size: 16, weight: "800", color: KangaColors.foreground });
        this.value.anchor.set(1, ANCHOR_CENTRE);
        this.value.position.set(this.w - MULTIPLIER_SIDE_PADDING, this.h / 2);
        this.addChild(this.card, this.caption, this.value);
        this.eventMode = "none";
    }

    setValue(multiplier: number): void {
        this.value.text = formatMultiplier(multiplier);
    }
}
