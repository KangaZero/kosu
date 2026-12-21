import { Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Bindable } from "@/core/Bindable";
import { formatNumber } from "@/core/format";
import { type Labelled, labelledValues } from "@/core/labelled";
import { clamp } from "@/core/math";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { EDGE_HIDE, WEDGE_RADIUS } from "@/screens/select/visuals";
import { SONG_SORTS, type SongSort } from "@/settings/Settings";
import { collections } from "@/storage/Collections";
import { Dropdown } from "@/ui/Dropdown";
import { TextBox } from "@/ui/TextBox";
import { label } from "@/ui/text";
import { Colors, SHEAR } from "@/ui/theme";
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
     * Wide layout: pinned to the top-right corner, leaning left edge with
     * the global SHEAR (parallel to the info wedge's right edge) and only
     * the free bottom-left corner rounded. Narrow layout (below the
     * wedge, edge to edge): a plain band.
     */
    private fullWidth = false;

    constructor(game: Game) {
        super();
        this.search = new SearchTextBox({
            placeholder: "type to search",
            icon: "search",
            color: Colors.black,
            alpha: 0.55,
            keepFocusOnCommit: true,
            maxLength: 200,
            fontSize: 17,
        });
        this.sort = new Dropdown(SORT_ITEMS, game.settings.songSort, Colors.blue, { shear: SHEAR });
        const store = collections();
        this.collection = new Dropdown(this.collectionItems(), this.collectionValue, Colors.blue, { shear: SHEAR });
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
        this.sortCaption = label("sort by", { size: 13, weight: "700", color: Colors.blueLight });
        this.sortCaption.anchor.set(0, ANCHOR_CENTRE);
        this.count = label("", { size: 13, weight: "600", color: Colors.grayC });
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

    protected override onResize(w: number, h: number): void {
        const skew = this.fullWidth ? 0 : h * SHEAR;
        const g = this.bg.clear();
        if (this.fullWidth) {
            g.rect(-EDGE_HIDE, 0, w + EDGE_HIDE * 2, h);
        } else {
            g.roundShape(
                [
                    { x: skew + EDGE_HIDE * SHEAR, y: -EDGE_HIDE, radius: 0 },
                    { x: w + EDGE_HIDE, y: -EDGE_HIDE, radius: 0 },
                    { x: w + EDGE_HIDE, y: h, radius: 0 },
                    { x: 0, y: h, radius: WEDGE_RADIUS },
                ],
                0
            );
        }
        g.fill({ color: Colors.black, alpha: 0.6 });
        this.hitArea = { contains: (x: number, y: number) => y >= 0 && y <= h && x >= skew * (1 - y / h) && x <= w };
        const left = this.fullWidth ? FULL_WIDTH_LEFT_PADDING : CORNER_LEFT_PADDING;
        const right = 20;
        this.search.position.set(left, SEARCH_TOP);
        this.search.resize(w - left - right, SEARCH_HEIGHT);
        const rowY = SEARCH_TOP + SEARCH_HEIGHT + CONTROLS_ROW_GAP + DROPDOWN_HEIGHT / 2;
        this.sortCaption.position.set(left + 2, rowY);
        this.sort.position.set(left + this.sortCaption.width + 10, rowY - DROPDOWN_HEIGHT / 2);
        this.sort.resize(clamp(w * SORT_WIDTH_FRACTION, MIN_SORT_WIDTH, MAX_SORT_WIDTH), DROPDOWN_HEIGHT);
        // Collection dropdown fills what the count leaves (lazer puts it beside sort/group).
        const colX = this.sort.x + this.sort.w + 10;
        let colW = Math.min(
            MAX_COLLECTION_WIDTH,
            w - right - Math.max(MIN_COUNT_WIDTH, this.count.width) - COUNT_GAP - colX
        );
        // Narrow: the filter matters more than the count.
        this.count.visible = colW >= COUNT_HIDE_THRESHOLD;
        if (!this.count.visible) colW = Math.min(MAX_COLLECTION_WIDTH, w - right - colX);
        this.collection.position.set(colX, rowY - DROPDOWN_HEIGHT / 2);
        this.collection.resize(Math.max(MIN_COLLECTION_WIDTH, colW), DROPDOWN_HEIGHT);
        this.count.position.set(w - right, rowY);
    }
}
