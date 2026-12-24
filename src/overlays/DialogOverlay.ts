import { Container, Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import { Bindable } from "@/core/Bindable";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { Action } from "@/input/bindings";
import { Box, drawRoundedRect } from "@/ui/Box";
import { Button } from "@/ui/Button";
import { brandGradient } from "@/ui/brandGradient";
import { Checkbox } from "@/ui/Checkbox";
import { HoldButton } from "@/ui/HoldButton";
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

/**
 * One footer button of a {@link DialogOverlay.choose} card, top to bottom:
 * - `primary`: the suggested action; Enter presses the first one.
 * - `normal`: another safe choice.
 * - `danger`: acts on a click, in the danger colour (Enter never presses it).
 * - `hold`: acts only after lazer's 500 ms hold (pointer, or Space).
 * - `cancel`: closes the card with no choice, like Esc.
 */
export type DialogButton<Choice extends string> =
    | { readonly kind: "primary" | "normal" | "danger" | "hold"; readonly id: Choice; readonly text: string }
    | { readonly kind: "cancel"; readonly text: string };

/** A tick box under a card's text, whose final state comes back with the choice. */
export interface DialogOption {
    readonly label: string;
    readonly initial: boolean;
}

/** A line of text on a card; while `validate` finds a problem, the primary buttons stay disabled. */
export interface DialogField {
    readonly initial: string;
    readonly placeholder: string;
    readonly maxLength: number;
    readonly validate: (raw: string) => string | null;
}

export interface ChoiceOptions<Choice extends string> {
    title: string;
    text: string;
    icon?: IconName;
    /** A red header edge and a warning glyph. */
    danger?: boolean;
    buttons: readonly DialogButton<Choice>[];
    /** Extra rows under the text (what a choice keeps or loses), built at the card's inner width. */
    content?: (width: number, controls: DialogControls<Choice>) => DialogContent;
    /** A wider card, for content with several columns. */
    wide?: boolean;
    option?: DialogOption;
    field?: DialogField;
}

/**
 * Custom rows on a card and their height. The height is given rather than
 * measured, since a scrolled list's bounds include the rows its mask hides.
 */
export interface DialogContent {
    readonly view: Container;
    readonly height: number;
}

/** Lets a card's content change its footer buttons as the player edits it ("Export 3 users"). */
export interface DialogControls<Choice extends string> {
    setCaption(id: Choice, text: string): void;
    setEnabled(id: Choice, enabled: boolean): void;
}

/** What the player picked: null for Cancel / Esc / clicking outside. */
export interface DialogChoice<Choice extends string> {
    readonly choice: Choice | null;
    /** The tick box's final state (false without one). */
    readonly checked: boolean;
    /** The field's final text ("" without one). */
    readonly text: string;
}

/** Everything a card is built from: confirm, prompt and choose all reduce to it. */
interface CardSpec {
    readonly title: string;
    readonly text: string;
    readonly icon: IconName | undefined;
    readonly danger: boolean;
    readonly buttons: readonly DialogButton<string>[];
    readonly content: ((width: number, controls: DialogControls<string>) => DialogContent) | undefined;
    readonly width: number;
    readonly option: DialogOption | undefined;
    readonly field: DialogField | undefined;
    /** A prompt's submit: the primary button hands the text to it instead of closing at once. */
    readonly submit: ((raw: string) => Promise<string | null>) | undefined;
}

/** How a card closed, before `choose` maps the id back to its caller's type. */
interface CardResult {
    readonly choice: string | null;
    readonly checked: boolean;
    readonly text: string;
}

/** The text field of an open card. */
interface CardField {
    readonly box: TextBox;
    readonly hint: Text;
    readonly spec: DialogField;
    readonly submit: ((raw: string) => Promise<string | null>) | undefined;
    busy: boolean;
}

/** A built footer button and the choice it stands for. */
interface FooterButton {
    readonly view: Button;
    readonly button: DialogButton<string>;
}

/** The choice id `confirm` and `prompt` cards use for their confirm button. */
const CONFIRM_CHOICE = "confirm";
/** Card width, and a wide card's (for tables with several columns), px. */
const WIDTH = 440;
const WIDE_WIDTH = 600;
/** Backdrop dimming behind the card, 0–1 alpha. */
const BACKDROP_ALPHA = 0.6;
/** Card corner radius, px. */
const CARD_RADIUS = 10;
/** Header inner padding, px. */
const PADDING = 28;
/** Header icon ring radius, px. */
const RING_RADIUS = 34;
/** Gap between the icon ring and the title, and between the title and the text, px. */
const RING_TITLE_GAP = 18;
const TITLE_BODY_GAP = 10;
/** Icon size inside the header ring, px. */
const GLYPH_SIZE = 26;
/** Title and body text sizes and the body's line height, px. */
const TITLE_SIZE = 22;
const BODY_SIZE = 14;
const BODY_LINE_HEIGHT = 20;
/** Footer buttons: inset from the card's sides and footer edges, height, gap between them, and caption size, px. */
const BUTTON_INSET = 16;
const BUTTON_HEIGHT = 46;
const BUTTON_GAP = 8;
const BUTTON_FONT_SIZE = 16;
/** Gap above the custom content, the tick box and the text field, px. */
const SECTION_GAP = 16;
/** Tick box row height, px. */
const OPTION_HEIGHT = 32;
/** Text field height, and the gap to its hint line, px. */
const FIELD_HEIGHT = 40;
const FIELD_HINT_GAP = 6;
const FIELD_HINT_SIZE = 13;
/** Space kept free around a card that has to shrink to fit the window, px. */
const FIT_MARGIN = 16;
/** Card scale the pop-in grows from and the pop-out shrinks to (times the card's fitted scale). */
const COLLAPSED_SCALE = 0.7;
/** The header's drifting hexagons: speed and density (as on lazer's PopupDialog). */
const HEXAGON_VELOCITY = 0.5;
const HEXAGON_DENSITY = 1.2;
/** Icon ring stroke, px. */
const RING_STROKE = 4;
/** Pop-in (elastic) and pop-out durations, ms. */
const POP_IN_DURATION = 600;
const POP_OUT_DURATION = 200;
/** `KeyboardEvent.code` of the number row's keys, before the digit. */
const NUMBER_KEY_PREFIX = "Digit";
/** Space holds a card's hold button (lazer's dangerous buttons take only the pointer; kosu adds the key). */
const HOLD_KEY = "Space";

/**
 * A centred card (after osu!lazer's PopupDialog): a dark header with
 * drifting hexagons, a gradient top edge and an icon in a gradient ring,
 * over stacked full-width buttons. Enter presses the first primary button;
 * a card without one (a dangerous confirm) takes the safe action instead,
 * since destroying something needs a deliberate click. Number keys press the
 * button at that position, as in lazer. Esc / clicking outside cancels.
 * Calls are queued.
 */
export class DialogOverlay extends Overlay {
    protected override readonly popInSample = "UI/dialog-pop-in";
    protected override readonly popOutSample = "UI/dialog-pop-out";
    override readonly exclusive = false;
    private readonly card = new Container();
    private queue: Promise<unknown> = Promise.resolve();
    private resolver: ((result: CardResult) => void) | null = null;
    private viewW = 0;
    private viewH = 0;
    /** The built card's size before any scaling, px. */
    private cardW = 0;
    private cardH = 0;
    private footer: FooterButton[] = [];
    private field: CardField | null = null;
    private option: Bindable<boolean> | null = null;

    constructor(game: Game) {
        super(game);
        this.backdropAlpha = BACKDROP_ALPHA;
        this.card.eventMode = "static";
        this.addChild(this.card);
        this.state.bind((open) => {
            if (!open) this.settle(null);
        });
    }

    async confirm(options: ConfirmOptions): Promise<boolean> {
        const result = await this.enqueue({
            title: options.title,
            text: options.text,
            icon: options.icon,
            danger: options.danger === true,
            buttons: [
                { kind: options.danger ? "danger" : "primary", id: CONFIRM_CHOICE, text: options.confirmText },
                { kind: "cancel", text: options.cancelText ?? "Cancel" },
            ],
            content: undefined,
            width: WIDTH,
            option: undefined,
            field: undefined,
            submit: undefined,
        });
        return result.choice === CONFIRM_CHOICE;
    }

    /** Ask for a line of text; resolves true once `submit` accepted it, false when cancelled. */
    async prompt(options: PromptOptions): Promise<boolean> {
        const result = await this.enqueue({
            title: options.title,
            text: options.text,
            icon: options.icon,
            danger: false,
            buttons: [
                { kind: "primary", id: CONFIRM_CHOICE, text: options.confirmText },
                { kind: "cancel", text: options.cancelText ?? "Cancel" },
            ],
            content: undefined,
            width: WIDTH,
            option: undefined,
            field: options,
            submit: options.submit,
        });
        return result.choice === CONFIRM_CHOICE;
    }

    /** Offer several actions (some held to confirm); resolves with the one picked, or null. */
    async choose<Choice extends string>(options: ChoiceOptions<Choice>): Promise<DialogChoice<Choice>> {
        const result = await this.enqueue({
            title: options.title,
            text: options.text,
            icon: options.icon,
            danger: options.danger === true,
            buttons: options.buttons,
            content: options.content,
            width: options.wide ? WIDE_WIDTH : WIDTH,
            option: options.option,
            field: options.field,
            submit: undefined,
        });
        const picked = options.buttons.find((button) => button.kind !== "cancel" && button.id === result.choice);
        return {
            choice: picked && picked.kind !== "cancel" ? picked.id : null,
            checked: result.checked,
            text: result.text,
        };
    }

    /** The open card's buttons, top to bottom (for tests and probes). */
    get buttons(): readonly Button[] {
        return this.footer.map((entry) => entry.view);
    }

    private enqueue(spec: CardSpec): Promise<CardResult> {
        const run = this.queue.then(() => this.present(spec));
        this.queue = run.catch(() => null);
        return run;
    }

    private present(spec: CardSpec): Promise<CardResult> {
        return new Promise<CardResult>((resolve) => {
            this.resolver = resolve;
            this.build(spec);
            this.show();
            this.field?.box.focus();
        });
    }

    private settle(choice: string | null): void {
        const resolve = this.resolver;
        if (!resolve) return;
        this.resolver = null;
        const result: CardResult = {
            choice,
            checked: this.option?.value ?? false,
            text: this.field?.box.value ?? "",
        };
        // Let go of the keyboard now: the card stays on screen while it pops out.
        this.field?.box.blur();
        this.field = null;
        this.option = null;
        resolve(result);
        if (this.state.value) this.hide();
    }

    private build(spec: CardSpec): void {
        const { width } = spec;
        this.field = null;
        this.option = null;
        this.footer = [];
        for (const child of this.card.removeChildren()) child.destroy({ children: true });
        const accent = spec.danger ? KangaColors.strokeTo : KangaColors.strokeFrom;
        const innerWidth = width - PADDING * 2;
        const titleText = label(spec.title, { size: TITLE_SIZE, weight: "700", align: "center", wrap: innerWidth });
        const body = label(spec.text, {
            size: BODY_SIZE,
            weight: "500",
            color: KangaColors.foreground,
            align: "center",
            wrap: innerWidth,
            lineHeight: BODY_LINE_HEIGHT,
        });
        titleText.anchor.set(ANCHOR_CENTRE, 0);
        body.anchor.set(ANCHOR_CENTRE, 0);
        titleText.position.set(width / 2, PADDING + RING_RADIUS * 2 + RING_TITLE_GAP);
        body.position.set(width / 2, titleText.y + titleText.height + TITLE_BODY_GAP);
        let contentBottom = body.y + body.height;

        // The buttons exist before the content, so the content can set their captions as it builds.
        for (const button of spec.buttons) {
            const view = this.footerButton(button, accent, width);
            view.onActivate = () => this.press(button);
            this.footer.push({ view, button });
        }

        const sections: Container[] = [];
        const content = spec.content?.(innerWidth, this.controls);
        if (content) {
            content.view.position.set(PADDING, contentBottom + SECTION_GAP);
            contentBottom = content.view.y + content.height;
            sections.push(content.view);
        }
        if (spec.option) {
            const option = new Bindable(spec.option.initial);
            this.option = option;
            const checkbox = new Checkbox(spec.option.label, option);
            checkbox.resize(innerWidth, OPTION_HEIGHT);
            checkbox.position.set(PADDING, contentBottom + SECTION_GAP);
            contentBottom = checkbox.y + OPTION_HEIGHT;
            sections.push(checkbox);
        }
        let field: CardField | null = null;
        if (spec.field) {
            // Enter on a refused name keeps the caret, so the player can fix it without clicking back in.
            const box = new TextBox({
                placeholder: spec.field.placeholder,
                maxLength: spec.field.maxLength,
                keepFocusOnCommit: true,
            });
            const hint = label("", { size: FIELD_HINT_SIZE, weight: "500", color: KangaStatusColors.danger });
            box.resize(innerWidth, FIELD_HEIGHT);
            box.position.set(PADDING, contentBottom + SECTION_GAP);
            hint.position.set(PADDING, box.y + FIELD_HEIGHT + FIELD_HINT_GAP);
            contentBottom = hint.y + FIELD_HINT_SIZE;
            sections.push(box, hint);
            field = { box, hint, spec: spec.field, submit: spec.submit, busy: false };
        }
        const headerH = contentBottom + PADDING;

        // The edge shows above the card, which starts accentEdgeHeight lower with the same rounded top, so the edge tapers around the corners (as in Button).
        const edge = drawRoundedRect(new Graphics(), 0, 0, width, headerH, CARD_RADIUS, "top").fill(
            spec.danger ? KangaColors.strokeTo : brandGradient("horizontal")
        );
        const cardHeight = headerH - KangaMetrics.accentEdgeHeight;
        const header = new Box({ color: KangaColors.card, radius: CARD_RADIUS, corners: "top" }, width, cardHeight);
        header.y = KangaMetrics.accentEdgeHeight;
        const hexagons = new Triangles(this.game.skin.tex("hexagonOutline"), {
            colorLight: KangaColors.strokeFrom,
            colorDark: KangaColors.strokeTo,
            maskRadius: CARD_RADIUS,
            velocity: HEXAGON_VELOCITY,
            density: HEXAGON_DENSITY,
            alpha: KangaMetrics.driftAlpha,
        });
        hexagons.resize(width, cardHeight);
        hexagons.y = KangaMetrics.accentEdgeHeight;
        const ring = new Graphics()
            .circle(0, 0, RING_RADIUS)
            .stroke({ width: RING_STROKE, fill: brandGradient("diagonal") });
        ring.position.set(width / 2, PADDING + RING_RADIUS);
        const glyph = icon(spec.icon ?? (spec.danger ? "warning" : "question"), GLYPH_SIZE, accent);
        glyph.position.copyFrom(ring.position);
        this.card.addChild(edge, header, hexagons, ring, glyph, titleText, body, ...sections);

        const footerBox = new Box({ color: KangaColors.background, radius: CARD_RADIUS, corners: "bottom" });
        this.card.addChild(footerBox);
        let y = headerH + BUTTON_INSET;
        for (const { view } of this.footer) {
            view.position.set(BUTTON_INSET, y);
            this.card.addChild(view);
            y += BUTTON_HEIGHT + BUTTON_GAP;
        }
        y += BUTTON_INSET - BUTTON_GAP;
        footerBox.position.set(0, headerH);
        footerBox.resize(width, y - headerH);

        if (field) {
            const open = field;
            this.field = open;
            open.box.changed.add(() => this.checkField(open));
            open.box.committed.add(() => this.commitField());
            open.box.setValue(open.spec.initial, false);
            this.checkField(open);
        }
        this.card.pivot.set(width / 2, y / 2);
        this.cardW = width;
        this.cardH = y;
        this.place();
        // Keep text crisp-wrapped even if styles were cached at other widths.
        body.style = textStyle({
            size: BODY_SIZE,
            weight: "500",
            color: KangaColors.foreground,
            align: "center",
            wrap: innerWidth,
            lineHeight: BODY_LINE_HEIGHT,
        });
    }

    private footerButton(button: DialogButton<string>, accent: number, width: number): Button {
        const size = { width: width - BUTTON_INSET * 2, height: BUTTON_HEIGHT, fontSize: BUTTON_FONT_SIZE };
        switch (button.kind) {
            case "primary":
                return new Button(button.text, {
                    ...size,
                    color: accent,
                    driftTexture: this.game.skin.tex("hexagonOutline"),
                    selectSample: "UI/dialog-ok-select",
                });
            case "normal":
                return new Button(button.text, {
                    ...size,
                    color: KangaColors.strokeMid,
                    selectSample: "UI/dialog-ok-select",
                });
            case "danger":
                return new Button(button.text, {
                    ...size,
                    color: KangaColors.strokeTo,
                    driftTexture: this.game.skin.tex("hexagonOutline"),
                    selectSample: "UI/dialog-dangerous-select",
                });
            case "hold":
                return new HoldButton(button.text, {
                    ...size,
                    color: KangaStatusColors.danger,
                    selectSample: "UI/dialog-dangerous-select",
                });
            case "cancel":
                return new Button(button.text, {
                    ...size,
                    color: KangaColors.border,
                    selectSample: "UI/dialog-cancel-select",
                });
        }
    }

    /** A footer button acted: a prompt's primary submits its text; anything else closes with its choice. */
    private press(button: DialogButton<string>): void {
        if (button.kind === "cancel") {
            this.settle(null);
            return;
        }
        if (button.kind === "primary" && this.field?.submit) {
            void this.submitField();
            return;
        }
        if (button.kind === "primary" && this.field && this.field.spec.validate(this.field.box.value) !== null) return;
        this.settle(button.id);
    }

    /** Show the typed value's problem, and allow the primary buttons only when it has none. */
    private checkField(field: CardField): void {
        const problem = field.spec.validate(field.box.value);
        // An empty field only disables the primary buttons: no error before the player has typed.
        field.hint.text = field.box.value === "" ? "" : (problem ?? "");
        for (const entry of this.footer) {
            if (entry.button.kind === "primary") entry.view.enabled = problem === null && !field.busy;
        }
    }

    /** Enter in the field: the first primary button, as if clicked. */
    private commitField(): void {
        this.firstPrimary()?.view.activate();
    }

    /** Hand the typed value to a prompt's `submit`; close on success, or show why it was refused and stay open. */
    private async submitField(): Promise<void> {
        const field = this.field;
        if (!field?.submit || field.busy || field.spec.validate(field.box.value) !== null) return;
        field.busy = true;
        this.checkField(field);
        const problem = await field.submit(field.box.value);
        field.busy = false;
        // Cancelled, or replaced by the next dialog, while submit ran.
        if (this.field !== field) return;
        if (problem === null) {
            this.settle(CONFIRM_CHOICE);
            return;
        }
        this.game.uiSounds.play("UI/generic-error");
        this.checkField(field);
        field.hint.text = problem;
        field.box.focus();
    }

    /** The open card's footer, as its content sees it. */
    private readonly controls: DialogControls<string> = {
        setCaption: (id, text) => {
            const view = this.footerView(id);
            if (view) view.caption = text;
        },
        setEnabled: (id, enabled) => {
            const view = this.footerView(id);
            if (view) view.enabled = enabled;
        },
    };

    private footerView(id: string): Button | undefined {
        return this.footer.find((entry) => entry.button.kind !== "cancel" && entry.button.id === id)?.view;
    }

    private firstPrimary(): FooterButton | undefined {
        return this.footer.find((entry) => entry.button.kind === "primary");
    }

    private holdButton(): HoldButton | undefined {
        for (const entry of this.footer) if (entry.view instanceof HoldButton) return entry.view;
        return undefined;
    }

    /** The footer button a number key presses (1 is the top one), or undefined. */
    private numberedButton(event: KeyboardEvent): Button | undefined {
        if (!event.code.startsWith(NUMBER_KEY_PREFIX)) return undefined;
        const position = Number(event.code.slice(NUMBER_KEY_PREFIX.length));
        if (!Number.isInteger(position) || position < 1) return undefined;
        return this.footer[position - 1]?.view;
    }

    /** The card's resting scale: 1, or smaller so a tall card (several buttons, a table) fits the window. */
    private fitScale(): number {
        if (this.cardW <= 0 || this.cardH <= 0 || this.viewW <= 0 || this.viewH <= 0) return 1;
        return Math.min(1, (this.viewW - FIT_MARGIN * 2) / this.cardW, (this.viewH - FIT_MARGIN * 2) / this.cardH);
    }

    /** Where the open card rests once its pop-in settles, and the view it must fit, in this overlay's coordinates (for the fuzzer). */
    get restingFrame(): {
        left: number;
        top: number;
        right: number;
        bottom: number;
        viewWidth: number;
        viewHeight: number;
    } {
        const scale = this.fitScale();
        const halfWidth = (this.cardW * scale) / 2;
        const halfHeight = (this.cardH * scale) / 2;
        const { x, y } = this.card.position;
        return {
            left: x - halfWidth,
            top: y - halfHeight,
            right: x + halfWidth,
            bottom: y + halfHeight,
            viewWidth: this.viewW,
            viewHeight: this.viewH,
        };
    }

    private place(): void {
        this.card.position.set(this.viewW / 2, this.viewH / 2);
    }

    protected popIn(): void {
        const scale = this.fitScale();
        this.card.scale.set(COLLAPSED_SCALE * scale);
        this.card.alpha = 0;
        tween(this.card, { scale, alpha: 1 }, { duration: POP_IN_DURATION, ease: "OutElastic" });
    }

    protected async popOut(): Promise<void> {
        await tween(
            this.card,
            { scale: COLLAPSED_SCALE * this.fitScale(), alpha: 0 },
            { duration: POP_OUT_DURATION, ease: "InQuad" }
        ).finished;
    }

    protected layout(width: number, height: number): void {
        this.viewW = width;
        this.viewH = height;
        this.place();
        // A resize while open re-fits at once (replacing a running pop-in's target).
        if (this.state.value) tween(this.card, { scale: this.fitScale() }, { duration: 0 });
    }

    override onKey(event: KeyboardEvent, action: Action | null): boolean {
        if (action === "back") {
            this.game.uiSounds.play("UI/dialog-cancel-select");
            this.settle(null);
            return true;
        }
        if (action === "select") {
            const primary = this.firstPrimary();
            if (primary) {
                primary.view.activate();
                return true;
            }
            // No safe default to press (a dangerous confirm): Enter cancels.
            this.game.uiSounds.play("UI/dialog-cancel-select");
            this.settle(null);
            return true;
        }
        // A focused field owns typing: no number or Space shortcuts while it has the caret.
        if (this.field?.box.isFocused) return true;
        if (event.code === HOLD_KEY) {
            if (!event.repeat) this.holdButton()?.beginKeyHold();
            return true;
        }
        if (!event.repeat) this.numberedButton(event)?.activate();
        // Modal: swallow everything else so screens behind don't react.
        return true;
    }

    protected override onKeyUp(event: KeyboardEvent): void {
        if (event.code === HOLD_KEY) this.holdButton()?.endKeyHold();
    }
}
