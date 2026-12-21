import { Graphics, Rectangle, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Bindable } from "@/core/Bindable";
import { formatNumber } from "@/core/format";
import { type Labelled, labelledValues } from "@/core/labelled";
import { clamp } from "@/core/math";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { EDGE_HIDE } from "@/screens/select/visuals";
import { SONG_SORTS, type SongSort } from "@/settings/Settings";
import { collections } from "@/storage/Collections";
import { Dropdown } from "@/ui/Dropdown";
import { TextBox } from "@/ui/TextBox";
import { label } from "@/ui/text";
import { KangaColors, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

export const FILTER_HEIGHT = 96;
/** Width until song select's first layout gives the real one (px). */
const INITIAL_WIDTH = 600;
/** Left padding in the full-width (narrow screen) layout and in the top-right corner layout (px). */
const FULL_WIDTH_LEFT_PADDING = 16;
const CORNER_LEFT_PADDING = 24;
/** Search box top and height (px). */
const SEARCH_TOP = 12;
const SEARCH_HEIGHT = 40;
/** Gap between the search box and the dropdown row below it (px). */
const CONTROLS_ROW_GAP = 10;
/** Height of the sort and collection dropdowns (px). */
const DROPDOWN_HEIGHT = 26;
/** Sort dropdown width: this fraction of the control's width, clamped (px). */
const SORT_WIDTH_FRACTION = 0.27;
const MIN_SORT_WIDTH = 110;
const MAX_SORT_WIDTH = 180;
/** Collection dropdown width limits (px). */
const MIN_COLLECTION_WIDTH = 80;
const MAX_COLLECTION_WIDTH = 220;
/**
 * Room the beatmap count keeps right of the collection dropdown (px): at
 * least this wide, plus a gap. Below the threshold width the dropdown
 * takes the room and the count hides.
 */
const MIN_COUNT_WIDTH = 90;
const COUNT_GAP = 12;
const COUNT_HIDE_THRESHOLD = 100;
/** Width of the panel's outline (px). */
const BORDER_WIDTH = 1;

/** lazer's ManageCollectionsFilterMenuItem: never selected, opens the dialog. */
const MANAGE_ITEM = "\u0000manage";

const SORT_ITEMS = labelledValues(SONG_SORTS, {
    title: "Title",
    artist: "Artist",
    creator: "Author",
    difficulty: "Difficulty",
    length: "Length",
    bpm: "BPM",
    dateAdded: "Date Added",
    lastPlayed: "Last Played",
});

/**
 * Song select's search box. Plain ←/→ change beatmap sets (like lazer,
 * the carousel keeps them) instead of moving the caret; modified arrows
 * still edit text.
 */
export class SearchTextBox extends TextBox {
    onArrow: ((dir: -1 | 1) => void) | null = null;

    override onSpecialKey(e: KeyboardEvent): boolean {
        const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey;
        if (plain && this.onArrow && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
            this.onArrow(e.key === "ArrowLeft" ? -1 : 1);
            return true;
        }
        return super.onSpecialKey(e);
    }
}

/**
 * lazer's FilterControl (top right of song select): search box, sort
 * dropdown bound to the setting, and how many beatmaps are shown.
 */
export class FilterControl extends UIComponent {
    readonly search: SearchTextBox;
    private readonly sort: Dropdown<SongSort>;
    /** lazer's CollectionDropdown: "All beatmaps", each collection, "Manage collections…". */
    private readonly collection: Dropdown<string>;
    private readonly collectionValue = new Bindable<string>("");
    /** Picked "Manage collections…" in the collection dropdown. */
    onManageCollections: (() => void) | null = null;
    private readonly bg = new Graphics();
    private readonly sortCaption: Text;
    private readonly count: Text;
    /**
     * Wide layout: pinned to the top-right corner, its top and right edges
     * past the screen edge so only the free bottom-left corner is rounded.
     * Narrow layout (below the wedge, edge to edge): a plain band.
     */
    private fullWidth = false;

    constructor(game: Game) {
        super();
        this.search = new SearchTextBox({
            placeholder: "type to search",
            icon: "search",
            color: KangaColors.background,
            alpha: 1,
            border: KangaColors.border,
            keepFocusOnCommit: true,
            maxLength: 200,
            fontSize: 17,
        });
        this.sort = new Dropdown(SORT_ITEMS, game.settings.songSort);
        const store = collections();
        this.collection = new Dropdown(this.collectionItems(), this.collectionValue);
        this.disposer.add(store.filter.bind((v) => (this.collectionValue.value = v), true));
        this.disposer.add(
            this.collectionValue.bind((v, prev) => {
                if (v === MANAGE_ITEM) {
                    // Roll back like lazer, then open the dialog.
                    this.collectionValue.value = prev === MANAGE_ITEM ? "" : prev;
                    this.onManageCollections?.();
                    return;
                }
                store.filter.value = v;
            })
        );
        this.disposer.add(store.changed.add(() => this.collection.setItems(this.collectionItems())));
        this.sortCaption = label("sort by", { size: 13, weight: "700", color: KangaColors.muted });
        this.sortCaption.anchor.set(0, ANCHOR_CENTRE);
        this.count = label("", { size: 13, weight: "600", color: KangaColors.muted });
        this.count.anchor.set(1, ANCHOR_CENTRE);
        this.addChild(this.bg, this.search, this.sortCaption, this.sort, this.collection, this.count);
        // Clicks on the backdrop shouldn't fall through to the carousel.
        this.eventMode = "static";
        this.resize(INITIAL_WIDTH, FILTER_HEIGHT);
    }

    /** Narrow screens: span the full width under the wedge instead of hanging from the top-right corner. */
    setFullWidth(v: boolean): void {
        if (v === this.fullWidth) return;
        this.fullWidth = v;
        this.relayout();
    }

    private collectionItems(): Labelled<string>[] {
        return [
            { value: "", label: "All beatmaps" },
            ...collections().all.map((c) => ({ value: c.id, label: c.name })),
            { value: MANAGE_ITEM, label: "Manage collections…" },
        ];
    }

    /** Close the sort/collection menus (they live in the popup layer, above every screen). */
    closeMenus(): void {
        this.sort.closeMenu();
        this.collection.closeMenu();
    }

    /** `shown`: difficulties currently listed; `filtered`: a query is active. */
    setCount(shown: number, filtered: boolean): void {
        this.count.text = `${formatNumber(shown)} ${filtered ? (shown === 1 ? "match" : "matches") : shown === 1 ? "beatmap" : "beatmaps"}`;
    }

    /**
     * Background panel with a 1 px border. The band runs past both screen
     * edges; the corner panel past the top and right ones (under the
     * toolbar), so only the bottom-left corner shows rounded.
     */
    private drawPanel(width: number, height: number): void {
        const inset = BORDER_WIDTH / 2;
        const left = this.fullWidth ? -EDGE_HIDE : inset;
        const top = this.fullWidth ? inset : -EDGE_HIDE;
        const right = width + EDGE_HIDE;
        const bottom = height - inset;
        const bottomLeftRadius = this.fullWidth ? 0 : Metrics.cornerRadius;
        this.bg
            .clear()
            .roundShape(
                [
                    { x: left, y: top, radius: 0 },
                    { x: right, y: top, radius: 0 },
                    { x: right, y: bottom, radius: 0 },
                    { x: left, y: bottom, radius: bottomLeftRadius },
                ],
                0
            )
            .fill(KangaColors.background)
            .stroke({ width: BORDER_WIDTH, color: KangaColors.border });
    }

    protected override onResize(width: number, height: number): void {
        this.drawPanel(width, height);
        this.hitArea = new Rectangle(0, 0, width, height);
        const left = this.fullWidth ? FULL_WIDTH_LEFT_PADDING : CORNER_LEFT_PADDING;
        const right = 20;
        this.search.position.set(left, SEARCH_TOP);
        this.search.resize(width - left - right, SEARCH_HEIGHT);
        const rowY = SEARCH_TOP + SEARCH_HEIGHT + CONTROLS_ROW_GAP + DROPDOWN_HEIGHT / 2;
        this.sortCaption.position.set(left + 2, rowY);
        this.sort.position.set(left + this.sortCaption.width + 10, rowY - DROPDOWN_HEIGHT / 2);
        this.sort.resize(clamp(width * SORT_WIDTH_FRACTION, MIN_SORT_WIDTH, MAX_SORT_WIDTH), DROPDOWN_HEIGHT);
        // Collection dropdown fills what the count leaves (lazer puts it beside sort/group).
        const collectionLeft = this.sort.x + this.sort.width + 10;
        let collectionWidth = Math.min(
            MAX_COLLECTION_WIDTH,
            width - right - Math.max(MIN_COUNT_WIDTH, this.count.width) - COUNT_GAP - collectionLeft
        );
        // Narrow: the filter matters more than the count.
        this.count.visible = collectionWidth >= COUNT_HIDE_THRESHOLD;
        if (!this.count.visible) collectionWidth = Math.min(MAX_COLLECTION_WIDTH, width - right - collectionLeft);
        this.collection.position.set(collectionLeft, rowY - DROPDOWN_HEIGHT / 2);
        this.collection.resize(Math.max(MIN_COLLECTION_WIDTH, collectionWidth), DROPDOWN_HEIGHT);
        this.count.position.set(width - right, rowY);
    }
}
