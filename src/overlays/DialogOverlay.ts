import { Container, Graphics } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { Action } from "@/input/bindings";
import { Box, drawRoundedRect } from "@/ui/Box";
import { Button } from "@/ui/Button";
import { brandGradient } from "@/ui/brandGradient";
import { type IconName, icon } from "@/ui/icons";
import { Triangles } from "@/ui/Triangles";
import { label, textStyle } from "@/ui/text";
import { KangaColors, KangaMetrics } from "@/ui/theme";

export interface ConfirmOptions {
    title: string;
    text: string;
    confirmText: string;
    cancelText?: string;
    danger?: boolean;
    icon?: IconName;
}

/** Card width, px. */
const WIDTH = 440;
/** Backdrop dimming behind the card, 0–1 alpha. */
const BACKDROP_ALPHA = 0.6;
/** Card corner radius, px. */
const CARD_RADIUS = 10;
/** Gap between the icon ring and the title, px. */
const RING_TITLE_GAP = 18;
/** Icon size inside the header ring, px. */
const GLYPH_SIZE = 26;
/** Footer buttons: inset from the card's sides and footer edges, height, and gap between them, px. */
const BUTTON_INSET = 16;
const BUTTON_HEIGHT = 46;
const BUTTON_GAP = 8;
/** Card scale the pop-in grows from and the pop-out shrinks to. */
const COLLAPSED_SCALE = 0.7;

/**
 * A centred card (after osu!lazer's PopupDialog): a dark header with
 * drifting hexagons, a gradient top edge and an icon in a gradient ring,
 * over stacked full-width buttons. Enter confirms, except on a dangerous
 * confirm, where it takes the safe action (cancel): destroying something
 * needs a deliberate click. Esc / clicking outside cancels. Calls are queued.
 */
export class DialogOverlay extends Overlay {
    protected override readonly popInSample = "UI/dialog-pop-in";
    protected override readonly popOutSample = "UI/dialog-pop-out";
    override readonly exclusive = false;
    private readonly card = new Container();
    private queue: Promise<unknown> = Promise.resolve();
    private resolver: ((v: boolean) => void) | null = null;
    private viewW = 0;
    private viewH = 0;

    constructor(game: Game) {
        super(game);
        this.backdropAlpha = BACKDROP_ALPHA;
        this.card.eventMode = "static";
        this.addChild(this.card);
        this.state.bind((open) => {
            if (!open) this.settle(false);
        });
    }

    confirm(opts: ConfirmOptions): Promise<boolean> {
        const run = this.queue.then(() => this.present(opts));
        this.queue = run.catch(() => false);
        return run;
    }

    private present(opts: ConfirmOptions): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            this.resolver = resolve;
            this.build(opts);
            this.show();
        });
    }

    private settle(v: boolean): void {
        const r = this.resolver;
        if (!r) return;
        this.resolver = null;
        r(v);
        if (this.state.value) this.hide();
    }

    private danger = false;

    private build(o: ConfirmOptions): void {
        this.danger = !!o.danger;
        for (const c of this.card.removeChildren()) c.destroy({ children: true });
        const accent = o.danger ? KangaColors.strokeTo : KangaColors.strokeFrom;
        const pad = 28;
        const titleText = label(o.title, { size: 22, weight: "700", align: "center", wrap: WIDTH - pad * 2 });
        const body = label(o.text, {
            size: 14,
            weight: "500",
            color: KangaColors.foreground,
            align: "center",
            wrap: WIDTH - pad * 2,
            lineHeight: 20,
        });
        titleText.anchor.set(ANCHOR_CENTRE, 0);
        body.anchor.set(ANCHOR_CENTRE, 0);
        const ringR = 34;
        const headerH = pad + ringR * 2 + RING_TITLE_GAP + titleText.height + 10 + body.height + pad;

        // The edge shows above the card, which starts accentEdgeHeight lower with the same rounded top, so the edge tapers around the corners (as in Button).
        const edge = drawRoundedRect(new Graphics(), 0, 0, WIDTH, headerH, CARD_RADIUS, "top").fill(
            o.danger ? KangaColors.strokeTo : brandGradient("horizontal")
        );
        const cardHeight = headerH - KangaMetrics.accentEdgeHeight;
        const header = new Box({ color: KangaColors.card, radius: CARD_RADIUS, corners: "top" }, WIDTH, cardHeight);
        header.y = KangaMetrics.accentEdgeHeight;
        const hexagons = new Triangles(this.game.skin.tex("hexagonOutline"), {
            colorLight: KangaColors.strokeFrom,
            colorDark: KangaColors.strokeTo,
            maskRadius: CARD_RADIUS,
            velocity: 0.5,
            density: 1.2,
            alpha: KangaMetrics.driftAlpha,
        });
        hexagons.resize(WIDTH, cardHeight);
        hexagons.y = KangaMetrics.accentEdgeHeight;
        const ring = new Graphics().circle(0, 0, ringR).stroke({ width: 4, fill: brandGradient("diagonal") });
        ring.position.set(WIDTH / 2, pad + ringR);
        const glyph = icon(o.icon ?? (o.danger ? "warning" : "question"), GLYPH_SIZE, accent);
        glyph.position.copyFrom(ring.position);
        titleText.position.set(WIDTH / 2, pad + ringR * 2 + RING_TITLE_GAP);
        body.position.set(WIDTH / 2, titleText.y + titleText.height + 10);
        this.card.addChild(edge, header, hexagons, ring, glyph, titleText, body);

        const footer = new Box({ color: KangaColors.background, radius: CARD_RADIUS, corners: "bottom" });
        this.card.addChild(footer);
        let y = headerH + BUTTON_INSET;
        const confirm = new Button(o.confirmText, {
            color: accent,
            width: WIDTH - BUTTON_INSET * 2,
            height: BUTTON_HEIGHT,
            driftTexture: this.game.skin.tex("hexagonOutline"),
            fontSize: 16,
            selectSample: o.danger ? "UI/dialog-dangerous-select" : "UI/dialog-ok-select",
        });
        confirm.position.set(BUTTON_INSET, y);
        confirm.onActivate = () => this.settle(true);
        y += BUTTON_HEIGHT + BUTTON_GAP;
        const cancel = new Button(o.cancelText ?? "Cancel", {
            color: KangaColors.border,
            width: WIDTH - BUTTON_INSET * 2,
            height: BUTTON_HEIGHT,
            fontSize: 16,
            selectSample: "UI/dialog-cancel-select",
        });
        cancel.position.set(BUTTON_INSET, y);
        cancel.onActivate = () => this.settle(false);
        y += BUTTON_HEIGHT + BUTTON_INSET;
        footer.position.set(0, headerH);
        footer.resize(WIDTH, y - headerH);
        this.card.addChild(confirm, cancel);
        this.card.pivot.set(WIDTH / 2, y / 2);
        this.place();
        // Keep text crisp-wrapped even if styles were cached at other widths.
        body.style = textStyle({
            size: 14,
            weight: "500",
            color: KangaColors.foreground,
            align: "center",
            wrap: WIDTH - pad * 2,
            lineHeight: 20,
        });
    }

    private place(): void {
        this.card.position.set(this.viewW / 2, this.viewH / 2);
    }

    protected popIn(): void {
        this.card.scale.set(COLLAPSED_SCALE);
        this.card.alpha = 0;
        tween(this.card, { scale: 1, alpha: 1 }, { duration: 600, ease: "OutElastic" });
    }

    protected async popOut(): Promise<void> {
        await tween(this.card, { scale: COLLAPSED_SCALE, alpha: 0 }, { duration: 200, ease: "InQuad" }).finished;
    }

    protected layout(w: number, h: number): void {
        this.viewW = w;
        this.viewH = h;
        this.place();
    }

    override onKey(_e: KeyboardEvent, action: Action | null): boolean {
        if (action === "select" && !this.danger) {
            this.game.uiSounds.play("UI/dialog-ok-select");
            this.settle(true);
            return true;
        }
        // Back, or Enter on a dangerous confirm: the safe action.
        if (action === "back" || action === "select") {
            this.game.uiSounds.play("UI/dialog-cancel-select");
            this.settle(false);
            return true;
        }
        // Modal: swallow everything else so screens behind don't react.
        return true;
    }
}
