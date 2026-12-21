import { Container, Graphics, Sprite, Texture } from "pixi.js";
import type { HitWindows } from "@/beatmap/difficultyFormulas";
import { Easing } from "@/core/easing";
import { clamp } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { hitErrorColour } from "@/gameplay/hud/hitErrorColour";
import { TIMED_HIT_RESULTS } from "@/gameplay/scoring/ScoreProcessor";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { Colors } from "@/ui/theme";

/** lazer's LegacySkin.STABLE_MAGIC_SCALE_FACTOR. */
const MAGIC = 1.6;
const BAR_HEIGHT = 3;
/** The strip is this many window-bar heights tall. */
const HEIGHT_IN_BARS = 4;
const HEIGHT = BAR_HEIGHT * HEIGHT_IN_BARS * MAGIC;
const POOL = 50;
/** Judgement lines appear at 0.4 alpha and fade out over 10 s. */
const LINE_ALPHA = 0.4;
const LINE_LIFE = 10000;
const ARROW_DURATION = 800;
/** The centre line's width (lazer units before the 1.6× magic scale) and colour. */
const CENTRE_LINE_WIDTH = 1.5;
const CENTRE_LINE_COLOUR = Colors.white;
/** A judgement line's width, lazer units. */
const LINE_WIDTH = 3;
/** The average arrow: width and height before its scale, the scale, and its colour. */
const ARROW_WIDTH = 17;
const ARROW_HEIGHT = 8;
const ARROW_SCALE = 0.6;
const ARROW_COLOUR = Colors.white;
/** Relative positions run from minus this (left edge) to this (right edge). */
const MAX_RELATIVE_POSITION = 0.5;
/** The arrow's running average: the share kept from the previous average and the share of each new hit. */
const FLOATING_ERROR_DECAY = 0.8;
const FLOATING_ERROR_WEIGHT = 0.2;

interface Line {
    sprite: Sprite;
    at: number;
}

/**
 * lazer's LegacyBarHitErrorMeter (stable's ScoreMeterError), the hit
 * error meter of the legacy HUD layout: a translucent black strip with
 * the meh/ok/great windows as centred bars (1.6 units per ms of window), a
 * centre line, an additive line per hit fading over 10 s, and an arrow
 * easing to a running average. Units are lazer's; the origin is the
 * meter's bottom centre (lazer anchors it at the screen's bottom centre).
 */
export class LegacyBarHitErrorMeter extends Container {
    private readonly lines: Line[] = [];
    private readonly arrow = new Graphics();
    private readonly halfWidth: number;
    /** The widest hit window in ms (at least 1), which spans the meter's half-width. */
    private readonly widestWindow: number;
    private next = 0;
    private clock = 0;
    private floatingError = 0;
    private arrowFrom = 0;
    private arrowTo = 0;
    private arrowAt = -1e9;

    constructor(private readonly windows: HitWindows) {
        super();
        this.eventMode = "none";
        this.widestWindow = Math.max(1, windows.great, windows.ok, windows.meh);
        const width = this.widestWindow * MAGIC;
        this.halfWidth = width / 2;
        const bars = new Graphics();
        bars.rect(-width / 2, -HEIGHT, width, HEIGHT).fill({ color: Colors.black, alpha: 0.6 });
        // Widest first, so the narrower windows draw on top (lazer's window order).
        const barHeight = BAR_HEIGHT * MAGIC;
        for (const judgement of TIMED_HIT_RESULTS.toReversed()) {
            const barWidth = windows[judgement] * MAGIC;
            bars.rect(-barWidth / 2, -HEIGHT / 2 - barHeight / 2, barWidth, barHeight).fill(Colors[judgement]);
        }
        bars.rect((-CENTRE_LINE_WIDTH / 2) * MAGIC, -HEIGHT, CENTRE_LINE_WIDTH * MAGIC, HEIGHT).fill(
            CENTRE_LINE_COLOUR
        );
        this.addChild(bars);
        for (let i = 0; i < POOL; i++) {
            const s = new Sprite(Texture.WHITE);
            s.anchor.set(ANCHOR_CENTRE);
            s.setSize(LINE_WIDTH, HEIGHT);
            s.y = -HEIGHT / 2;
            s.blendMode = "add";
            s.visible = false;
            this.lines.push({ sprite: s, at: -1e9 });
            this.addChild(s);
        }
        // A downward triangle hanging from the top edge.
        const aw = ARROW_WIDTH * ARROW_SCALE;
        const ah = ARROW_HEIGHT * ARROW_SCALE;
        this.arrow.poly([-aw / 2, 0, aw / 2, 0, 0, ah]).fill(ARROW_COLOUR);
        this.arrow.y = -HEIGHT;
        this.addChild(this.arrow);
    }

    /** Its box in lazer units (origin bottom centre). */
    get box(): { x: number; y: number; w: number; h: number } {
        return { x: -this.halfWidth, y: -HEIGHT, w: this.halfWidth * 2, h: HEIGHT };
    }

    /** -0.5..0.5 across the meter (lazer's getRelativeJudgementPosition). */
    private relative(error: number): number {
        return clamp(error / this.widestWindow / 2, -MAX_RELATIVE_POSITION, MAX_RELATIVE_POSITION);
    }

    add(error: number): void {
        const line = elementAt(this.lines, this.next);
        this.next = (this.next + 1) % POOL;
        const rel = this.relative(error);
        line.sprite.tint = hitErrorColour(error, this.windows);
        line.sprite.x = rel * this.halfWidth * 2;
        line.sprite.alpha = LINE_ALPHA;
        line.sprite.visible = true;
        line.at = this.clock;
        this.floatingError = this.floatingError * FLOATING_ERROR_DECAY + rel * FLOATING_ERROR_WEIGHT;
        this.arrowFrom = this.arrow.x / (this.halfWidth * 2);
        this.arrowTo = this.floatingError;
        this.arrowAt = this.clock;
    }

    update(dt: number): void {
        this.clock += dt;
        for (const l of this.lines) {
            if (!l.sprite.visible) continue;
            const age = this.clock - l.at;
            if (age >= LINE_LIFE) l.sprite.visible = false;
            else l.sprite.alpha = LINE_ALPHA * (1 - age / LINE_LIFE);
        }
        const t = Math.min(1, (this.clock - this.arrowAt) / ARROW_DURATION);
        this.arrow.x = (this.arrowFrom + (this.arrowTo - this.arrowFrom) * Easing.Out(t)) * this.halfWidth * 2;
    }
}
