import { Container, Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { Action } from "@/input/bindings";
import { Box, drawRoundedRect } from "@/ui/Box";
import { Button } from "@/ui/Button";
import { brandGradient } from "@/ui/brandGradient";
import { type IconName, icon } from "@/ui/icons";
import { TextBox } from "@/ui/TextBox";
import { Triangles } from "@/ui/Triangles";
import { label, textStyle } from "@/ui/text";
import { KangaColors, KangaMetrics, KangaStatusColors } from "@/ui/theme";

export interface ConfirmOptions {
    title: string;
    text: string;
    confirmText: string;
    cancelText?: string;
    danger?: boolean;
    icon?: IconName;
}

/** A dialog that asks for one line of text (a name, say) before it confirms. */
export interface PromptOptions extends Omit<ConfirmOptions, "danger"> {
    initial: string;
    placeholder: string;
    maxLength: number;
    /** Checked as the player types: the problem to show, or null when the value may be submitted. */
    validate: (raw: string) => string | null;
    /** Runs on confirm: resolves the problem to show (the card stays open), or null when it is done. */
    submit: (raw: string) => Promise<string | null>;
}

/** The text field of an open prompt. */
interface PromptField {
    readonly box: TextBox;
    readonly hint: Text;
    readonly confirm: Button;
    readonly options: PromptOptions;
    busy: boolean;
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
/** Prompt text field height, the gap above it, and the gap to its hint line, px. */
const FIELD_HEIGHT = 40;
const FIELD_TOP_GAP = 16;
const FIELD_HINT_GAP = 6;
const FIELD_HINT_SIZE = 13;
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

    confirm(options: ConfirmOptions): Promise<boolean> {
        const run = this.queue.then(() => this.present(options, null));
        this.queue = run.catch(() => false);
        return run;
    }

    /** Ask for a line of text; resolves true once `submit` accepted it, false when cancelled. */
    prompt(options: PromptOptions): Promise<boolean> {
        const run = this.queue.then(() => this.present(options, options));
        this.queue = run.catch(() => false);
        return run;
    }

    private present(options: ConfirmOptions, prompt: PromptOptions | null): Promise<boolean> {
        return new Promise<boolean>((resolve) => {
            this.resolver = resolve;
            this.build(options, prompt);
            this.show();
            this.field?.box.focus();
        });
    }

    private settle(v: boolean): void {
        const r = this.resolver;
        if (!r) return;
        this.resolver = null;
        // Let go of the keyboard now: the card stays on screen while it pops out.
        this.field?.box.blur();
        this.field = null;
        r(v);
        if (this.state.value) this.hide();
    }

    private danger = false;
    private field: PromptField | null = null;

    private build(options: ConfirmOptions, prompt: PromptOptions | null): void {
        this.danger = !!options.danger;
        this.field = null;
        for (const c of this.card.removeChildren()) c.destroy({ children: true });
        const accent = options.danger ? KangaColors.strokeTo : KangaColors.strokeFrom;
        const pad = 28;
        const titleText = label(options.title, { size: 22, weight: "700", align: "center", wrap: WIDTH - pad * 2 });
        const body = label(options.text, {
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
        const bodyBottom = pad + ringR * 2 + RING_TITLE_GAP + titleText.height + 10 + body.height;
        const fieldH = prompt ? FIELD_TOP_GAP + FIELD_HEIGHT + FIELD_HINT_GAP + FIELD_HINT_SIZE : 0;
        const headerH = bodyBottom + fieldH + pad;

        // The edge shows above the card, which starts accentEdgeHeight lower with the same rounded top, so the edge tapers around the corners (as in Button).
        const edge = drawRoundedRect(new Graphics(), 0, 0, WIDTH, headerH, CARD_RADIUS, "top").fill(
            options.danger ? KangaColors.strokeTo : brandGradient("horizontal")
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
        const glyph = icon(options.icon ?? (options.danger ? "warning" : "question"), GLYPH_SIZE, accent);
        glyph.position.copyFrom(ring.position);
        titleText.position.set(WIDTH / 2, pad + ringR * 2 + RING_TITLE_GAP);
        body.position.set(WIDTH / 2, titleText.y + titleText.height + 10);
        this.card.addChild(edge, header, hexagons, ring, glyph, titleText, body);
        // Enter on a refused name keeps the caret, so the player can fix it without clicking back in.
        const box = prompt
            ? new TextBox({ placeholder: prompt.placeholder, maxLength: prompt.maxLength, keepFocusOnCommit: true })
            : null;
        const hint = label("", { size: FIELD_HINT_SIZE, weight: "500", color: KangaStatusColors.danger });
        if (box) {
            box.resize(WIDTH - pad * 2, FIELD_HEIGHT);
            box.position.set(pad, bodyBottom + FIELD_TOP_GAP);
            hint.position.set(pad, box.y + FIELD_HEIGHT + FIELD_HINT_GAP);
            this.card.addChild(box, hint);
        }

        const footer = new Box({ color: KangaColors.background, radius: CARD_RADIUS, corners: "bottom" });
        this.card.addChild(footer);
        let y = headerH + BUTTON_INSET;
        const confirm = new Button(options.confirmText, {
            color: accent,
            width: WIDTH - BUTTON_INSET * 2,
            height: BUTTON_HEIGHT,
            driftTexture: this.game.skin.tex("hexagonOutline"),
            fontSize: 16,
            selectSample: options.danger ? "UI/dialog-dangerous-select" : "UI/dialog-ok-select",
        });
        confirm.position.set(BUTTON_INSET, y);
        confirm.onActivate = () => (this.field ? void this.submitField() : this.settle(true));
        y += BUTTON_HEIGHT + BUTTON_GAP;
        const cancel = new Button(options.cancelText ?? "Cancel", {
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
        if (box && prompt) {
            const field: PromptField = { box, hint, confirm, options: prompt, busy: false };
            this.field = field;
            box.changed.add(() => this.checkField(field));
            box.committed.add(() => void this.submitField());
            box.setValue(prompt.initial, false);
            this.checkField(field);
        }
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

    /** Show the typed value's problem, and allow confirming only when it has none. */
    private checkField(field: PromptField): void {
        const problem = field.options.validate(field.box.value);
        // An empty field only disables confirming: no error before the player has typed.
        field.hint.text = field.box.value === "" ? "" : (problem ?? "");
        field.confirm.enabled = problem === null && !field.busy;
    }

    /** Hand the typed value to `submit`; close on success, or show why it was refused and stay open. */
    private async submitField(): Promise<void> {
        const field = this.field;
        if (!field || field.busy || field.options.validate(field.box.value) !== null) return;
        field.busy = true;
        field.confirm.enabled = false;
        const problem = await field.options.submit(field.box.value);
        field.busy = false;
        // Cancelled, or replaced by the next dialog, while submit ran.
        if (this.field !== field) return;
        if (problem === null) {
            this.settle(true);
            return;
        }
        this.game.uiSounds.play("UI/generic-error");
        field.hint.text = problem;
        field.confirm.enabled = true;
        field.box.focus();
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
        if (action === "select" && this.field) {
            void this.submitField();
            return true;
        }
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
