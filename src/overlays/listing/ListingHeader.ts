import { Container, FillGradient, Graphics, type Text, type Texture } from "pixi.js";
import { cssRgba } from "@/core/color";
import { Signal } from "@/core/Signal";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import type { ProviderId } from "@/online/providers";
import {
    genreChoices,
    type ListingQuery,
    type ListingTab,
    languageChoices,
    listingTabs,
    type StatusChoice,
    statusChoices,
    supportsGenreFilter,
} from "@/overlays/listing/ListingPager";
import { fillCover } from "@/ui/coverFill";
import { icon } from "@/ui/icons";
import { TabStrip, type TabStripStyle } from "@/ui/TabStrip";
import { TextBox } from "@/ui/TextBox";
import { label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const TITLE_H = 64;
const TABS_H = 40;
const SEARCH_H = 44;
const ROW_H = 26;
const LABEL_W = 96;
/** Keystrokes settle for this long before a search runs. */
const DEBOUNCE_MS = 450;
/** Title bar: icon font size, and the icon centre and text left edge past the padding, px. */
const TITLE_ICON_SIZE = 22;
const TITLE_ICON_X = 12;
const TITLE_TEXT_X = 34;
/** Space above and below the search box, px. */
const SEARCH_TOP_GAP = 20;
const SEARCH_BOTTOM_GAP = 14;
/** Space after each filter row, px. */
const FILTER_ROW_GAP = 4;
/** Height of the hint line shown in place of the genre / language rows, px. */
const HINT_HEIGHT = 20;
/** Space below the last row, px. */
const BOTTOM_PADDING = 14;
/** Height of the active tab's gradient bar, px. */
const TAB_BAR_HEIGHT = 3;
/** Width of the line between the header band and the search area, px. */
const BAND_BORDER_WIDTH = 1;
/** Opacity of the search box's background over the cover. */
const SEARCH_BACKGROUND_ALPHA = 0.85;

/** Opacity of the black shade over the cover, top and bottom. */
const COVER_SHADE_TOP_ALPHA = 0.55;
const COVER_SHADE_BOTTOM_ALPHA = 0.85;

let coverShade: FillGradient | null = null;
/** Darkens the search area's cover more toward the bottom. */
function shadeGradient(): FillGradient {
    coverShade ??= new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
            { offset: 0, color: cssRgba(Colors.black, COVER_SHADE_TOP_ALPHA) },
            { offset: 1, color: cssRgba(Colors.black, COVER_SHADE_BOTTOM_ALPHA) },
        ],
        textureSpace: "local",
    });
    return coverShade;
}

/** Caption + filter tabs (lazer's BeatmapSearchFilterRow). */
class FilterRow<T> extends Container {
    readonly caption: Text;
    readonly tabs: TabStrip<T>;

    constructor(caption: string, strip: TabStrip<T>) {
        super();
        this.caption = label(caption, { size: 13, weight: "700", color: KangaColors.foreground });
        this.tabs = strip;
        this.addChild(this.caption, strip);
    }

    /** Lay out at `width`; returns the height used. */
    layout(width: number): number {
        const h = this.tabs.measure(width - LABEL_W);
        this.caption.position.set(0, Math.round((ROW_H - this.caption.height) / 2));
        this.tabs.position.set(LABEL_W, 0);
        this.tabs.resize(width - LABEL_W, h);
        return h;
    }
}

export type QueryPatch = Partial<ListingQuery>;

/**
 * Top of the beatmap listing (lazer's BeatmapListingOverlay header and
 * BeatmapListingSearchControl): title, category tabs, then a search box
 * and filter rows over the first result's cover. Emits query patches;
 * the overlay owns the actual query.
 */
export class ListingHeader extends UIComponent {
    readonly patched = new Signal<[patch: QueryPatch]>();
    readonly search: TextBox;
    private readonly band = new Graphics();
    private readonly searchBackground = new Graphics();
    private readonly cover = new Graphics();
    private readonly titleIcon: Text;
    private readonly titleText: Text;
    private readonly tabs: TabStrip<ListingTab>;
    private readonly status: FilterRow<StatusChoice>;
    private readonly genre: FilterRow<number>;
    private readonly lang: FilterRow<number>;
    private readonly hint: Text;
    private coverTex: Texture | null = null;
    private debounce: ReturnType<typeof setTimeout> | null = null;
    private provider: ProviderId | null = null;
    private tab: ListingTab = "latest";
    pad = 50;

    constructor(query: ListingQuery) {
        super();
        const text = strings().listing;
        this.titleIcon = icon("download", TITLE_ICON_SIZE, KangaColors.strokeFrom);
        this.titleText = label(text.title, { size: 26, weight: "300", color: KangaColors.foreground });
        this.titleText.anchor.set(0, ANCHOR_CENTRE);
        this.tabs = new TabStrip(listingTabs(), query.tab, {
            size: 15,
            weight: "600",
            gap: 26,
            rowHeight: TABS_H,
            idle: KangaColors.muted,
            hover: KangaColors.foreground,
            active: KangaColors.foreground,
            barHeight: TAB_BAR_HEIGHT,
        });
        this.search = new TextBox({
            placeholder: text.searchPlaceholder,
            icon: "search",
            fontSize: 18,
            color: KangaColors.background,
            alpha: SEARCH_BACKGROUND_ALPHA,
            border: KangaColors.border,
            keepFocusOnCommit: true,
            maxLength: 120,
        });
        this.search.setValue(query.keyword, false);
        const filter = (): TabStripStyle => ({
            size: 13,
            weight: "600",
            gap: 16,
            rowHeight: ROW_H,
            idle: KangaColors.muted,
            hover: KangaColors.foreground,
            active: KangaColors.strokeFrom,
        });
        this.status = new FilterRow(text.filters.status, new TabStrip(statusChoices(), query.status, filter()));
        this.genre = new FilterRow(text.filters.genre, new TabStrip(genreChoices("sayobot"), query.genre, filter()));
        this.lang = new FilterRow(
            text.filters.language,
            new TabStrip(languageChoices("sayobot"), query.lang, filter())
        );
        this.hint = label("", { size: 12, weight: "500", color: KangaColors.muted });
        this.addChild(
            this.searchBackground,
            this.band,
            this.cover,
            this.titleIcon,
            this.titleText,
            this.tabs,
            this.search,
            this.status,
            this.genre,
            this.lang,
            this.hint
        );
        this.eventMode = "passive";

        this.tabs.changed.add((tab) =>
            this.patched.emit(tab === "search" ? { tab, keyword: this.search.value.trim() } : { tab, keyword: "" })
        );
        this.status.tabs.changed.add((status) => this.patched.emit({ status }));
        this.genre.tabs.changed.add((genre) => this.patched.emit({ genre }));
        this.lang.tabs.changed.add((lang) => this.patched.emit({ lang }));
        this.search.changed.add(() => this.queueSearch());
        this.search.committed.add(() => this.commitSearch());
        this.tab = query.tab;
    }

    /** Mirror a query applied by the overlay (tab switch, search(), provider change). */
    setQuery(q: ListingQuery, provider: ProviderId): void {
        if (provider !== this.provider) {
            this.provider = provider;
            this.genre.tabs.setChoices(genreChoices(provider), q.genre);
            this.lang.tabs.setChoices(languageChoices(provider), q.lang);
        }
        this.tabs.value = q.tab;
        this.status.tabs.value = q.status;
        this.genre.tabs.value = q.genre;
        this.lang.tabs.value = q.lang;
        if (!this.search.isFocused && this.search.value !== q.keyword) this.search.setValue(q.keyword, false);
        if (q.tab !== this.tab) {
            this.tab = q.tab;
            this.relayout();
        }
    }

    private queueSearch(): void {
        if (this.debounce) clearTimeout(this.debounce);
        this.debounce = setTimeout(() => this.commitSearch(), DEBOUNCE_MS);
    }

    private commitSearch(): void {
        if (this.debounce) clearTimeout(this.debounce);
        this.debounce = null;
        const keyword = this.search.value.trim();
        this.patched.emit(keyword ? { tab: "search", keyword } : { keyword: "" });
    }

    /** Backdrop of the search area: the first result's cover. */
    setCover(tex: Texture | null): void {
        if (tex === this.coverTex) return;
        this.coverTex = tex;
        this.drawCover();
        if (tex) {
            this.cover.alpha = 0;
            tween(this.cover, { alpha: 1 }, { duration: 600 });
        }
    }

    private drawCover(): void {
        const g = this.cover.clear();
        const y = TITLE_H + TABS_H;
        const h = this._h - y;
        if (!this.coverTex || h <= 0) return;
        fillCover(g, this.coverTex, 0, y, this._w, h, 0, { alignY: 0.35 });
        g.rect(0, y, this._w, h).fill(shadeGradient());
    }

    /** Height for `width` (filter rows wrap and some hide per tab). */
    preferredHeight(width: number): number {
        const inner = width - this.pad * 2;
        let h = TITLE_H + TABS_H + SEARCH_TOP_GAP + SEARCH_H + SEARCH_BOTTOM_GAP;
        h += this.status.tabs.measure(inner - LABEL_W) + FILTER_ROW_GAP;
        if (supportsGenreFilter(this.tab)) {
            h += this.genre.tabs.measure(inner - LABEL_W) + FILTER_ROW_GAP;
            h += this.lang.tabs.measure(inner - LABEL_W) + FILTER_ROW_GAP;
        } else {
            h += HINT_HEIGHT;
        }
        return h + BOTTOM_PADDING;
    }

    protected override onResize(w: number, h: number): void {
        const pad = this.pad;
        const inner = w - pad * 2;
        const bandHeight = TITLE_H + TABS_H;
        this.band
            .clear()
            .rect(0, 0, w, bandHeight)
            .fill(KangaColors.card)
            .rect(0, bandHeight - BAND_BORDER_WIDTH, w, BAND_BORDER_WIDTH)
            .fill(KangaColors.border);
        this.searchBackground
            .clear()
            .rect(0, bandHeight, w, h - bandHeight)
            .fill(KangaColors.background);
        this.titleIcon.position.set(pad + TITLE_ICON_X, TITLE_H / 2);
        this.titleText.position.set(pad + TITLE_TEXT_X, TITLE_H / 2);
        this.tabs.position.set(pad, TITLE_H);
        this.tabs.resize(inner, TABS_H);
        let y = TITLE_H + TABS_H + SEARCH_TOP_GAP;
        this.search.position.set(pad, y);
        this.search.resize(inner, SEARCH_H);
        y += SEARCH_H + SEARCH_BOTTOM_GAP;
        this.status.position.set(pad, y);
        y += this.status.layout(inner) + FILTER_ROW_GAP;
        const genres = supportsGenreFilter(this.tab);
        this.genre.visible = this.lang.visible = genres;
        this.hint.visible = !genres;
        if (genres) {
            this.genre.position.set(pad, y);
            y += this.genre.layout(inner) + FILTER_ROW_GAP;
            this.lang.position.set(pad, y);
            this.lang.layout(inner);
        } else {
            const filters = strings().listing.filters;
            this.hint.text = this.tab === "favourites" ? filters.favouritesHint : filters.genreHint;
            this.hint.position.set(pad + LABEL_W, y + 2);
        }
        this.drawCover();
    }
}
