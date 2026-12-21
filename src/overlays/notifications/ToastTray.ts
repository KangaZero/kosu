import { Container, Graphics, type Text } from "pixi.js";
import { Disposer } from "@/core/Signal";
import { tween } from "@/core/Tweener";
import { drawStatusTile, notificationColor, progressFill } from "@/overlays/notifications/NotificationItem";
import type { Notification, NotificationManager } from "@/overlays/notifications/Notifications";
import { AccentCard } from "@/ui/AccentCard";
import { icon } from "@/ui/icons";
import { label } from "@/ui/text";
import { Colors, KangaColors, KangaMetrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiSounds } from "@/ui/UIContext";

const WIDTH = 320;
const GAP = 8;
/** Size (px) of the kind icon on the tile. */
const GLYPH_SIZE = 18;
/** Horizontal space (px) a toast's body text can't use: the icon tile and gaps on its left, padding on its right. */
const BODY_WRAP_INSET = 70;
/** How long (ms) a finished progress toast stays: after it fails, and after it completes or is cancelled. */
const FAILED_LINGER_DURATION = 6000;
const FINISHED_LINGER_DURATION = 3500;
/** Minimum toast height (px). */
const MIN_HEIGHT = 56;
/** Vertical padding (px) around the body text, top and bottom together. */
const BODY_VERTICAL_PADDING = 22;
/** Extra height (px) a progress toast adds for its bar; the body moves up by half of it. */
const PROGRESS_BAR_ALLOWANCE = 6;
/** Width and corner radius (px) of the coloured icon tile on the left. */
const TILE_WIDTH = 48;
const TILE_CORNER_RADIUS = 6;
/** Progress bar thickness (px); also the minimum length of its filled part. */
const BAR_HEIGHT = 4;
/** Gap (px) between the progress bar and the toast's right edge. */
const BAR_RIGHT_MARGIN = 12;
/** Period (ms) of one sweep of the indeterminate progress segment. */
const INDETERMINATE_CYCLE_DURATION = 1200;
/** Smoothing period (ms) when a toast slides to its restacked y: each frame closes dt / this of the gap. */
const RESTACK_SMOOTHING_PERIOD = 80;
/** Extra distance (px) past the toast's width that it slides right when entering and leaving. */
const HIDE_OVERSHOOT = 40;
/** Toast x (px) while hidden off the right edge. */
const HIDDEN_X = WIDTH + HIDE_OVERSHOOT;
/** Most toasts shown at once; older finished ones close to make room. */
const MAX_VISIBLE_TOASTS = 4;

/** One toast card: icon tile, text, optional progress bar. */
class Toast extends UIComponent {
    private readonly bg: AccentCard;
    private readonly tile = new Graphics();
    private readonly glyph: Text;
    private readonly body: Text;
    private readonly bar = new Graphics();
    private lifetime = 0;
    private expiresAt = Infinity;
    closing = false;
    targetY = 0;
    /** Owner callback: the height changed (text or state), so restack. */
    onHeightChange: (() => void) | null = null;

    constructor(
        readonly n: Notification,
        private readonly manager: NotificationManager,
        private readonly onClose: (t: Toast) => void
    ) {
        super();
        this.bg = new AccentCard(notificationColor(n), TILE_CORNER_RADIUS);
        this.glyph = icon(n.icon, GLYPH_SIZE, Colors.white);
        this.body = label("", {
            size: 13,
            weight: "500",
            color: KangaColors.foreground,
            wrap: WIDTH - BODY_WRAP_INSET,
            lineHeight: 17,
        });
        this.addChild(this.bg, this.tile, this.glyph, this.body, this.bar);
        this.makeInteractive({ sounds: false });
        this.disposer.add(n.text.bind(() => this.layout(), true));
        this.disposer.add(n.progress.bind(() => this.drawBar()));
        this.disposer.add(
            n.state.bind((s) => {
                this.layout();
                if (s !== "active")
                    this.expiresAt =
                        this.lifetime + (s === "failed" ? FAILED_LINGER_DURATION : FINISHED_LINGER_DURATION);
            })
        );
        this.disposer.add(n.dismissed.add(() => this.close()));
        if (n.state.value !== "active") this.expiresAt = n.duration;
        this.onFrame((dt) => this.tick(dt));
    }

    private layout(): void {
        // A task's title ("Downloading") only describes it while it runs.
        const titled = this.n.title && (this.n.kind !== "progress" || this.n.state.value === "active");
        const title = titled ? `${this.n.title}\n` : "";
        this.body.text = title + this.n.text.value;
        const h = Math.max(
            MIN_HEIGHT,
            this.body.height + BODY_VERTICAL_PADDING + (this.n.kind === "progress" ? PROGRESS_BAR_ALLOWANCE : 0)
        );
        const changed = h !== this._h;
        this.resize(WIDTH, h);
        if (changed) this.onHeightChange?.();
    }

    protected override onResize(w: number, h: number): void {
        this.bg.resize(w, h);
        const statusColor = notificationColor(this.n);
        this.bg.accent = statusColor;
        this.glyph.tint = statusColor;
        // The tile fills the card's left end under the accent strip, rounded like the card on that side.
        const edgeHeight = KangaMetrics.accentEdgeHeight;
        drawStatusTile(
            this.tile.clear(),
            { x: 0, y: edgeHeight, width: TILE_WIDTH, height: h - edgeHeight },
            TILE_CORNER_RADIUS,
            statusColor,
            "left"
        );
        this.glyph.position.set(TILE_WIDTH / 2, (h + edgeHeight) / 2);
        this.body.position.set(
            60,
            (h - this.body.height) / 2 - (this.n.kind === "progress" ? PROGRESS_BAR_ALLOWANCE / 2 : 0)
        );
        this.drawBar();
    }

    private drawBar(): void {
        this.bar.clear();
        if (this.n.kind !== "progress") return;
        const p = this.n.progress.value;
        const w = WIDTH - 60 - BAR_RIGHT_MARGIN;
        const y = this._h - 10;
        this.bar.roundRect(60, y, w, BAR_HEIGHT, 2).fill(KangaColors.border);
        const fill = progressFill();
        if (Number.isFinite(p)) {
            this.bar.roundRect(60, y, Math.max(BAR_HEIGHT, w * Math.min(1, p)), BAR_HEIGHT, 2).fill(fill);
        } else {
            // Indeterminate: a sliding segment.
            const t = (this.lifetime % INDETERMINATE_CYCLE_DURATION) / INDETERMINATE_CYCLE_DURATION;
            const sx = 60 + t * (w + 60) - 60;
            const x0 = Math.max(60, sx),
                x1 = Math.min(60 + w, sx + 60);
            if (x1 > x0) this.bar.roundRect(x0, y, x1 - x0, BAR_HEIGHT, 2).fill(fill);
        }
    }

    private tick(dt: number): void {
        this.lifetime += dt;
        if (this.n.kind === "progress" && !Number.isFinite(this.n.progress.value) && this.n.state.value === "active")
            this.drawBar();
        if (!this.hovered && this.lifetime > this.expiresAt) this.close();
        this.y += (this.targetY - this.y) * Math.min(1, dt / RESTACK_SMOOTHING_PERIOD);
    }

    protected override onClick(): void {
        this.n.onClick?.();
        this.manager.markRead(this.n);
        this.close();
    }

    close(): void {
        if (this.closing) return;
        this.closing = true;
        tween(this, { x: HIDDEN_X, alpha: 0 }, { duration: 300, ease: "InQuad" }).finished.then(() => {
            this.onClose(this);
            this.destroy();
        });
    }
}

/** Stack of toasts at the top-right, under the toolbar. */
export class ToastTray extends Container {
    private readonly toasts: Toast[] = [];
    topOffset = 48;
    /** True while toasts must stay hidden (gameplay, like lazer); they still land in the panel. */
    suppressed: () => boolean = () => false;
    private viewportW = 0;

    private readonly disposer = new Disposer();

    constructor(private readonly manager: NotificationManager) {
        super();
        this.disposer.add(
            manager.posted.add((n) => {
                // With the panel open, notifications go straight into it.
                if (n.silent || manager.panelOpen.value || this.suppressed()) return;
                this.add(n);
            })
        );
        this.disposer.add(
            manager.panelOpen.bind((open) => {
                if (open) for (const t of this.toasts) t.close();
            })
        );
    }

    override destroy(options?: Parameters<Container["destroy"]>[0]): void {
        this.disposer.dispose();
        super.destroy(options);
    }

    private add(n: Notification): void {
        if (n.kind === "error") uiSounds()?.error();
        else uiSounds()?.notify();
        const t = new Toast(n, this.manager, (x) => this.removeToast(x));
        t.onHeightChange = () => this.restack(false);
        t.x = HIDDEN_X;
        t.alpha = 0;
        this.toasts.unshift(t);
        this.addChild(t);
        tween(t, { x: 0, alpha: 1 }, { duration: 500, ease: "OutQuint" });
        while (this.toasts.filter((x) => !x.closing).length > MAX_VISIBLE_TOASTS) {
            const victim = [...this.toasts].reverse().find((x) => !x.closing && x.n.state.value !== "active");
            if (!victim) break;
            victim.close();
        }
        this.restack(true);
    }

    private removeToast(t: Toast): void {
        const i = this.toasts.indexOf(t);
        if (i !== -1) this.toasts.splice(i, 1);
        this.restack(false);
    }

    private restack(snapNew: boolean): void {
        let y = 0;
        for (const t of this.toasts) {
            if (snapNew && t === this.toasts[0]) t.y = y;
            t.targetY = y;
            if (!t.closing) y += t.h + GAP;
        }
    }

    layout(width: number): void {
        this.viewportW = width;
        this.position.set(this.viewportW - WIDTH - 10, this.topOffset);
    }
}
