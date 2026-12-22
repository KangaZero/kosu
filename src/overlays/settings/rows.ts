import { Graphics, type Text } from "pixi.js";
import type { Bindable, BindableNumber } from "@/core/Bindable";
import type { Labelled } from "@/core/labelled";
import { tween } from "@/core/Tweener";
import { Box } from "@/ui/Box";
import { Button, type ButtonAccent } from "@/ui/Button";
import { brandGradient } from "@/ui/brandGradient";
import { Checkbox } from "@/ui/Checkbox";
import { Dropdown } from "@/ui/Dropdown";
import { type IconName, icon } from "@/ui/icons";
import { KeyBindButton } from "@/ui/KeyBindButton";
import { Slider } from "@/ui/Slider";
import { TextBox } from "@/ui/TextBox";
import { label, textStyle } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { onTap } from "@/ui/UIContext";

/** A text row's font size unless it asks for another. */
const TEXT_ROW_FONT_SIZE = 13;

/** Horizontal padding inside the settings content column. */
export const ROW_PAD = 20;

/** Width (px) a control is built at before its row lays it out to the content column's width. */
export const INITIAL_CONTROL_WIDTH = 300;

/** Space above a row's control (px); the row adds the same again below its content. */
const ROW_VERTICAL_PADDING = 4;

/** Extra height (px) a row adds below its description text. */
const DESCRIPTION_BOTTOM_SPACING = 4;

/**
 * The restore-default pill: its width, minimum height and x position (px),
 * and how much shorter (px) than its control it is drawn.
 */
const RESTORE_PILL_WIDTH = 4;
const RESTORE_PILL_MIN_HEIGHT = 8;
const RESTORE_PILL_X = 8;
const RESTORE_PILL_INSET = 8;

/** Height (px) reserved for the caption above a full-width control. */
const CAPTION_HEIGHT = 24;

/** Line height (px) a text block adds over its font size. */
const TEXT_BLOCK_LINE_SPACING = 6;

/**
 * Notice box layout (px): the icon's size and centre, the text's left edge,
 * the padding above and below the text (also kept on its right), and the
 * height the action button row adds at the bottom.
 */
const NOTICE_ICON_SIZE = 16;
const NOTICE_ICON_CENTRE = 20;
const NOTICE_TEXT_LEFT = 38;
const NOTICE_PADDING = 10;
const NOTICE_BUTTON_ROW_HEIGHT = 38;

/** Control heights (px) for the row factories: checkbox, dropdown and text box. */
const CHECKBOX_HEIGHT = 34;
const DROPDOWN_HEIGHT = 36;
const TEXT_BOX_HEIGHT = 38;

/** Anything with a default it can be reset to (any Bindable). */
interface Restorable {
    readonly isDefault: boolean;
    setDefault(): void;
    readonly changed: { add(fn: () => void): () => void };
}

/** Controls whose height depends on their width (wrapped text). */
interface Measurable {
    preferredHeight(width: number): number;
}

function isMeasurable(c: unknown): c is Measurable {
    return typeof (c as Measurable).preferredHeight === "function";
}

export interface RowOptions {
    /** Extra search terms. */
    keywords?: string;
    description?: string;
    /** Row only exists while this is true (e.g. "restart required"). */
    visibleWhen?: Bindable<boolean>;
    /** Hover text on the control (lazer's settings TooltipText). */
    tooltip?: string;
}

/**
 * One settings row: the control, an optional description, and lazer's
 * restore-default pill on the left that appears while the bound value
 * differs from its default (click to restore).
 */
export class SettingsRow extends UIComponent {
    /** What search reads (`@/core/textMatch`): the row's own words, its extra keywords and its description. */
    readonly searchFields: readonly (string | undefined)[];
    private readonly restore = new Graphics();
    private readonly description: Text | null;
    private readonly visibleWhen: Bindable<boolean> | null;
    /** Set by the overlay when the search query hides this row. */
    filtered = false;
    /** Owner callback: this row's height or visibility changed. */
    onLayoutChange: (() => void) | null = null;
    /** The panel hid: drop transient control state (open dropdown menu, slider key focus). */
    onPanelHide: (() => void) | null = null;

    constructor(
        readonly control: UIComponent,
        keywords: string,
        private readonly bindable: Restorable | null,
        options: RowOptions
    ) {
        super();
        this.searchFields = [keywords, options.keywords, options.description];
        this.description = options.description
            ? label(options.description, {
                  size: 12,
                  weight: "500",
                  color: KangaColors.muted,
                  wrap: INITIAL_CONTROL_WIDTH,
                  lineHeight: 16,
              })
            : null;
        this.visibleWhen = options.visibleWhen ?? null;
        if (options.tooltip) control.tooltip = options.tooltip;
        this.restore.alpha = 0;
        this.restore.eventMode = "none";
        this.restore.cursor = "pointer";
        onTap(this.restore, () => this.bindable?.setDefault());
        this.restore.on("pointerover", () => tween(this.restore, { scaleX: 1.6 }, { duration: 200 }));
        this.restore.on("pointerout", () => tween(this.restore, { scaleX: 1 }, { duration: 200 }));
        this.addChild(this.restore, control);
        if (this.description) this.addChild(this.description);
        if (bindable) this.disposer.add(bindable.changed.add(() => this.updateRestore()));
        if (this.visibleWhen) this.disposer.add(this.visibleWhen.bind(() => this.onLayoutChange?.()));
        this.updateRestore(true);
    }

    get available(): boolean {
        return this.visibleWhen ? this.visibleWhen.value : true;
    }

    get shown(): boolean {
        return this.available && !this.filtered;
    }

    private updateRestore(instant = false): void {
        const show = !!this.bindable && !this.bindable.isDefault;
        this.restore.eventMode = show ? "static" : "none";
        if (instant) this.restore.alpha = show ? 1 : 0;
        else tween(this.restore, { alpha: show ? 1 : 0 }, { duration: 200 });
    }

    /** Lay out for `width`; returns the height used. */
    measure(width: number): number {
        const controlWidth = width - ROW_PAD * 2;
        const controlHeight = isMeasurable(this.control) ? this.control.preferredHeight(controlWidth) : this.control.h;
        this.control.resize(controlWidth, controlHeight);
        let height = controlHeight;
        if (this.description) {
            this.description.style = textStyle({
                size: 12,
                weight: "500",
                color: KangaColors.muted,
                wrap: controlWidth,
                lineHeight: 16,
            });
            this.description.position.set(ROW_PAD, controlHeight + 2);
            height += this.description.height + DESCRIPTION_BOTTOM_SPACING;
        }
        this.resize(width, height + ROW_VERTICAL_PADDING * 2);
        return height + ROW_VERTICAL_PADDING * 2;
    }

    protected override onResize(_w: number, h: number): void {
        this.control.position.set(ROW_PAD, ROW_VERTICAL_PADDING);
        const barH = Math.min(this.control.h, h - ROW_VERTICAL_PADDING * 2) - RESTORE_PILL_INSET;
        this.restore
            .clear()
            .roundRect(
                -RESTORE_PILL_WIDTH / 2,
                -barH / 2,
                RESTORE_PILL_WIDTH,
                Math.max(RESTORE_PILL_MIN_HEIGHT, barH),
                RESTORE_PILL_WIDTH / 2
            )
            .fill(brandGradient("vertical"));
        this.restore.position.set(RESTORE_PILL_X, ROW_VERTICAL_PADDING + this.control.h / 2);
    }
}

// ---------------------------------------------------------------------------
// Composite controls
// ---------------------------------------------------------------------------

/** Caption above a full-width control (dropdowns, text boxes). */
class Captioned extends UIComponent {
    private readonly caption: Text;

    constructor(
        text: string,
        private readonly inner: UIComponent,
        private readonly innerH: number
    ) {
        super();
        this.caption = label(text, { size: 15, weight: "500" });
        this.addChild(this.caption, inner);
        this.resize(INITIAL_CONTROL_WIDTH, CAPTION_HEIGHT + innerH);
    }

    protected override onResize(w: number): void {
        this.inner.position.set(0, CAPTION_HEIGHT);
        this.inner.resize(w, this.innerH);
    }
}

/** Wrapped paragraph (about text, explanations). */
export class TextBlock extends UIComponent implements Measurable {
    private readonly text: Text;

    constructor(
        content: string,
        private readonly color: number,
        private readonly size: number
    ) {
        super();
        this.text = label(content, {
            size,
            weight: "500",
            color,
            wrap: INITIAL_CONTROL_WIDTH,
            lineHeight: size + TEXT_BLOCK_LINE_SPACING,
        });
        this.addChild(this.text);
    }

    set content(v: string) {
        this.text.text = v;
    }

    preferredHeight(width: number): number {
        this.text.style = textStyle({
            size: this.size,
            weight: "500",
            color: this.color,
            wrap: width,
            lineHeight: this.size + TEXT_BLOCK_LINE_SPACING,
        });
        return Math.ceil(this.text.height) + 2;
    }
}

/** Coloured notice box with an icon, text and an optional action button. */
export class NoticeBox extends UIComponent implements Measurable {
    private readonly bg: Box;
    private readonly glyph: Text;
    private readonly text: Text;
    private readonly button: Button | null;

    constructor(
        content: string,
        color: number,
        iconName: IconName,
        action: { text: string; onClick: () => void } | undefined
    ) {
        super();
        this.bg = new Box({ color, alpha: 0.18, radius: 6, border: { width: 1, color, alpha: 0.6 } });
        this.glyph = icon(iconName, NOTICE_ICON_SIZE, color);
        this.text = label(content, { size: 13, weight: "600", wrap: INITIAL_CONTROL_WIDTH, lineHeight: 18 });
        this.addChild(this.bg, this.glyph, this.text);
        this.button = action ? new Button(action.text, { color, height: 30, width: 120, fontSize: 13 }) : null;
        if (this.button && action) {
            this.button.onActivate = action.onClick;
            this.addChild(this.button);
        }
    }

    preferredHeight(width: number): number {
        this.text.style = textStyle({
            size: 13,
            weight: "600",
            wrap: width - (NOTICE_TEXT_LEFT + NOTICE_PADDING),
            lineHeight: 18,
        });
        return Math.ceil(this.text.height) + NOTICE_PADDING * 2 + (this.button ? NOTICE_BUTTON_ROW_HEIGHT : 0);
    }

    protected override onResize(w: number, h: number): void {
        this.bg.resize(w, h);
        this.glyph.position.set(NOTICE_ICON_CENTRE, NOTICE_ICON_CENTRE);
        this.text.position.set(NOTICE_TEXT_LEFT, NOTICE_PADDING);
        if (this.button) this.button.position.set(NOTICE_TEXT_LEFT, h - NOTICE_BUTTON_ROW_HEIGHT);
    }
}

// ---------------------------------------------------------------------------
// Row factories
// ---------------------------------------------------------------------------

export function checkboxRow(caption: string, b: Bindable<boolean>, opts: RowOptions = {}): SettingsRow {
    const c = new Checkbox(caption, b);
    c.resize(INITIAL_CONTROL_WIDTH, CHECKBOX_HEIGHT);
    return new SettingsRow(c, caption, b, opts);
}

export function sliderRow(
    caption: string,
    b: BindableNumber,
    format: (v: number) => string,
    opts: RowOptions = {}
): SettingsRow {
    const slider = new Slider(caption, b, { format });
    const row = new SettingsRow(slider, caption, b, opts);
    // A hovered slider takes the arrow keys; without a pointer move after
    // the panel closes it would keep them (disabling clears the hover).
    row.onPanelHide = () => {
        if (!slider.hovered) return;
        slider.enabled = false;
        slider.enabled = true;
    };
    return row;
}

export function dropdownRow<T>(caption: string, items: Labelled<T>[], b: Bindable<T>, opts: RowOptions): SettingsRow {
    const d = new Dropdown(items, b);
    const words = items.map((i) => i.label).join(" ");
    const row = new SettingsRow(new Captioned(caption, d, DROPDOWN_HEIGHT), `${caption} ${words}`, b, opts);
    row.onPanelHide = () => d.closeMenu();
    return row;
}

export function keyBindRow(caption: string, b: Bindable<string>, opts: RowOptions): SettingsRow {
    const btn = new KeyBindButton(caption, b);
    const row = new SettingsRow(btn, `${caption} key binding`, b, opts);
    // A capture left armed would swallow and bind the next key pressed anywhere.
    row.onPanelHide = () => btn.cancel();
    return row;
}

export function textBoxRow(
    caption: string,
    b: Bindable<string>,
    opts: RowOptions & { placeholder?: string; maxLength?: number }
): SettingsRow {
    const box = new TextBox({ placeholder: opts.placeholder, maxLength: opts.maxLength, fontSize: 15 });
    box.setValue(b.value, false);
    box.changed.add((v) => (b.value = v));
    const off = b.bind((v) => {
        if (!box.isFocused && box.value !== v) box.setValue(v, false);
    });
    const row = new SettingsRow(new Captioned(caption, box, TEXT_BOX_HEIGHT), caption, b, opts);
    row.on("destroyed", off);
    return row;
}

export function buttonRow(
    text: string,
    onClick: () => void,
    opts: RowOptions & { color?: ButtonAccent; icon?: IconName }
): SettingsRow {
    const btn = new Button(text, {
        color: opts.color ?? KangaColors.strokeFrom,
        height: 38,
        icon: opts.icon,
        fontSize: 14,
    });
    btn.onActivate = onClick;
    return new SettingsRow(btn, text, null, opts);
}

export function textRow(
    content: string,
    opts: RowOptions & { color?: number; size?: number }
): { row: SettingsRow; block: TextBlock } {
    const block = new TextBlock(content, opts.color ?? KangaColors.muted, opts.size ?? TEXT_ROW_FONT_SIZE);
    return { row: new SettingsRow(block, content, null, opts), block };
}

export function noticeRow(
    content: string,
    color: number,
    iconName: IconName,
    opts: RowOptions & { action?: { text: string; onClick: () => void } }
): SettingsRow {
    return new SettingsRow(new NoticeBox(content, color, iconName, opts.action), content, null, opts);
}
