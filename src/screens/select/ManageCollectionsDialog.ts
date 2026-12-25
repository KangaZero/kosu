import { Container, Graphics, Rectangle, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import type { BeatmapCollection } from "@/beatmap/collections";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { Action } from "@/input/bindings";
import { strings } from "@/localisation";
import { collections } from "@/storage/Collections";
import { Box } from "@/ui/Box";
import { IconButton } from "@/ui/Button";
import { icon } from "@/ui/icons";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { TextBox } from "@/ui/TextBox";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, KangaStatusColors } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";

const ITEM_H = 45;
/** Delete button width, as a fraction of the row height. */
const DELETE_BUTTON_WIDTH_RATIO = 0.75;
const BUTTON_W = ITEM_H * DELETE_BUTTON_WIDTH_RATIO;
const GAP = 6;
/** Trash icon size on the delete button (px). */
const TRASH_ICON_SIZE = 13;
/** How long the delete button's colour change on hover takes (ms). */
const HOVER_TINT_DURATION = 150;
/** Corner radius of the card, the delete button and the header/body seam, and the width of every outline (px). */
const CARD_RADIUS = 10;
const BORDER_WIDTH = 1;
/** Gap between the item count's right edge and the end of the name box (px). */
const COUNT_TEXT_RIGHT_INSET = 14;
/** Opacity (0–1) of the backdrop dimming the screen behind the card. */
const BACKDROP_ALPHA = 0.5;
/**
 * Card size: it prefers this fraction of the viewport, at least the
 * minimum width (less the margin on narrow screens) and at most the
 * maximum (px).
 */
const CARD_WIDTH_FRACTION = 0.5;
const MIN_CARD_WIDTH = 340;
const MAX_CARD_WIDTH = 640;
const VIEWPORT_MARGIN = 24;
const CARD_HEIGHT_FRACTION = 0.8;
const MAX_CARD_HEIGHT = 620;
/** Header width kept clear of the title, for the close button (px). */
const TITLE_RESERVED_WIDTH = 120;
/** Gap between the top of the list and the "no collections" text (px). */
const EMPTY_TEXT_TOP_GAP = 20;
/** Card scale at the start of the pop-in. */
const POP_IN_START_SCALE = 0.9;

export interface ManageCollectionsOptions {
    /**
     * Opened from a context menu's "New collection…": focus the new
     * collection box; these difficulties join the collection created.
     */
    addOnCreate?: { keys: string[]; label: string } | undefined;
}

/** lazer's DeleteButton as a kosu card: a trash icon in the danger colour, filling with it on hover. */
class DeleteButton extends UIComponent {
    private readonly bg = new Box({
        color: KangaColors.card,
        radius: CARD_RADIUS,
        border: { width: BORDER_WIDTH, color: KangaColors.border },
    });
    private readonly glyph: Text;

    constructor() {
        super();
        // Drawn white and tinted, so hover can tween the tint.
        this.glyph = icon("trash", TRASH_ICON_SIZE, Colors.white);
        this.glyph.tint = KangaStatusColors.danger;
        this.addChild(this.bg, this.glyph);
        this.makeInteractive({ sounds: "button" });
        this.resize(BUTTON_W, ITEM_H);
    }

    protected override onResize(width: number, height: number): void {
        this.bg.resize(width, height);
        this.glyph.position.set(width / 2, height / 2);
    }

    protected override onHoverChange(hovered: boolean): void {
        tweenTint(this.bg.g, hovered ? KangaStatusColors.danger : KangaColors.card, HOVER_TINT_DURATION);
        tweenTint(this.glyph, hovered ? KangaColors.background : KangaStatusColors.danger, HOVER_TINT_DURATION);
    }
}

/** One collection: its name in an editable box (rename in place), item count, delete. */
class CollectionRow extends UIComponent {
    readonly box: TextBox;
    private readonly countText: Text;
    readonly remove: DeleteButton | null;

    constructor(readonly collection: BeatmapCollection | null) {
        super();
        this.box = new TextBox({
            placeholder: collection ? "" : strings().songSelect.collections.newPlaceholder,
            color: KangaColors.card,
            alpha: 1,
            border: KangaColors.border,
            fontSize: 16,
            maxLength: 100,
        });
        this.countText = label("", { size: 11, weight: "600", color: KangaColors.muted });
        this.countText.anchor.set(1, ANCHOR_CENTRE);
        this.remove = collection ? new DeleteButton() : null;
        this.addChild(this.box, this.countText);
        if (this.remove) this.addChild(this.remove);
        if (collection) this.box.setValue(collection.name, false);
        this.eventMode = "passive";
        this.refresh();
    }

    refresh(): void {
        const collection = this.collection;
        this.countText.visible = !!collection;
        if (collection) {
            this.countText.text = strings().songSelect.collections.items(collection.items.length);
            if (!this.box.isFocused) this.box.setValue(collection.name, false);
        }
    }

    protected override onResize(w: number, h: number): void {
        const boxW = this.remove ? w - BUTTON_W - GAP : w;
        this.box.resize(boxW, h);
        this.countText.position.set(boxW - COUNT_TEXT_RIGHT_INSET, h / 2);
        this.remove?.position.set(w - BUTTON_W, 0);
    }
}

/**
 * osu!lazer's ManageCollectionsDialog: a centred bordered card listing
 * every collection as a rename-in-place text box with its item count
 * and a delete button, plus a "Create a new collection" box at the
 * bottom. Deleting a non-empty collection asks first.
 */
export class ManageCollectionsDialog extends Overlay {
    override readonly exclusive = false;
    private readonly card = new Container();
    private readonly cardBg = new Graphics();
    private readonly inner = new Graphics();
    private readonly title: Text;
    private readonly closeButton: IconButton;
    private readonly scroll = new ScrollContainer();
    private readonly newRow = new CollectionRow(null);
    private readonly emptyText: Text;
    private rows: CollectionRow[] = [];
    private cardW = 0;
    private cardH = 0;
    private pendingAdd: ManageCollectionsOptions["addOnCreate"] | null = null;

    constructor(game: Game) {
        super(game);
        this.backdropAlpha = BACKDROP_ALPHA;
        const text = strings().songSelect.collections;
        this.title = label(text.title, { size: 26, weight: "500", color: KangaColors.foreground });
        this.title.anchor.set(ANCHOR_CENTRE);
        this.closeButton = new IconButton("close", { size: 34, color: KangaColors.foreground });
        this.closeButton.onActivate = () => this.hide();
        this.emptyText = label(text.empty, {
            size: 14,
            weight: "500",
            color: KangaColors.muted,
        });
        this.emptyText.anchor.set(ANCHOR_CENTRE, 0);
        this.card.eventMode = "static";
        this.card.addChild(
            this.cardBg,
            this.inner,
            this.title,
            this.closeButton,
            this.scroll,
            this.emptyText,
            this.newRow
        );
        this.addChild(this.card);
        this.newRow.box.committed.add((v) => this.createFrom(v));
        const store = collections();
        this.disposer.add(
            store.changed.add(() => {
                if (this.visible) this.sync();
            })
        );
    }

    open(opts: ManageCollectionsOptions = {}): void {
        this.pendingAdd = opts.addOnCreate ?? null;
        this.newRow.box.setValue("", false);
        this.sync();
        this.show();
        if (this.pendingAdd) this.newRow.box.focus();
    }

    /** Rebuild rows to match the store (keeps rows, and their focus, where it can). */
    private sync(): void {
        const list = collections().all;
        const keep = new Map<BeatmapCollection["id"], CollectionRow>();
        for (const row of this.rows) if (row.collection) keep.set(row.collection.id, row);
        const next: CollectionRow[] = [];
        for (const c of list) {
            let row = keep.get(c.id);
            if (row && row.collection !== c) row = undefined;
            if (row) {
                keep.delete(c.id);
            } else {
                row = this.createRow(c);
            }
            row.refresh();
            next.push(row);
        }
        for (const r of keep.values()) r.destroy({ children: true });
        this.rows = next;
        this.layoutRows();
    }

    private createRow(c: BeatmapCollection): CollectionRow {
        const row = new CollectionRow(c);
        // lazer renames as you type; an emptied name snaps back on blur.
        row.box.changed.add((v) => {
            if (v.trim()) collections().rename(c.id, v);
        });
        row.box.focusChanged.add((f) => {
            if (!f) row.refresh();
        });
        row.box.committed.add(() => row.box.blur());
        if (row.remove) row.remove.onActivate = () => void this.deleteCollection(c);
        this.scroll.content.addChild(row);
        return row;
    }

    private async deleteCollection(collection: BeatmapCollection): Promise<void> {
        if (collection.items.length > 0) {
            const text = strings().songSelect;
            const confirmed = await this.game.dialog.confirm({
                title: text.collections.deleteTitle,
                text: text.collections.deleteText(collection.name, collection.items.length),
                confirmText: text.confirm.deleteIt,
                cancelText: text.confirm.keepIt,
                danger: true,
                icon: "trash",
            });
            if (!confirmed) return;
        }
        collections().remove(collection.id);
    }

    private createFrom(value: string): void {
        const pending = this.pendingAdd;
        const created = collections().create(value, pending?.keys ?? []);
        if (!created) return;
        this.newRow.box.setValue("", false);
        if (pending) {
            this.pendingAdd = null;
            this.game.notifications.success(strings().songSelect.collections.added(pending.label, created.name));
            this.hide();
            return;
        }
        // Keep typing more names, like lazer's always-present new entry.
        this.newRow.box.focus();
        const row = this.rows.find((candidate) => candidate.collection?.id === created.id);
        if (row) this.scroll.scrollIntoView(row.y, row.y + ITEM_H, 10);
    }

    private layoutRows(): void {
        const w = this.scroll.w;
        let y = 0;
        for (const r of this.rows) {
            r.position.set(0, y);
            r.resize(w, ITEM_H);
            y += ITEM_H + GAP;
        }
        this.scroll.contentHeight = Math.max(0, y - GAP);
        this.emptyText.visible = this.rows.length === 0;
    }

    protected layout(w: number, h: number): void {
        this.cardW = Math.round(
            Math.min(Math.max(w * CARD_WIDTH_FRACTION, Math.min(MIN_CARD_WIDTH, w - VIEWPORT_MARGIN)), MAX_CARD_WIDTH)
        );
        this.cardH = Math.round(Math.min(h * CARD_HEIGHT_FRACTION, MAX_CARD_HEIGHT));
        const cardWidth = this.cardW,
            cardHeight = this.cardH;
        this.card.pivot.set(cardWidth / 2, cardHeight / 2);
        this.card.position.set(w / 2, h / 2);
        this.card.hitArea = new Rectangle(0, 0, cardWidth, cardHeight);
        const headerH = 56;
        const borderInset = BORDER_WIDTH / 2;
        this.cardBg.clear().roundRect(0, 0, cardWidth, cardHeight, CARD_RADIUS).fill(KangaColors.card);
        // Body on the background colour, square along its seam with the header, then the outline over both.
        this.inner
            .clear()
            .roundRect(0, headerH, cardWidth, cardHeight - headerH, CARD_RADIUS)
            .fill(KangaColors.background)
            .rect(0, headerH, cardWidth, CARD_RADIUS)
            .fill(KangaColors.background)
            .rect(0, headerH, cardWidth, BORDER_WIDTH)
            .fill(KangaColors.border)
            .roundRect(
                borderInset,
                borderInset,
                cardWidth - BORDER_WIDTH,
                cardHeight - BORDER_WIDTH,
                CARD_RADIUS - borderInset
            )
            .stroke({ width: BORDER_WIDTH, color: KangaColors.border });
        this.title.position.set(cardWidth / 2, headerH / 2);
        fitText(this.title, cardWidth - TITLE_RESERVED_WIDTH, strings().songSelect.collections.title);
        this.closeButton.position.set(cardWidth - 10 - this.closeButton.w, (headerH - this.closeButton.h) / 2);
        const pad = 10;
        const listTop = headerH + pad;
        const newY = cardHeight - pad - ITEM_H;
        this.scroll.position.set(pad, listTop);
        this.scroll.resize(cardWidth - pad * 2, Math.max(0, newY - pad - listTop));
        this.emptyText.position.set(cardWidth / 2, listTop + EMPTY_TEXT_TOP_GAP);
        this.newRow.position.set(pad, newY);
        this.newRow.resize(cardWidth - pad * 2, ITEM_H);
        this.layoutRows();
    }

    protected popIn(): void {
        this.card.scale.set(POP_IN_START_SCALE);
        this.card.alpha = 0;
        tween(this.card, { scale: 1, alpha: 1 }, { duration: 400, ease: "OutQuint" });
    }

    protected async popOut(): Promise<void> {
        for (const r of [...this.rows, this.newRow]) r.box.blur();
        this.pendingAdd = null;
        await tween(this.card, { scale: 0.95, alpha: 0 }, { duration: 200, ease: "OutQuint" }).finished;
    }

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        if (super.onKey(e, action)) return true;
        // Modal: keep type-to-search and hotkeys from reaching song select.
        return true;
    }
}
