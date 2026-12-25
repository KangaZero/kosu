import { type BitmapText, Container, type FederatedWheelEvent, Graphics, Sprite, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import type { BindableNumber } from "@/core/Bindable";
import { lerpColor } from "@/core/color";
import { damp } from "@/core/math";
import { tween } from "@/core/Tweener";
import { PERCENT_PER_UNIT } from "@/core/units";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { shortcutTooltip } from "@/input/bindings";
import { strings } from "@/localisation";
import { IconButton } from "@/ui/Button";
import { counterText, label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";

/**
 * Gauge sweep: 270° with the gap (and caption) at the bottom. Start angle and
 * sweep in half turns (multiples of π radians), then in radians.
 */
const ARC_START_HALF_TURNS = 0.75;
const ARC_SWEEP_HALF_TURNS = 1.5;
const ARC_START = Math.PI * ARC_START_HALF_TURNS;
const ARC_SWEEP = Math.PI * ARC_SWEEP_HALF_TURNS;
const SPACING = 10;
const MARGIN = 24;
/** One volume step: a key press, a wheel notch. */
const STEP = 0.05;
/** Idle time before the meters fade away (lazer: 1s). */
const HIDE_AFTER = 1000;

/** Meter proportions, as fractions of the meter size: the percentage's font size, its lift above centre, and the gauge's inset and thickness. */
const READOUT_FONT_SIZE_RATIO = 0.22;
const READOUT_LIFT_RATIO = 0.02;
const GAUGE_INSET_RATIO = 0.09;
const GAUGE_THICKNESS_RATIO = 0.075;
/** The caption sits this fraction of the gauge radius below the meter centre, in the gauge's gap. */
const CAPTION_DROP_RATIO = 0.74;
/** Half-life of the displayed value easing toward the setting, ms. */
const EASE_HALF_LIFE = 40;
/** The displayed value snaps to the setting once this close (0–1 volume). */
const SNAP_DISTANCE = 0.001;
/** At or below this displayed volume (0–1) the gauge draws no lit arc. */
const EMPTY_GAUGE_MAX = 0.001;
/** Redraw key: the displayed value counts as changed in steps of 1 / this; muting adds the offset (half a step) so it redraws. */
const REDRAW_RESOLUTION = 1000;
const MUTED_REDRAW_OFFSET = 0.5;
/** Width of the outline around a meter's disc and the mute button, px. */
const DISC_BORDER_WIDTH = 1;
/** Glow under the lit arc: stroke widths as multiples of the gauge thickness, 0–1 alphas, and how far it blends toward white (0–1). */
const OUTER_GLOW_WIDTH_RATIO = 2.6;
const INNER_GLOW_WIDTH_RATIO = 1.6;
const OUTER_GLOW_ALPHA = 0.12;
const INNER_GLOW_ALPHA = 0.2;
const GLOW_LIGHTEN = 0.2;
/** Hovered meter scale, and how long the caption takes to tint on hover, ms. */
const HOVER_SCALE = 1.05;
const CAPTION_TINT_DURATION = 200;

/** Meter diameters: effects and music either side, master in the middle, px. */
const SIDE_METER_SIZE = 125;
const MASTER_METER_SIZE = 150;
const MASTER_METER_RADIUS = MASTER_METER_SIZE / 2;
/** Mute button: diameter, and its gap to the master meter's left edge, px. */
const MUTE_BUTTON_SIZE = 40;
const MUTE_BUTTON_RADIUS = MUTE_BUTTON_SIZE / 2;
const MUTE_BUTTON_GAP = 12;
/** Edge shade behind the meters: 0–1 alpha and width, px. */
const SHADE_ALPHA = 0.6;
const SHADE_WIDTH = 300;
/** Pop-up: how far the meters slide in from the right (px), and the fade-out when idle (ms). */
const SLIDE_IN_DISTANCE = 30;
const FADE_OUT_DURATION = 300;
/** The change sound's playback rate: this at zero volume, rising by the range at full volume. */
const CHANGE_SOUND_BASE_RATE = 0.85;
const CHANGE_SOUND_RATE_RANGE = 0.3;
/** Wheel deltas in px: per line and per page when the event reports those, and per mouse-wheel notch. */
const WHEEL_LINE_HEIGHT = 33;
const WHEEL_PAGE_HEIGHT = 100;
const WHEEL_NOTCH = 100;

/** One step per wheel event: up (away from the player) turns it up, a sideways scroll does nothing. */
export function wheelSteps(event: WheelEvent): number {
    return -Math.sign(event.deltaY);
}

/** A round surface of `radius` centred at (radius, radius): background with a 1 px border (meter discs, the mute button). */
function drawDisc(g: Graphics, radius: number): Graphics {
    return g
        .circle(radius, radius, radius)
        .fill(KangaColors.background)
        .circle(radius, radius, radius - DISC_BORDER_WIDTH / 2)
        .stroke({ width: DISC_BORDER_WIDTH, color: KangaColors.border });
}

/**
 * One circular meter (lazer's VolumeMeter): a dark disc, a 270° gauge in
 * the meter colour with a soft glow, the percentage in the middle and the
 * channel name in the gap. The displayed value eases toward the setting.
 */
class VolumeMeter extends UIComponent {
    private readonly disc = new Graphics();
    private readonly gauge = new Graphics();
    private readonly number: BitmapText;
    private readonly caption: Text;
    private shown: number;
    private drawn = -1;
    muted = false;

    constructor(
        name: string,
        private readonly size: number,
        private readonly color: number,
        readonly bindable: BindableNumber
    ) {
        super();
        this.number = counterText("0", {
            size: Math.round(size * READOUT_FONT_SIZE_RATIO),
            color: KangaColors.foreground,
        });
        this.number.anchor.set(ANCHOR_CENTRE);
        this.caption = label(name, { size: 11, weight: "800", letterSpacing: 1.5 });
        this.caption.anchor.set(ANCHOR_CENTRE);
        this.caption.tint = KangaColors.muted;
        this.addChild(this.disc, this.gauge, this.number, this.caption);
        this.shown = bindable.value;
        this.makeInteractive({ sounds: false });
        this.resize(size, size);
        this.pivot.set(size / 2, size / 2);
    }

    protected override onResize(w: number, h: number): void {
        const c = w / 2;
        drawDisc(this.disc.clear(), c);
        this.number.position.set(c, c - h * READOUT_LIFT_RATIO);
        this.caption.position.set(c, c + this.radius * CAPTION_DROP_RATIO);
        this.drawn = -1;
        this.draw();
    }

    private get radius(): number {
        return this.size / 2 - this.size * GAUGE_INSET_RATIO;
    }

    /** Snap (while hidden) or ease (while visible) to the bound value. */
    sync(animate: boolean): void {
        if (!animate) this.shown = this.bindable.value;
        this.draw();
    }

    tick(dt: number): void {
        const target = this.bindable.value;
        if (this.shown === target) return;
        this.shown =
            Math.abs(this.shown - target) < SNAP_DISTANCE ? target : damp(this.shown, target, EASE_HALF_LIFE, dt);
        this.draw();
    }

    private draw(): void {
        const v = this.shown;
        const key = Math.round(v * REDRAW_RESOLUTION) + (this.muted ? MUTED_REDRAW_OFFSET : 0);
        if (key === this.drawn) return;
        this.drawn = key;
        const c = this.size / 2;
        const r = this.radius;
        const thickness = this.size * GAUGE_THICKNESS_RATIO;
        const col = this.muted ? KangaColors.border : this.color;
        const g = this.gauge.clear();
        g.arc(c, c, r, ARC_START, ARC_START + ARC_SWEEP).stroke({ width: thickness, color: KangaColors.border });
        if (v > EMPTY_GAUGE_MAX) {
            const end = ARC_START + ARC_SWEEP * v;
            // Glow: wider, faint strokes under the solid arc.
            g.arc(c, c, r, ARC_START, end).stroke({
                width: thickness * OUTER_GLOW_WIDTH_RATIO,
                color: lerpColor(col, Colors.white, GLOW_LIGHTEN),
                alpha: OUTER_GLOW_ALPHA,
            });
            g.arc(c, c, r, ARC_START, end).stroke({
                width: thickness * INNER_GLOW_WIDTH_RATIO,
                color: lerpColor(col, Colors.white, GLOW_LIGHTEN),
                alpha: INNER_GLOW_ALPHA,
            });
            g.arc(c, c, r, ARC_START, end).stroke({ width: thickness, color: col });
        }
        this.number.text = String(Math.round(v * PERCENT_PER_UNIT));
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(this, { scale: hovered ? HOVER_SCALE : 1 }, { duration: 300, ease: "OutQuint" });
        tweenTint(this.caption, hovered ? KangaColors.foreground : KangaColors.muted, CAPTION_TINT_DURATION);
    }
}

/**
 * osu!lazer's volume overlay: three gauges (effects / master / music)
 * that pop up at the right edge whenever a volume changes and fade out
 * after a second of inactivity. Hover a gauge and scroll to adjust that
 * channel; the speaker button toggles mute.
 */
export class VolumeOverlay extends UIComponent {
    private readonly shade: Sprite;
    private readonly slide = new Container();
    private readonly stack = new Container();
    private readonly masterMeter: VolumeMeter;
    private readonly musicMeter: VolumeMeter;
    private readonly effectsMeter: VolumeMeter;
    private readonly meters: VolumeMeter[];
    private readonly muteBg = new Graphics();
    private readonly mute: IconButton;
    private idle = 0;
    private hiding = true;
    private restore = 0.6;
    private wheelAccum = 0;

    constructor(private readonly game: Game) {
        super();
        const s = game.settings;
        this.shade = new Sprite(game.skin.tex("fadeRight"));
        this.shade.tint = Colors.black;
        this.shade.alpha = SHADE_ALPHA;
        this.shade.eventMode = "none";
        const text = strings().app.volume;
        this.effectsMeter = new VolumeMeter(text.effects, SIDE_METER_SIZE, KangaColors.strokeFrom, s.effectsVolume);
        this.masterMeter = new VolumeMeter(text.master, MASTER_METER_SIZE, KangaColors.strokeFrom, s.masterVolume);
        this.musicMeter = new VolumeMeter(text.music, SIDE_METER_SIZE, KangaColors.strokeTo, s.musicVolume);
        this.meters = [this.effectsMeter, this.masterMeter, this.musicMeter];
        this.mute = new IconButton("volumeHigh", { size: MUTE_BUTTON_SIZE, iconSize: 16, circle: true });
        this.mute.tooltip = shortcutTooltip(game.input, text.toggleMute, "toggleMute");
        this.mute.onActivate = () => this.toggleMute();
        drawDisc(this.muteBg, MUTE_BUTTON_RADIUS);
        this.mute.addChildAt(this.muteBg, 0);
        this.stack.addChild(this.mute, ...this.meters);
        this.slide.addChild(this.stack);
        this.addChild(this.shade, this.slide);

        for (const m of this.meters) {
            m.on("wheel", (e: FederatedWheelEvent) => this.onMeterWheel(m, e));
            this.disposer.add(
                m.bindable.bind(() => {
                    if (m === this.masterMeter) this.updateMute();
                    m.sync(this.visible);
                })
            );
        }
        this.updateMute();
        this.visible = false;
        this.alpha = 0;
        this.eventMode = "passive";
        this.onFrame((dt) => this.tick(dt));
    }

    /** A visible meter is under the pointer (it handles the wheel itself). */
    get meterHovered(): boolean {
        return this.visible && this.meters.some((m) => m.hovered);
    }

    /** Change the hovered channel (master when none is hovered) by whole steps; negative turns it down. */
    adjust(steps: number): void {
        if (steps === 0) return;
        const meter = this.meters.find((m) => m.hovered) ?? this.masterMeter;
        this.change(meter, steps * STEP);
    }

    toggleMute(): void {
        const v = this.game.settings.masterVolume;
        if (v.value > 0) {
            this.restore = v.value;
            v.value = 0;
        } else {
            v.value = this.restore > 0 ? this.restore : v.defaultValue;
        }
        this.popUp();
    }

    private change(meter: VolumeMeter, delta: number): void {
        const b = meter.bindable;
        const before = b.value;
        b.value = before + delta;
        if (b.value !== before)
            this.game.uiSounds.play("UI/osd-change", {
                rate: CHANGE_SOUND_BASE_RATE + b.value * CHANGE_SOUND_RATE_RANGE,
                throttle: 30,
            });
        this.popUp();
    }

    private onMeterWheel(meter: VolumeMeter, e: FederatedWheelEvent): void {
        // Alt+wheel is handled globally (and routed to the hovered meter).
        if (e.altKey) return;
        e.stopPropagation();
        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= WHEEL_LINE_HEIGHT;
        else if (e.deltaMode === 2) dy *= WHEEL_PAGE_HEIGHT;
        // Mouse wheels send ~100 per notch; trackpads many small deltas.
        this.wheelAccum += dy;
        if (Math.abs(this.wheelAccum) < WHEEL_NOTCH / 2) return;
        const steps = Math.sign(this.wheelAccum) * Math.max(1, Math.round(Math.abs(this.wheelAccum) / WHEEL_NOTCH));
        this.wheelAccum = 0;
        this.change(meter, -steps * STEP);
    }

    private updateMute(): void {
        const muted = this.game.settings.masterVolume.value <= 0;
        this.masterMeter.muted = muted;
        this.mute.setIcon(muted ? "volumeMute" : "volumeHigh");
        this.mute.active = muted;
    }

    private popUp(): void {
        this.idle = 0;
        if (!this.hiding) return;
        this.hiding = false;
        if (!this.visible) for (const m of this.meters) m.sync(false);
        this.visible = true;
        tween(this, { alpha: 1 }, { duration: 150, ease: "OutQuint" });
        this.slide.x = SLIDE_IN_DISTANCE;
        tween(this.slide, { x: 0 }, { duration: 400, ease: "OutQuint" });
    }

    private tick(dt: number): void {
        for (const m of this.meters) m.tick(dt);
        if (this.hiding) return;
        const hovered = this.mute.hovered || this.meters.some((m) => m.hovered);
        this.idle = hovered ? 0 : this.idle + dt;
        if (this.idle > HIDE_AFTER) {
            this.hiding = true;
            this.fadeOut(FADE_OUT_DURATION);
        }
    }

    protected override onResize(w: number, h: number): void {
        // Flipped ramp: transparent toward the centre, dark at the edge.
        const tex = this.shade.texture;
        this.shade.scale.set(-SHADE_WIDTH / tex.width, h / tex.height);
        this.shade.position.set(w, 0);

        const total = SIDE_METER_SIZE + MASTER_METER_SIZE + SIDE_METER_SIZE + SPACING * 2;
        const scale = Math.min(1, (h - 60) / total);
        // Meter centres share x = 0 (stack-local), stacked top to bottom.
        let y = 0;
        for (const m of this.meters) {
            m.position.set(0, y + m.h / 2);
            y += m.h + SPACING;
        }
        this.mute.position.set(
            -MASTER_METER_RADIUS - MUTE_BUTTON_GAP - MUTE_BUTTON_SIZE,
            this.masterMeter.y - MUTE_BUTTON_RADIUS
        );
        this.stack.scale.set(scale);
        this.stack.pivot.set(0, total / 2);
        this.stack.position.set(w - MARGIN - MASTER_METER_RADIUS * scale, h / 2);
    }
}
