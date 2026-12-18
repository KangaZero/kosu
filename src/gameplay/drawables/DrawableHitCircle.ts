import { Container } from "pixi.js";
import type { PlayableCircle } from "@/beatmap/types";
import {
    ApproachCircle,
    approachAlpha,
    CirclePiece,
    comboColor,
    type DrawableContext,
    hitAnimationShown,
    MISS_FADE,
} from "@/gameplay/drawables/context";
import type { CircleState } from "@/gameplay/GameplayRules";

/**
 * lazer's hit circle shake (ShakeContainer with ShakeDuration 30): one
 * swing, from one side to the other, takes this long (ms).
 */
const SHAKE_SWING_DURATION = 30;
/** The whole shake lasts this many swings: half out, three across, half back. */
const SHAKE_SWINGS = 4;
/** The whole shake (ms). */
const SHAKE_DURATION = SHAKE_SWING_DURATION * SHAKE_SWINGS;
/** How far the shake moves either side, in osu! px (lazer's shakeMagnitude). */
const SHAKE_AMPLITUDE = 8;

/**
 * Shake on note lock / early clicks. lazer chains sine-eased moves to +8,
 * −8, +8, −8 and back to 0; together they are exactly this sine, at full
 * amplitude throughout.
 */
export function shakeOffset(time: number, shakeAt: number): number {
    const elapsed = time - shakeAt;
    if (elapsed < 0 || elapsed > SHAKE_DURATION) return 0;
    return Math.sin((elapsed / SHAKE_SWING_DURATION) * Math.PI) * SHAKE_AMPLITUDE;
}

export interface Drawable extends Container {
    readonly index: number;
    /** Update for song time; returns false once it can be removed. */
    updateAt(time: number): boolean;
}

export class DrawableHitCircle extends Container implements Drawable {
    readonly index: number;
    private readonly piece: CirclePiece;
    private readonly approach: ApproachCircle;
    private lastAlpha = 1;

    constructor(
        private readonly ctx: DrawableContext,
        private readonly h: PlayableCircle,
        private readonly hiddenApplies: boolean
    ) {
        super();
        this.index = h.index;
        this.position.set(h.x, h.y);
        this.piece = new CirclePiece(ctx, h, true);
        this.addChild(this.piece);
        this.approach = new ApproachCircle(ctx, comboColor(ctx, h));
        if (!(ctx.hideApproachCircles && hiddenApplies)) ctx.approachLayer.addChild(this.approach);
        this.eventMode = "none";
    }

    updateAt(time: number): boolean {
        const ctx = this.ctx,
            h = this.h;
        const s = ctx.rules.states[h.index] as CircleState;
        this.x = h.x + shakeOffset(time, s.shakeAt);
        if (s.result === null || time < s.judgedAt) {
            const a = approachAlpha(ctx, time, h.time, ctx.hidden && this.hiddenApplies);
            this.lastAlpha = a;
            this.piece.showIdle(a, time);
            this.approach.showAt(ctx, time, h.time, this.x, h.y);
            return true;
        }
        const dt = time - s.judgedAt;
        this.approach.visible = false;
        if (s.result === "miss") return this.piece.showMiss(dt, this.lastAlpha) || dt < MISS_FADE;
        if (!hitAnimationShown(time, s.judgedAt, ctx.instafadeCircles)) {
            this.piece.visible = false;
            return false;
        }
        return this.piece.showHit(dt, time);
    }

    override destroy(): void {
        this.approach.destroy();
        super.destroy({ children: true });
    }
}
