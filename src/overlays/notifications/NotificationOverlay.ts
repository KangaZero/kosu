import { type BitmapText, Container, Graphics, Rectangle, Sprite, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { NotificationItem } from "@/overlays/notifications/NotificationItem";
import type { Notification } from "@/overlays/notifications/Notifications";
import { icon } from "@/ui/icons";
import { onPointerDownOutside } from "@/ui/outsideClick";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { counterText, label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";

const WIDTH = 320;
const PAD = 10;
const ITEM_GAP = 6;

/** Extra width (px) added to a text action's label for its hit area. */
const TEXT_ACTION_PADDING = 8;
/** Height (px) of a text action ("clear all"). */
const TEXT_ACTION_HEIGHT = 22;
/** Duration (ms) of a text action's hover tint. */
const HOVER_TINT_DURATION = 150;
/** Section header layout (px): title top, gap from title to count, count top. */
const HEADER_TITLE_TOP = 4;
const HEADER_COUNT_GAP = 8;
const HEADER_COUNT_TOP = 5;
/** Vertical space (px) from a section header's top to its first entry. */
const HEADER_SPACING = 32;
/** Gap (px) after a section's last entry. */
const SECTION_GAP = 14;
/** Opacity (0–1) of the shadow cast to the left of the panel. */
const SHADOW_ALPHA = 0.35;
/** Width (px) of the panel's border along its left edge. */
const PANEL_BORDER_WIDTH = 1;
/** Size (px) of the bell icon in the empty state. */
const EMPTY_ICON_SIZE = 30;
/** Top offset (px) of the "no notifications" caption, below the bell. */
const EMPTY_CAPTION_TOP = 28;
/** Scrollable content height (px) while only the empty state shows. */
const EMPTY_CONTENT_HEIGHT = 120;
/** Fade-in duration (ms) of an entry posted while the panel is open. */
const ITEM_FADE_IN_DURATION = 300;
/** Extra distance (px) past the panel's width that it slides when hidden. */
const HIDE_OVERSHOOT = 20;
/** Panel pivot x (px) while hidden off the right edge. */
const HIDDEN_PIVOT_X = -WIDTH - HIDE_OVERSHOOT;

/** Small text action at the right of a section header ("clear all"). */
class TextAction extends UIComponent {
    private readonly text: Text;

    constructor(caption: string) {
        super();
        this.text = label(caption, { size: 12, weight: "700" });
        this.text.tint = KangaColors.muted;
        this.addChild(this.text);
        this.makeInteractive();
        this.resize(this.text.width + TEXT_ACTION_PADDING, TEXT_ACTION_HEIGHT);
        this.cursor = "pointer";
    }

    protected override onResize(w: number, h: number): void {
        this.text.position.set(w - this.text.width, (h - this.text.height) / 2);
    }

    protected override onHoverChange(hovered: boolean): void {
        tweenTint(this.text, hovered ? KangaColors.foreground : KangaColors.muted, HOVER_TINT_DURATION);
    }
}

/** lazer's NotificationSection header: TITLE, count, action. */
class SectionHeader extends Container {
    private readonly title: Text;
    private readonly count: BitmapText;
    readonly action: TextAction;

    constructor(title: string, actionText: string) {
        super();
        this.title = label(title.toUpperCase(), { size: 13, weight: "800", letterSpacing: 1 });
        this.count = counterText("0", { size: 13, color: KangaColors.strokeFrom });
        this.action = new TextAction(actionText);
        this.addChild(this.title, this.count, this.action);
    }

    set n(v: number) {
        this.count.text = String(v);
    }

    layout(w: number): void {
        this.title.position.set(0, HEADER_TITLE_TOP);
        this.count.position.set(this.title.width + HEADER_COUNT_GAP, HEADER_COUNT_TOP);
        this.action.position.set(w - this.action.w, 0);
    }
}

/**
 * osu!lazer's notification panel: a column on the right under the
 * toolbar with "running tasks" (progress bars, cancel) above the
 * finished notifications. Opening it marks everything read; it doesn't
 * dim the screen and closes on Esc or a click anywhere else.
 */
export class NotificationOverlay extends Overlay {
    override readonly exclusive = false;
    protected override readonly modal = false;
    private readonly panel = new Container();
    private readonly bg = new Graphics();
    private readonly edge: Sprite;
    private readonly scroll = new ScrollContainer();
    private readonly runningHeader: SectionHeader;
    private readonly doneHeader: SectionHeader;
    private readonly empty = new Container();
    private readonly items = new Map<Notification, NotificationItem>();
    private layoutQueued = true;
    private outsideOff: (() => void) | null = null;

    constructor(game: Game) {
        super(game);
        const text = strings().app.notifications;
        this.runningHeader = new SectionHeader(text.runningTasks, text.cancelAll);
        this.doneHeader = new SectionHeader(text.title, text.clearAll);
        this.edge = new Sprite(game.skin.tex("fadeRight"));
        this.edge.tint = Colors.black;
        this.edge.alpha = SHADOW_ALPHA;
        this.panel.addChild(this.edge, this.bg, this.scroll);
        this.panel.eventMode = "static";
        this.addChild(this.panel);

        const bell = icon("bell", EMPTY_ICON_SIZE, KangaColors.muted);
        const caption = label(text.empty, { size: 14, weight: "600", color: KangaColors.muted });
        bell.position.set(WIDTH / 2, 0);
        caption.anchor.set(ANCHOR_CENTRE, 0);
        caption.position.set(WIDTH / 2, EMPTY_CAPTION_TOP);
        this.empty.addChild(bell, caption);
        this.scroll.content.addChild(this.runningHeader, this.doneHeader, this.empty);
        this.runningHeader.action.onActivate = () => game.notifications.cancelAll();
        this.doneHeader.action.onActivate = () => game.notifications.clearCompleted();

        const m = game.notifications;
        for (const n of m.list) this.add(n);
        this.disposer.add(m.posted.add((n) => this.add(n)));
        this.disposer.add(m.removed.add((n) => this.remove(n)));

        this.state.bind((open) => {
            m.panelOpen.value = open;
            this.outsideOff?.();
            this.outsideOff = null;
            if (!open) return;
            m.markAllRead();
            for (const item of this.items.values()) item.updateTime();
            this.outsideOff = onPointerDownOutside(
                game.app.canvas,
                () => [this.panel, game.toolbar.notificationButton],
                () => this.hide()
            );
        });
    }

    private add(n: Notification): void {
        if (this.items.has(n)) return;
        const item = new NotificationItem(n, this.game.notifications, WIDTH - PAD * 2);
        item.onLayoutChange = () => (this.layoutQueued = true);
        this.items.set(n, item);
        this.scroll.content.addChild(item);
        this.layoutQueued = true;
        if (this.isOpen) {
            item.alpha = 0;
            item.fadeIn(ITEM_FADE_IN_DURATION);
        }
    }

    private remove(n: Notification): void {
        const item = this.items.get(n);
        if (!item) return;
        this.items.delete(n);
        item.destroy();
        this.layoutQueued = true;
    }

    private layoutList(): void {
        const list = this.game.notifications.list;
        // The items shown, in list order, split by whether their task is still running.
        const itemsWhere = (running: boolean): NotificationItem[] =>
            list.flatMap((notification) => {
                const item = this.items.get(notification);
                return item?.running === running ? [item] : [];
            });
        const running = itemsWhere(true);
        const done = itemsWhere(false);
        let y = 12;
        const section = (header: SectionHeader, entries: NotificationItem[]) => {
            header.visible = entries.length > 0;
            if (!entries.length) return;
            header.n = entries.length;
            header.layout(WIDTH - PAD * 2);
            header.position.set(PAD, y);
            y += HEADER_SPACING;
            for (const item of entries) {
                item.position.set(PAD, y);
                y += item.h + ITEM_GAP;
            }
            y += SECTION_GAP;
        };
        section(this.runningHeader, running);
        section(this.doneHeader, done);
        this.empty.visible = !running.length && !done.length;
        this.empty.position.set(0, 60);
        this.scroll.contentHeight = this.empty.visible ? EMPTY_CONTENT_HEIGHT : y;
    }

    override update(dt: number): void {
        if (this.layoutQueued) {
            this.layoutQueued = false;
            this.layoutList();
        }
        for (const item of this.items.values())
            if (item.y + item.h >= this.scroll.scrollY && item.y <= this.scroll.scrollY + this.scroll.h) item.tick(dt);
    }

    protected popIn(): void {
        this.relayout();
        this.layoutList();
        this.panel.pivot.x = HIDDEN_PIVOT_X;
        tween(this.panel, { pivotX: 0 }, { duration: 600, ease: "OutQuint" });
    }

    protected async popOut(): Promise<void> {
        await tween(this.panel, { pivotX: HIDDEN_PIVOT_X }, { duration: 400, ease: "OutQuint" }).finished;
    }

    protected layout(w: number, h: number): void {
        const top = this.game.toolbarOffset;
        const ph = Math.max(0, h - top);
        this.panel.position.set(w - WIDTH, top);
        this.panel.hitArea = new Rectangle(0, 0, WIDTH, ph);
        this.bg
            .clear()
            .rect(0, 0, WIDTH, ph)
            .fill(KangaColors.background)
            // The card-rail border along the edge facing the screen.
            .rect(0, 0, PANEL_BORDER_WIDTH, ph)
            .fill(KangaColors.border);
        // Soft shadow cast to the left.
        this.edge.scale.set(-24 / this.edge.texture.width, ph / this.edge.texture.height);
        this.edge.position.set(0, 0);
        this.scroll.resize(WIDTH, ph);
        this.layoutQueued = true;
    }
}
