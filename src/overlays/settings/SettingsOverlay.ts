import { Container, Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import { tween } from "@/core/Tweener";
import { looseWords, matchesQuery, type Searchable, searchable, searchWords } from "@/core/textMatch";
import { elementAt } from "@/core/typeHelpers";
import type { Action } from "@/input/bindings";
import { activeLocale, strings } from "@/localisation";
import { audioSection } from "@/overlays/settings/AudioSection";
import { gameplaySection } from "@/overlays/settings/GameplaySection";
import { generalSection } from "@/overlays/settings/GeneralSection";
import { graphicsSection } from "@/overlays/settings/GraphicsSection";
import { inputSection } from "@/overlays/settings/InputSection";
import { maintenanceSection } from "@/overlays/settings/MaintenanceSection";
import { onlineSection } from "@/overlays/settings/OnlineSection";
import { ROW_PAD, type SettingsRow } from "@/overlays/settings/rows";
import { skinSection } from "@/overlays/settings/SkinSection";
import type { SectionDef } from "@/overlays/settings/types";
import { brandGradient } from "@/ui/brandGradient";
import { type IconName, icon } from "@/ui/icons";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { TextBox } from "@/ui/TextBox";
import { label } from "@/ui/text";
import { Colors, KangaColors, KangaMetrics, Metrics } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";

const SIDEBAR = Metrics.settingsSidebarWidth;
const CONTENT = Metrics.settingsWidth;
const HEADER = 136;

/** Sidebar section button: its icon size and height (px). */
const SIDEBAR_ICON_SIZE = 18;
const SIDEBAR_BUTTON_HEIGHT = 52;
/** Space above the first sidebar button (px). */
const SIDEBAR_TOP_PADDING = 8;
/** Duration (ms) of a sidebar button's select / deselect fades. */
const SIDEBAR_SELECT_DURATION = 200;
/** Duration (ms) of a sidebar button's hover fade. */
const SIDEBAR_HOVER_DURATION = 150;
/** White wash over a sidebar button (0–1 alpha) while selected or hovered. */
const SELECTED_WASH_ALPHA = 0.08;
const HOVERED_WASH_ALPHA = 0.05;
/** The selected button's left bar: its width and its inset from the top and bottom (px). */
const SELECTION_BAR_WIDTH = 3;
const SELECTION_BAR_INSET = 6;
/** Alpha (0–1) of a section's sidebar button while search hides the section. */
const HIDDEN_SECTION_BUTTON_ALPHA = 0.35;

/** Backdrop dim behind the panel (0–1 alpha). */
const BACKDROP_ALPHA = 0.3;
/** Empty space (px) the scroll view keeps below the last row. */
const SCROLL_BOTTOM_PADDING = 120;

/** Panel header layout (px): the top of the title, subtitle and search box, and the search box's height. */
const TITLE_TOP = 16;
const SUBTITLE_TOP = 54;
const SEARCH_TOP = 84;
const SEARCH_HEIGHT = 38;

/** The pink underline under a section title: width, thickness and top (px). */
const UNDERLINE_WIDTH = 36;
const UNDERLINE_THICKNESS = 3;
const UNDERLINE_TOP = 36;

/**
 * Content layout (px): a section title's gap above it and the height it
 * takes, and a subsection header's gap above it and the height it takes.
 */
const SECTION_HEADER_TOP_GAP = 12;
const SECTION_HEADER_HEIGHT = 62;
const SUBHEADER_TOP_GAP = 6;
const SUBHEADER_HEIGHT = 30;
/** Content height (px) while search matches nothing (just the "no matching settings" line). */
const EMPTY_CONTENT_HEIGHT = 80;
/** A sidebar jump scrolls to this far (px) above the section's top. */
const SECTION_JUMP_MARGIN = 4;
/** A section counts as active once its top is within this many px below the scroll position. */
const ACTIVE_SECTION_LOOKAHEAD = 40;
/** How far (px) past fully hidden the panel slides on its way out. */
const POP_OUT_OVERSHOOT = 20;

class SidebarButton extends UIComponent {
    private readonly wash = new Graphics();
    private readonly bar = new Graphics();
    private readonly glyph: Text;
    private _selected = false;

    constructor(iconName: IconName, title: string) {
        super();
        this.wash.alpha = 0;
        this.bar.alpha = 0;
        this.glyph = icon(iconName, SIDEBAR_ICON_SIZE, Colors.white);
        this.addChild(this.wash, this.bar, this.glyph);
        this.tooltip = title;
        this.makeInteractive({ sounds: "sidebar" });
        this.resize(SIDEBAR, SIDEBAR_BUTTON_HEIGHT);
    }

    set selected(v: boolean) {
        if (v === this._selected) return;
        this._selected = v;
        tween(this.bar, { alpha: v ? 1 : 0 }, { duration: SIDEBAR_SELECT_DURATION });
        tweenTint(this.glyph, v ? KangaColors.strokeFrom : Colors.white, SIDEBAR_SELECT_DURATION);
        tween(
            this.wash,
            { alpha: v ? SELECTED_WASH_ALPHA : this.hovered ? HOVERED_WASH_ALPHA : 0 },
            { duration: SIDEBAR_SELECT_DURATION }
        );
    }

    protected override onResize(w: number, h: number): void {
        this.wash.clear().rect(0, 0, w, h).fill(Colors.white);
        this.bar
            .clear()
            .rect(0, SELECTION_BAR_INSET, SELECTION_BAR_WIDTH, h - SELECTION_BAR_INSET * 2)
            .fill(brandGradient("vertical"));
        this.glyph.position.set(w / 2, h / 2);
    }

    protected override onHoverChange(hovered: boolean): void {
        if (!this._selected) {
            tween(this.wash, { alpha: hovered ? HOVERED_WASH_ALPHA : 0 }, { duration: SIDEBAR_HOVER_DURATION });
        }
    }
}

/** A settings row with what search reads: its own fields and its subsection and section titles. */
interface SearchableRow {
    readonly row: SettingsRow;
    readonly search: Searchable;
}

interface BuiltSection {
    def: SectionDef;
    header: Container;
    title: Text;
    subheaders: Text[];
    button: SidebarButton;
    top: number;
    shown: boolean;
}

/**
 * osu!lazer's settings panel: section sidebar on the far left, header +
 * search, then every section stacked in one scroll view. Typing anywhere
 * while it's open searches; rows that don't match collapse.
 */
export class SettingsOverlay extends Overlay {
    protected override readonly popInSample = "UI/settings-pop-in";
    protected override readonly popOutSample = "UI/overlay-pop-out";
    override readonly exclusive = false;
    private readonly panel = new Container();
    private readonly sidebarBg = new Graphics();
    private readonly contentBg = new Graphics();
    private readonly edge = new Graphics();
    private readonly title: Text;
    private readonly subtitle: Text;
    private readonly search: TextBox;
    private readonly scroll = new ScrollContainer();
    private readonly sidebar = new Container();
    private readonly empty: Text;
    private readonly sections: BuiltSection[] = [];
    private readonly rows: SearchableRow[] = [];
    private layoutQueued = false;
    /** The search box's words, normalised (`searchWords`). */
    private queryWords: readonly string[] = [];

    constructor(game: Game) {
        super(game);
        this.backdropAlpha = BACKDROP_ALPHA;
        const header = strings().settings.header;
        this.title = label(header.title, { size: 30, weight: "700" });
        this.subtitle = label(header.subtitle, { size: 14, weight: "500", color: KangaColors.muted });
        this.search = new TextBox({
            placeholder: header.searchPlaceholder,
            icon: "search",
            color: KangaColors.background,
            alpha: 1,
            keepFocusOnCommit: true,
        });
        this.empty = label(header.noMatches, { size: 15, weight: "600", color: KangaColors.muted });
        this.empty.visible = false;
        this.scroll.padBottom = SCROLL_BOTTOM_PADDING;

        this.panel.addChild(
            this.contentBg,
            this.sidebarBg,
            this.edge,
            this.sidebar,
            this.title,
            this.subtitle,
            this.search,
            this.scroll
        );
        this.scroll.content.addChild(this.empty);
        this.panel.eventMode = "static";
        this.addChild(this.panel);

        const defs = [
            generalSection(game, this.disposer),
            graphicsSection(game),
            gameplaySection(game),
            audioSection(game),
            inputSection(game, this.disposer),
            skinSection(game, this.disposer),
            onlineSection(game),
            maintenanceSection(game, this.disposer),
        ];
        for (const def of defs) this.build(def);
        this.search.changed.add((text) => {
            this.queryWords = searchWords(text);
            this.scroll.scrollTo(0, false);
            this.queueLayout();
        });
        this.scroll.scrolled.add(() => this.updateActiveSection());
        this.onFrame(() => {
            if (this.layoutQueued) {
                this.layoutQueued = false;
                this.layoutContent();
            }
        });
    }

    private build(def: SectionDef): void {
        const header = new Container();
        const title = label(def.title, { size: 24, weight: "700" });
        const underline = new Graphics()
            .roundRect(0, 0, UNDERLINE_WIDTH, UNDERLINE_THICKNESS, UNDERLINE_THICKNESS / 2)
            .fill(brandGradient("horizontal"));
        underline.position.set(0, UNDERLINE_TOP);
        header.addChild(title, underline);
        this.scroll.content.addChild(header);
        const subheaders: Text[] = [];
        for (const subsection of def.subsections) {
            const subheader = label(subsection.title.toLocaleUpperCase(activeLocale()), {
                size: 12,
                weight: "800",
                color: KangaColors.strokeFrom,
                letterSpacing: 1,
            });
            subheaders.push(subheader);
            this.scroll.content.addChild(subheader);
            for (const row of subsection.rows) {
                row.onLayoutChange = () => this.queueLayout();
                // lazer's SearchContainer: a word may match the row or the subsection and section it sits in.
                const search = searchable([...row.searchFields, subsection.title, def.title]);
                this.rows.push({ row, search });
                this.scroll.content.addChild(row);
            }
        }
        const button = new SidebarButton(def.icon, def.title);
        button.onActivate = () => {
            const s = this.sections.find((x) => x.def === def);
            if (s) this.scroll.scrollTo(s.top - SECTION_JUMP_MARGIN);
        };
        this.sidebar.addChild(button);
        this.sections.push({ def, header, title, subheaders, button, top: 0, shown: true });
    }

    private queueLayout(): void {
        this.layoutQueued = true;
    }

    /** Hide the rows the query does not match; a word goes loose only when no row it could show has it as typed. */
    private filterRows(): void {
        const words = this.queryWords;
        const loose = looseWords(
            words,
            this.rows.filter(({ row }) => row.available).map(({ search }) => search)
        );
        for (const { row, search } of this.rows) row.filtered = !matchesQuery(words, search, loose);
    }

    private layoutContent(): void {
        this.filterRows();
        let y = 8;
        let any = false;
        for (const section of this.sections) {
            const subsectionsShown = section.def.subsections.map((subsection) =>
                subsection.rows.some((row) => row.shown)
            );
            const sectionShown = subsectionsShown.includes(true);
            section.shown = sectionShown;
            section.header.visible = sectionShown;
            if (!sectionShown) {
                for (const subheader of section.subheaders) subheader.visible = false;
                for (const subsection of section.def.subsections)
                    for (const row of subsection.rows) row.visible = false;
                continue;
            }
            any = true;
            section.top = y;
            section.header.position.set(ROW_PAD, y + SECTION_HEADER_TOP_GAP);
            y += SECTION_HEADER_HEIGHT;
            section.def.subsections.forEach((subsection, index) => {
                const subheader = elementAt(section.subheaders, index);
                const subsectionVisible = elementAt(subsectionsShown, index);
                subheader.visible = subsectionVisible;
                if (!subsectionVisible) {
                    for (const row of subsection.rows) row.visible = false;
                    return;
                }
                subheader.position.set(ROW_PAD, y + SUBHEADER_TOP_GAP);
                y += SUBHEADER_HEIGHT;
                for (const row of subsection.rows) {
                    row.visible = row.shown;
                    if (!row.shown) continue;
                    const rowHeight = row.measure(CONTENT);
                    row.position.set(0, y);
                    y += rowHeight;
                }
                y += 10;
            });
            y += 24;
        }
        this.empty.visible = !any;
        this.empty.position.set(ROW_PAD, 24);
        this.scroll.contentHeight = any ? y : EMPTY_CONTENT_HEIGHT;
        for (const section of this.sections) section.button.alpha = section.shown ? 1 : HIDDEN_SECTION_BUTTON_ALPHA;
        this.updateActiveSection();
    }

    private updateActiveSection(): void {
        const y = this.scroll.scrollY + ACTIVE_SECTION_LOOKAHEAD;
        let active: BuiltSection | null = null;
        for (const s of this.sections) if (s.shown && s.top <= y) active = s;
        active ??= this.sections.find((s) => s.shown) ?? null;
        for (const s of this.sections) s.button.selected = s === active;
    }

    protected popIn(): void {
        this.relayout();
        this.panel.x = -(SIDEBAR + CONTENT);
        tween(this.panel, { x: 0 }, { duration: 500, ease: "OutQuint" });
    }

    protected async popOut(): Promise<void> {
        this.search.blur();
        // Open dropdown menus live in the popup layer: don't leave them behind.
        for (const { row } of this.rows) row.onPanelHide?.();
        await tween(this.panel, { x: -(SIDEBAR + CONTENT) - POP_OUT_OVERSHOOT }, { duration: 400, ease: "OutQuint" })
            .finished;
    }

    protected layout(_w: number, h: number): void {
        const top = this.game.toolbarOffset;
        const ph = h - top;
        this.panel.y = top;
        this.panel.hitArea = {
            contains: (x: number, y: number) => x >= 0 && x <= SIDEBAR + CONTENT && y >= 0 && y <= ph,
        };
        this.sidebarBg.clear().rect(0, 0, SIDEBAR, ph).fill(KangaColors.background);
        this.contentBg
            .clear()
            .rect(SIDEBAR, 0, CONTENT, ph)
            .fill(KangaColors.card)
            .rect(SIDEBAR, 0, CONTENT, KangaMetrics.accentEdgeHeight)
            .fill(brandGradient("horizontal"));
        this.edge
            .clear()
            .rect(SIDEBAR + CONTENT, 0, 2, ph)
            .fill({ color: Colors.black, alpha: 0.35 });
        this.title.position.set(SIDEBAR + ROW_PAD, TITLE_TOP);
        this.subtitle.position.set(SIDEBAR + ROW_PAD, SUBTITLE_TOP);
        this.search.position.set(SIDEBAR + ROW_PAD, SEARCH_TOP);
        this.search.resize(CONTENT - ROW_PAD * 2, SEARCH_HEIGHT);
        this.scroll.position.set(SIDEBAR, HEADER);
        this.scroll.resize(CONTENT, Math.max(0, ph - HEADER));
        this.sections.forEach((s, i) => {
            s.button.position.set(0, SIDEBAR_TOP_PADDING + i * SIDEBAR_BUTTON_HEIGHT);
        });
        this.layoutContent();
    }

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        if (super.onKey(e, action)) return true;
        // Type-to-search, like lazer.
        if (!this.search.isFocused && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1 && e.key !== " ") {
            this.search.focus();
            this.search.setValue(this.search.value + e.key);
            return true;
        }
        return false;
    }
}
