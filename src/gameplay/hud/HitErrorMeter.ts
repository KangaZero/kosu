import { Container, Graphics, Sprite, Texture } from "pixi.js";
import type { HitWindows } from "@/beatmap/difficultyFormulas";
import { clamp } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { hitErrorColour } from "@/gameplay/hud/hitErrorColour";
import { TIMED_HIT_RESULTS } from "@/gameplay/scoring/ScoreProcessor";
import { Colors } from "@/ui/theme";

const POOL = 40;
const TICK_LIFE = 3000;
/** Band opacity per judgement. */
const BAND_ALPHA = { great: 1, ok: 0.9, meh: 0.8 } as const;
/** How far the average arrow moves toward each new hit (exponential moving average weight). */
const AVERAGE_WEIGHT = 0.15;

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
            s.anchor.set(0.5);
            s.visible = false;
            this.ticks.push({ sprite: s, at: -1e9 });
            this.addChild(s);
        }
        this.addChild(this.arrow);
    }

    /** Its box at `layout(220, 1)` (origin centre). */
    get box(): { x: number; y: number; w: number; h: number } {
        return { x: -110, y: -17, w: 220, h: 26 };
    }

    /** `width` spans the meh window; origin is the meter's centre. */
    layout(width: number, unit: number): void {
        this.pxPerMs = width / 2 / this.windows.meh;
        const bands = this.bands;
        const bandHeight = 4 * unit;
        bands.clear();
        // Widest first, so the narrower windows draw on top.
        for (const judgement of TIMED_HIT_RESULTS.toReversed()) {
            const halfWidth = this.windows[judgement] * this.pxPerMs;
            bands
                .rect(-halfWidth, -bandHeight / 2, halfWidth * 2, bandHeight)
                .fill({ color: Colors[judgement], alpha: BAND_ALPHA[judgement] });
        }
        bands.rect(-1 * unit, -9 * unit, 2 * unit, 18 * unit).fill(0xffffff);
        for (const t of this.ticks) t.sprite.setSize(2 * unit, 16 * unit);
        this.arrow
            .clear()
            .poly([0, -10 * unit, -5 * unit, -17 * unit, 5 * unit, -17 * unit])
            .fill(0xffffff);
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
            else t.sprite.alpha = 0.8 * (1 - age / TICK_LIFE);
        }
        this.arrow.visible = this.hasAverage;
        this.arrow.x += (this.average * this.pxPerMs - this.arrow.x) * Math.min(1, dt / 120);
    }
}
