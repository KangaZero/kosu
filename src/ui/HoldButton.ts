import { Graphics } from "pixi.js";
import { drawRoundedRect } from "@/ui/Box";
import { Button, type ButtonOptions } from "@/ui/Button";
import { HoldToConfirm } from "@/ui/holdToConfirm";
import { KangaMetrics, Metrics } from "@/ui/theme";
import { uiSounds } from "@/ui/UIContext";

/**
 * The tick while a hold fills, after lazer's `DangerousConfirmContainer`: at
 * most one every TICK_THROTTLE_MS, pitched `1 + progress` and played at
 * `TICK_VOLUME_MIN + progress / 2`.
 */
const TICK_THROTTLE_MS = 40;
const TICK_VOLUME_MIN = 0.1;
const TICK_VOLUME_PER_PROGRESS = 0.5;
/** Alpha of the accent fill that grows across the button while it is held. */
const HOLD_FILL_ALPHA = 0.45;

/** A hold button's accent is one colour (its fill), never the brand gradient. */
export interface HoldButtonOptions extends ButtonOptions {
    color: number;
}

/**
 * A button that acts only once it has been held for lazer's 500 ms (osu!lazer's
 * `PopupDialogDangerousButton`): an accent fill grows across it while held, a
 * tick rises in pitch, and letting go early drains the fill. A click or Enter
 * alone does nothing. The dialog can drive it from the keyboard through
 * {@link beginKeyHold} / {@link endKeyHold}.
 */
export class HoldButton extends Button {
    private readonly fill = new Graphics();
    private readonly hold = new HoldToConfirm(() => this.confirmHold());
    private pointerHeld = false;
    private keyHeld = false;
    private lastProgress = 0;
    private readonly fillColor: number;
    /** False while Button's constructor runs its first resize, before this class's fields exist. */
    private readonly constructed: boolean = true;

    constructor(content: string, options: HoldButtonOptions) {
        super(content, options);
        this.fillColor = options.color;
        this.fill.blendMode = "add";
        this.fill.alpha = HOLD_FILL_ALPHA;
        this.fill.scale.x = 0;
        this.body.addChildAt(this.fill, this.body.getChildIndex(this.text));
        this.drawFill(this._w, this._h);
        this.onFrame((elapsedMs) => this.step(elapsedMs));
    }

    /** Fill fraction, 0–1 (for tests and probes). */
    get holdProgress(): number {
        return this.hold.progress;
    }

    /** A hold button never acts on a click or a keyboard activation: only a full hold confirms it. */
    override activate(): void {}

    /** Start holding from the keyboard (Space down). */
    beginKeyHold(): void {
        if (!this.enabled) return;
        this.keyHeld = true;
        this.hold.begin();
    }

    /** Stop holding from the keyboard (Space up). */
    endKeyHold(): void {
        this.keyHeld = false;
        if (!this.pointerHeld) this.hold.abort();
    }

    private confirmHold(): void {
        super.activate();
    }

    private step(elapsedMs: number): void {
        const progress = this.hold.update(elapsedMs);
        this.fill.scale.x = progress;
        if (progress > this.lastProgress && !this.hold.confirmed) {
            uiSounds()?.play("UI/dialog-dangerous-tick", {
                rate: 1 + progress,
                volume: TICK_VOLUME_MIN + progress * TICK_VOLUME_PER_PROGRESS,
                throttle: TICK_THROTTLE_MS,
            });
        }
        this.lastProgress = progress;
    }

    protected override onResize(width: number, height: number): void {
        super.onResize(width, height);
        if (this.constructed) this.drawFill(width, height);
    }

    /** The full-size fill, drawn once per size: holding only scales it. */
    private drawFill(width: number, height: number): void {
        this.fill.clear();
        if (width <= 0 || height <= 0) return;
        drawRoundedRect(
            this.fill,
            0,
            KangaMetrics.accentEdgeHeight,
            width,
            height - KangaMetrics.accentEdgeHeight,
            this.opts.radius ?? Metrics.cornerRadius
        ).fill(this.fillColor);
    }

    protected override onPressChange(pressed: boolean): void {
        super.onPressChange(pressed);
        this.pointerHeld = pressed;
        if (pressed) this.hold.begin();
        else if (!this.keyHeld) this.hold.abort();
    }

    /** Sliding off a held button lets go, and sliding back on resumes, as in lazer. */
    protected override onHoverChange(hovered: boolean): void {
        super.onHoverChange(hovered);
        if (!this.pointerHeld) return;
        if (hovered) this.hold.begin();
        else if (!this.keyHeld) this.hold.abort();
    }
}
