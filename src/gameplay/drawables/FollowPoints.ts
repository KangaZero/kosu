import { Container, type Sprite } from "pixi.js";
import type { PlayableBeatmap } from "@/beatmap/types";
import { clamp01 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { ease, frameAt, sprite } from "@/gameplay/drawables/context";
import type { SkinTexture } from "@/skin/LegacySkin";

const SPACING = 32;
/** The first point's distance from the start object, in SPACINGs. */
const FIRST_POINT_SPACINGS = 1.5;
/** Each point slides into place from this fraction (0–1) of the connection's length behind its spot. */
const SLIDE_IN_FRACTION = 0.1;
/** Each point shrinks from this scale to 1× as it fades in. */
const POINT_START_SCALE = 1.5;

interface Point {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    rotation: number;
    fadeIn: number;
    fadeOut: number;
}

/**
 * Follow points between consecutive objects of a combo (lazer's
 * FollowPointConnection): each point slides into place as it fades in
 * ahead of the next object, and fades out as the cursor's path passes it.
 * All points are precomputed and drawn from a small sprite pool.
 *
 * An animated followpoint (followpoint-0, -1…) loops at the skin's
 * AnimationFramerate (or all frames over a second), each point's
 * animation starting when it starts fading in (lazer's FollowPoint is the
 * animation's time reference). Skin follow points draw normally; wosu!'s
 * default skin's are additive.
 */
export class FollowPoints extends Container {
    private readonly points: Point[] = [];
    private readonly pool: Sprite[] = [];
    private first = 0;

    constructor(
        beatmap: PlayableBeatmap,
        private readonly frames: SkinTexture[],
        private readonly frameLength: number,
        preempt: number,
        private readonly fadeInTime: number,
        private readonly scaleBase: number,
        private readonly additive: boolean
    ) {
        super();
        this.eventMode = "none";
        const objs = beatmap.hitObjects;
        for (let index = 0; index + 1 < objs.length; index++) {
            const previous = elementAt(objs, index);
            const next = elementAt(objs, index + 1);
            if (previous.kind === "spinner" || next.kind === "spinner" || next.newCombo) continue;
            const startX = previous.kind === "slider" ? previous.endX : previous.x;
            const startY = previous.kind === "slider" ? previous.endY : previous.y;
            const deltaX = next.x - startX,
                deltaY = next.y - startY;
            const distance = Math.hypot(deltaX, deltaY);
            const startTime = previous.endTime;
            const duration = next.time - startTime;
            const rotation = Math.atan2(deltaY, deltaX);
            for (let d = SPACING * FIRST_POINT_SPACINGS; d < distance - SPACING; d += SPACING) {
                const f = d / distance;
                const fadeOut = startTime + f * duration;
                this.points.push({
                    x0: startX + (f - SLIDE_IN_FRACTION) * deltaX,
                    y0: startY + (f - SLIDE_IN_FRACTION) * deltaY,
                    x1: startX + f * deltaX,
                    y1: startY + f * deltaY,
                    rotation,
                    fadeIn: fadeOut - preempt,
                    fadeOut,
                });
            }
        }
        this.points.sort((p, q) => p.fadeIn - q.fadeIn);
    }

    update(time: number): void {
        const fade = this.fadeInTime;
        const animated = this.frames.length > 1;
        // Points never come back once fully faded; advance the window start.
        while (this.first < this.points.length && time > elementAt(this.points, this.first).fadeOut + fade)
            this.first++;
        let used = 0;
        for (let index = this.first; index < this.points.length; index++) {
            const point = elementAt(this.points, index);
            if (point.fadeIn > time) break;
            if (time > point.fadeOut + fade) continue;
            const pointSprite = this.pool[used] ?? this.grow();
            used++;
            const fadeInProgress = clamp01((time - point.fadeIn) / fade);
            const eased = ease.OutQuint(fadeInProgress);
            pointSprite.visible = true;
            pointSprite.position.set(
                point.x0 + (point.x1 - point.x0) * eased,
                point.y0 + (point.y1 - point.y0) * eased
            );
            pointSprite.rotation = point.rotation;
            pointSprite.scale.set(this.scaleBase * (POINT_START_SCALE - (POINT_START_SCALE - 1) * eased));
            pointSprite.alpha = time < point.fadeOut ? fadeInProgress : 1 - clamp01((time - point.fadeOut) / fade);
            if (animated) {
                const frame = frameAt(this.frames, time - point.fadeIn, this.frameLength, true);
                if (pointSprite.texture !== frame.texture) pointSprite.texture = frame.texture;
            }
        }
        for (let index = used; index < this.pool.length; index++) elementAt(this.pool, index).visible = false;
    }

    private grow(): Sprite {
        // Only built with at least one frame (the playfield skips follow points otherwise).
        const pointSprite = sprite(elementAt(this.frames, 0).texture);
        if (this.additive) pointSprite.blendMode = "add";
        this.pool.push(pointSprite);
        this.addChild(pointSprite);
        return pointSprite;
    }
}
