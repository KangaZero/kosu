import { type FederatedPointerEvent, Graphics, type Text } from "pixi.js";
import type { BindableNumber } from "@/core/Bindable";
import { clamp } from "@/core/math";
import { tween } from "@/core/Tweener";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiContext, uiSounds } from "@/ui/UIContext";

/** Slider size until its owner resizes it, px. */
const INITIAL_WIDTH = 300;
const INITIAL_HEIGHT = 52;
/** Distance from the slider's bottom up to the track's centre line, px. */
const TRACK_BOTTOM_OFFSET = 12;
/** Top of the value text, px. */
const VALUE_TEXT_TOP = 3;
/** Space kept between the caption and the value text, px. */
const CAPTION_VALUE_GAP = 12;
/** Colour of the filled track and of the nub at rest. */
const TRACK_ACCENT = KangaColors.strokeFrom;
/** Thickness of the track on either side of the nub, px. */
const TRACK_THICKNESS = 4;
/** Height of the pill nub, px. */
const NUB_HEIGHT = 12;
/** Vertical scale of the nub while hovered. */
const NUB_HOVER_SCALE_Y = 1.1;
/** Shortest time between two tick sounds, ms. */
const TICK_SOUND_MIN_INTERVAL = 40;
/** Position (0–1) the tick sound plays at when the range is unknown or empty: the middle. */
const FALLBACK_TICK_POSITION = 0.5;
/** Alpha of a disabled slider. */
const DISABLED_ALPHA = 0.5;
/** Range assumed for arrow-key steps when the bindable's range isn't finite. */
const FALLBACK_KEY_RANGE = 100;
/** Without `keyStep` or a precision, one arrow-key press moves the range divided by this (1%). */
const KEY_STEPS_PER_RANGE = 100;

export interface SliderOptions {
    format?: (v: number) => string;
    /** Keyboard step when hovered (defaults to precision or 1% of range). */
    keyStep?: number;
}

/**
 * osu!lazer's OsuSliderBar with its settings label: caption + value on the
 * first line, thin bar with a pill nub below. Drag anywhere on the bar,
 * arrow keys while hovered, tooltip shows the value while dragging.
 */
export class Slider extends UIComponent {
    private readonly bar = new Graphics();
    private readonly nub = new Graphics();
    private readonly caption: Text;
    private readonly valueText: Text;
    private dragging = false;
    private lastTick = 0;
    private readonly fullCaption: string;
    private keyOff: (() => void) | null = null;

    constructor(
        caption: string,
        private readonly bindable: BindableNumber,
        private readonly opts: SliderOptions
    ) {
        super();
        this.fullCaption = caption;
        this.caption = label(caption, { size: 15, weight: "500" });
        this.valueText = label("", { size: 13, weight: "600", color: KangaColors.foreground });
        this.valueText.anchor.set(1, 0);
        this.addChild(this.caption, this.valueText, this.bar, this.nub);
        this.makeInteractive({ sounds: false });
        this.on("pointerdown", this.onDown, this);
        this.disposer.add(bindable.bind(() => this.draw()));
        this.resize(INITIAL_WIDTH, INITIAL_HEIGHT);
    }

    private format(v: number): string {
        return this.opts.format ? this.opts.format(v) : String(v);
    }

    protected override onResize(): void {
        this.draw();
    }

    private get barY(): number {
        return this._h - TRACK_BOTTOM_OFFSET;
    }

    private draw(): void {
        const w = this._w;
        const t = clamp(this.bindable.normalized, 0, 1);
        this.valueText.text = this.format(this.bindable.value);
        this.valueText.position.set(w, VALUE_TEXT_TOP);
        fitText(this.caption, w - this.valueText.width - CAPTION_VALUE_GAP, this.fullCaption);
        const y = this.barY;
        const nubW = 26;
        const x = t * (w - nubW);
        const g = this.bar;
        g.clear();
        if (x > 2) g.roundRect(0, y - 2, x - 2, TRACK_THICKNESS, 2).fill(TRACK_ACCENT);
        if (x + nubW + 2 < w)
            g.roundRect(x + nubW + 2, y - 2, w - x - nubW - 2, TRACK_THICKNESS, 2).fill({
                color: TRACK_ACCENT,
                alpha: 0.35,
            });
        // Drawn around its own origin and placed on the track centre, so the
        // hover scale grows symmetrically instead of pushing the nub down.
        this.nub
            .clear()
            .roundRect(-nubW / 2, -NUB_HEIGHT / 2, nubW, NUB_HEIGHT, NUB_HEIGHT / 2)
            .fill(this.dragging || this.hovered ? Colors.white : TRACK_ACCENT);
        this.nub.position.set(x + nubW / 2, y);
    }

    private setFromPointer(e: FederatedPointerEvent): void {
        const local = this.toLocal(e.global);
        const nubW = 26;
        const t = clamp((local.x - nubW / 2) / (this._w - nubW), 0, 1);
        const before = this.bindable.value;
        this.bindable.normalized = t;
        if (this.bindable.value !== before) this.tick();
        uiContext().tooltips.show(this.format(this.bindable.value), this);
    }

    private tick(): void {
        const now = performance.now();
        if (now - this.lastTick > TICK_SOUND_MIN_INTERVAL) {
            this.lastTick = now;
            const b = this.bindable;
            const range = b.max - b.min;
            uiSounds()?.tick(Number.isFinite(range) && range > 0 ? (b.value - b.min) / range : FALLBACK_TICK_POSITION);
        }
    }

    private onDown(e: FederatedPointerEvent): void {
        if (e.button > 0 || !this.enabled) return;
        this.dragging = true;
        this.setFromPointer(e);
        this.on("globalpointermove", this.setFromPointer, this);
        const up = () => {
            this.dragging = false;
            this.off("globalpointermove", this.setFromPointer, this);
            this.off("pointerup", up);
            this.off("pointerupoutside", up);
            uiContext().tooltips.hide(this);
            this.draw();
        };
        this.on("pointerup", up);
        this.on("pointerupoutside", up);
    }

    /** Disabled sliders are greyed out (lazer dims disabled settings). */
    protected override onEnabledChange(enabled: boolean): void {
        this.alpha = enabled ? 1 : DISABLED_ALPHA;
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(this.nub, { scaleY: hovered ? NUB_HOVER_SCALE_Y : 1 }, { duration: 200 });
        this.draw();
        if (hovered) {
            this.keyOff = uiContext().keys.popup((event) => this.onKey(event));
        } else {
            this.keyOff?.();
            this.keyOff = null;
        }
    }

    private onKey(e: KeyboardEvent): boolean {
        if (e.code !== "ArrowLeft" && e.code !== "ArrowRight") return false;
        // A hover can outlive its panel (closed without the pointer moving).
        if (!this.isOnScreen()) return false;
        const b = this.bindable;
        const range = Number.isFinite(b.max - b.min) ? b.max - b.min : FALLBACK_KEY_RANGE;
        const step = this.opts.keyStep ?? (b.precision > 0 ? b.precision : range / KEY_STEPS_PER_RANGE);
        b.value += e.code === "ArrowLeft" ? -step : step;
        this.tick();
        return true;
    }

    override destroy(options?: Parameters<UIComponent["destroy"]>[0]): void {
        this.keyOff?.();
        super.destroy(options);
    }
}
