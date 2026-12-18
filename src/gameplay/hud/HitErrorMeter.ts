import { Container, Graphics, Sprite, Texture } from "pixi.js";
import type { HitWindows } from "@/beatmap/difficultyFormulas";
import { clamp } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { hitErrorColour } from "@/gameplay/hud/hitErrorColour";
import { TIMED_HIT_RESULTS } from "@/gameplay/scoring/ScoreProcessor";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { Colors } from "@/ui/theme";

const POOL = 40;
/** The meter's own width across the meh window, in its own units (HUD components lay it out at this width). */
export const HIT_ERROR_METER_WIDTH = 220;
const TICK_LIFE = 3000;
/** Band opacity per judgement. */
const BAND_ALPHA = { great: 1, ok: 0.9, meh: 0.8 } as const;
/** How far the average arrow moves toward each new hit (exponential moving average weight). */
const AVERAGE_WEIGHT = 0.15;
/** Window band height, HUD units. */
const BAND_HEIGHT = 4;
/** The centre line's height and a tick's height, HUD units. */
const CENTRE_LINE_HEIGHT = 18;
const TICK_HEIGHT = 16;
/** A tick's alpha (0–1) when it appears; it fades to 0 over its life. */
const TICK_ALPHA = 0.8;
/** The average arrow (pointing down at the bar): tip and top heights above the centre, half its width, HUD units. */
const ARROW_TIP_HEIGHT = 10;
const ARROW_TOP_HEIGHT = 17;
const ARROW_HALF_WIDTH = 5;
/** The arrow closes `dt / this` of its gap to the average each frame (ms). */
const ARROW_FOLLOW_TIME = 120;

interface Tick {
    sprite: Sprite;
    at: number;
}

/**
 * Horizontal hit error meter (bottom centre, stable style): the meh/ok/great
 * windows as coloured bands, one tick per hit at its offset (early left,
 * late right) fading over a few seconds, and an arrow tracking the
 * running average.
 */
export class HitErrorMeter extends Container {
    private readonly bands = new Graphics();
    private readonly arrow = new Graphics();
    private readonly ticks: Tick[] = [];
    private next = 0;
    private average = 0;
    private hasAverage = false;
    private pxPerMs = 1;
    private clock = 0;

    constructor(private readonly windows: HitWindows) {
        super();
        this.eventMode = "none";
        this.addChild(this.bands);
        for (let i = 0; i < POOL; i++) {
            const s = new Sprite(Texture.WHITE);
            s.anchor.set(ANCHOR_CENTRE);
            s.visible = false;
            this.ticks.push({ sprite: s, at: -1e9 });
            this.addChild(s);
        }
        this.addChild(this.arrow);
    }

    /** Its box at `layout(HIT_ERROR_METER_WIDTH, 1)`: arrow top to centre line bottom (origin centre). */
    get box(): { x: number; y: number; w: number; h: number } {
        return {
            x: -HIT_ERROR_METER_WIDTH / 2,
            y: -ARROW_TOP_HEIGHT,
            w: HIT_ERROR_METER_WIDTH,
            h: ARROW_TOP_HEIGHT + CENTRE_LINE_HEIGHT / 2,
        };
    }

    /** `width` spans the meh window; origin is the meter's centre. */
    layout(width: number, unit: number): void {
        this.pxPerMs = width / 2 / this.windows.meh;
        const bands = this.bands;
        const bandHeight = BAND_HEIGHT * unit;
        bands.clear();
        // Widest first, so the narrower windows draw on top.
        for (const judgement of TIMED_HIT_RESULTS.toReversed()) {
            const halfWidth = this.windows[judgement] * this.pxPerMs;
            bands
                .rect(-halfWidth, -bandHeight / 2, halfWidth * 2, bandHeight)
                .fill({ color: Colors[judgement], alpha: BAND_ALPHA[judgement] });
        }
        bands.rect(-1 * unit, (-CENTRE_LINE_HEIGHT / 2) * unit, 2 * unit, CENTRE_LINE_HEIGHT * unit).fill(Colors.white);
        for (const t of this.ticks) t.sprite.setSize(2 * unit, TICK_HEIGHT * unit);
        this.arrow
            .clear()
            .poly([
                0,
                -ARROW_TIP_HEIGHT * unit,
                -ARROW_HALF_WIDTH * unit,
                -ARROW_TOP_HEIGHT * unit,
                ARROW_HALF_WIDTH * unit,
                -ARROW_TOP_HEIGHT * unit,
            ])
            .fill(Colors.white);
    }

    add(error: number): void {
        const tick = elementAt(this.ticks, this.next);
        this.next = (this.next + 1) % POOL;
        const clampedError = clamp(error, -this.windows.meh, this.windows.meh);
        tick.sprite.tint = hitErrorColour(error, this.windows);
        tick.sprite.x = clampedError * this.pxPerMs;
        tick.at = this.clock;
        tick.sprite.visible = true;
        this.average = this.hasAverage
            ? this.average * (1 - AVERAGE_WEIGHT) + clampedError * AVERAGE_WEIGHT
            : clampedError;
        this.hasAverage = true;
    }

    update(dt: number): void {
        this.clock += dt;
        for (const t of this.ticks) {
            if (!t.sprite.visible) continue;
            const age = this.clock - t.at;
            if (age > TICK_LIFE) t.sprite.visible = false;
            else t.sprite.alpha = TICK_ALPHA * (1 - age / TICK_LIFE);
        }
        this.arrow.visible = this.hasAverage;
        this.arrow.x += (this.average * this.pxPerMs - this.arrow.x) * Math.min(1, dt / ARROW_FOLLOW_TIME);
    }
}
