import { Container, Graphics, type Renderer } from "pixi.js";
import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from "@/beatmap/processing";
import type { PlayableBeatmap } from "@/beatmap/types";
import { elementAt } from "@/core/typeHelpers";
import {
    cappedFrames,
    DEGREES_PER_HALF_TURN,
    type DrawableContext,
    fromDefaultSkin,
    legacyScale,
    MIN_VISIBLE_ALPHA,
    makeKiaiFlash,
    makeLegacyKiaiFlash,
    NO_TINT,
    OBJECT_SIZE,
} from "@/gameplay/drawables/context";
import { type Drawable, DrawableHitCircle } from "@/gameplay/drawables/DrawableHitCircle";
import { DrawableSlider } from "@/gameplay/drawables/DrawableSlider";
import { DrawableSpinner } from "@/gameplay/drawables/DrawableSpinner";
import { FollowPoints } from "@/gameplay/drawables/FollowPoints";
import { Judgements } from "@/gameplay/drawables/Judgements";
import type { GameplayRules } from "@/gameplay/GameplayRules";
import { SliderResources } from "@/graphics/slider/SliderRenderer";
import { LEGACY_SLIDER_PROFILE } from "@/graphics/slider/sliderGeometry";
import type { SkinChain } from "@/skin/SkinChain";
import { Colors } from "@/ui/theme";

/** The spinner fade cover reaches this many playfield widths and heights past each edge (far past any screen edge). */
const SPINNER_FADE_MARGIN_PLAYFIELDS = 8;
/** The spinner fade cover's whole width and height, in playfields: both margins and the playfield itself. */
const SPINNER_FADE_SPAN_PLAYFIELDS = SPINNER_FADE_MARGIN_PLAYFIELDS * 2 + 1;
/** The colour osu!stable's SpinnerFadePlayfield darkens the screen towards. */
const SPINNER_FADE_COLOR = Colors.black;
/** How many hit object kinds there are (circle, slider, spinner): the warm-up draws one of each. */
const HIT_OBJECT_KIND_COUNT = 3;
/** The warm-up draws every judgement this many ms into its animation. */
const WARM_UP_JUDGEMENT_TIME = 50;
/**
 * lazer's fail animation: each object spins to a random angle within
 * ±FAIL_SPIN_MAX_DEGREES (a FAIL_SPIN_RANGE_DEGREES spread) and falls
 * FAIL_DROP_DISTANCE osu! px.
 */
const FAIL_SPIN_MAX_DEGREES = 90;
const FAIL_SPIN_RANGE_DEGREES = FAIL_SPIN_MAX_DEGREES * 2;
const FAIL_DROP_DISTANCE = 400;

export interface PlayfieldOptions {
    renderer: Renderer;
    /** The skins in effect (beatmap → selected → default). */
    skin: SkinChain;
    beatmap: PlayableBeatmap;
    rules: GameplayRules;
    /** Hidden's object fading (off with HD's "Only fade approach circles"). */
    hidden: boolean;
    /** lazer's IHidesApproachCircles (Hidden). */
    hideApproachCircles: boolean;
    hideNumbers: boolean;
    hideFollowPoints: boolean;
    snakingIn: boolean;
    snakingOut: boolean;
    /** Initial "Kiai flashes on hit objects" value (live via `kiaiFlashes`). */
    kiaiFlashes: boolean;
    /** Initial "Instant fade hit circles" / "Instant fade sliders" values (live via `instafade`). */
    instafadeCircles: boolean;
    instafadeSliders: boolean;
}

/**
 * The 512×384 osu! playfield. Objects are created shortly before they
 * appear and destroyed once their last animation ends, so a long map only
 * ever holds the handful of objects on screen. Earlier objects draw above
 * later ones; approach circles, lighting and judgements draw above all.
 */
export class Playfield extends Container {
    readonly ctx: DrawableContext;
    readonly judgements: Judgements;
    private readonly followPoints: FollowPoints | null;
    private readonly objectLayer = new Container();
    private readonly approachLayer = new Container();
    private readonly sliderResources: SliderResources;
    private readonly active: Drawable[] = [];
    /** Per-object fail state: random spin and the transform it started from. */
    private readonly failState = new Map<Drawable, { spin: number; x: number; y: number }>();
    private next = 0;
    private readonly offNested: () => void;
    /**
     * osu!stable's SpinnerFadePlayfield (skin.ini): the screen behind the
     * playfield goes black while a spinner shows, fading with the spinner.
     * The player puts it under everything else on the playfield's layer.
     */
    readonly spinnerFade = new Graphics();
    private readonly fadeForSpinners: boolean;

    constructor(private readonly o: PlayfieldOptions) {
        super();
        this.eventMode = "none";
        const b = o.beatmap;
        const d = b.difficulty;
        // kosu's own skin can change the body's profile (its skin options).
        this.sliderResources = new SliderResources(
            o.renderer,
            b.comboColors,
            b.data.sliderTrackOverride,
            b.data.sliderBorder,
            o.skin.kosuExtras()?.slider ?? LEGACY_SLIDER_PROFILE
        );
        this.ctx = {
            skin: o.skin,
            beatmap: b,
            rules: o.rules,
            sliders: this.sliderResources,
            approachLayer: this.approachLayer,
            radius: d.circleRadius,
            preempt: d.preempt,
            fadeIn: d.fadeIn,
            hidden: o.hidden,
            hideApproachCircles: o.hideApproachCircles,
            hideNumbers: o.hideNumbers,
            snakingIn: o.snakingIn,
            snakingOut: o.snakingOut,
            pixelsPerUnit: 1,
            kiaiFlashes: o.kiaiFlashes,
            kiaiFlash: () => 0,
            legacyKiaiFlash: makeLegacyKiaiFlash(b),
            instafadeCircles: o.instafadeCircles,
            instafadeSliders: o.instafadeSliders,
        };
        const ctx = this.ctx;
        ctx.kiaiFlash = makeKiaiFlash(b, () => ctx.kiaiFlashes);
        // lazer's legacy follow point: an animation (followpoint-0…) at the skin's frame rate,
        // cropped to a circle diameter by a radius.
        const fpFrames = cappedFrames(o.skin.frames("followpoint"), OBJECT_SIZE, OBJECT_SIZE / 2);
        const fp = fpFrames[0] ?? null;
        // Built even when hidden: "Hide follow points" applies live.
        this.followPoints = !fp
            ? null
            : new FollowPoints(
                  b,
                  fpFrames,
                  o.skin.frameDuration(fpFrames.length),
                  d.preempt,
                  d.fadeIn,
                  legacyScale(d.circleRadius, fp),
                  fromDefaultSkin(o.skin, "followpoint", true)
              );
        this.judgements = new Judgements(o.skin, d.circleRadius);
        this.fadeForSpinners = o.skin.config("spinnerFadePlayfield");
        // Far past any screen edge in playfield units.
        this.spinnerFade
            .rect(
                -PLAYFIELD_WIDTH * SPINNER_FADE_MARGIN_PLAYFIELDS,
                -PLAYFIELD_HEIGHT * SPINNER_FADE_MARGIN_PLAYFIELDS,
                PLAYFIELD_WIDTH * SPINNER_FADE_SPAN_PLAYFIELDS,
                PLAYFIELD_HEIGHT * SPINNER_FADE_SPAN_PLAYFIELDS
            )
            .fill(SPINNER_FADE_COLOR);
        this.spinnerFade.eventMode = "none";
        this.spinnerFade.visible = false;
        if (this.followPoints) {
            this.followPoints.visible = !o.hideFollowPoints;
            this.addChild(this.followPoints);
        }
        // New-style skin judgements (and their particles) sit under the objects, like lazer's.
        this.addChild(this.judgements.below, this.objectLayer, this.approachLayer, this.judgements);
        // Slider heads, ticks and repeats show slider point judgements when the skin has them.
        this.offNested = o.rules.nestedJudged.add((index, ev, hit) => {
            if (ev.kind === "tail") {
                // lazer shows a missed tail (IgnoreMiss); classic sliders (stable) show no tail judgement.
                if (!hit && o.rules.mechanics === "lazer") this.judgements.addTailMiss(ev.x, ev.y, ev.time);
                return;
            }
            // lazer judges the head like a hit circle (shown as the slider's judgement).
            if (ev.kind === "head" && o.rules.mechanics === "lazer") return;
            const state = elementAt(o.rules.states, index);
            const time =
                ev.kind !== "head"
                    ? ev.time
                    : hit && state.kind === "slider"
                      ? state.headAt
                      : ev.time + o.rules.hitWindows.meh;
            this.judgements.addNested(hit, ev.x, ev.y, time, ev.kind === "tick");
        });
    }

    /** Device pixels per osu! pixel, for slider body texture resolution. */
    setPixelsPerUnit(v: number): void {
        this.ctx.pixelsPerUnit = v;
    }

    /** "Kiai flashes on hit objects", applied live. */
    set kiaiFlashes(v: boolean) {
        this.ctx.kiaiFlashes = v;
    }

    /** Snaking sliders, combo numbers (objects created from now on) and follow points, applied live. */
    setHitObjectOptions(o: {
        snakingIn: boolean;
        snakingOut: boolean;
        hideNumbers: boolean;
        hideFollowPoints: boolean;
    }): void {
        this.ctx.snakingIn = o.snakingIn;
        this.ctx.snakingOut = o.snakingOut;
        this.ctx.hideNumbers = o.hideNumbers;
        if (this.followPoints) this.followPoints.visible = !o.hideFollowPoints;
    }

    /** "Instant fade hit circles" and "Instant fade sliders", applied live. */
    setInstafade(circles: boolean, sliders: boolean): void {
        this.ctx.instafadeCircles = circles;
        this.ctx.instafadeSliders = sliders;
    }

    /**
     * Draw one object of each kind and every judgement once through
     * `render` (an offscreen render), then throw them away: textures,
     * glyph atlases, slider coverage targets and shader pipelines are all
     * created before gameplay is revealed instead of on the first object.
     */
    warmUp(render: () => void): void {
        const objs = this.o.beatmap.hitObjects;
        const seen = new Set<string>();
        const temp: Drawable[] = [];
        for (let index = 0; index < objs.length && seen.size < HIT_OBJECT_KIND_COUNT; index++) {
            const hitObject = elementAt(objs, index);
            if (seen.has(hitObject.kind)) continue;
            seen.add(hitObject.kind);
            const drawable = this.create(index);
            this.objectLayer.addChild(drawable);
            temp.push(drawable);
            drawable.updateAt(hitObject.kind === "circle" ? hitObject.time - this.ctx.preempt / 2 : hitObject.time + 1);
        }
        const first = elementAt(objs, 0);
        for (const r of ["great", "ok", "meh", "miss"] as const) this.judgements.add(r, first.x, first.y, 0, NO_TINT);
        this.judgements.update(WARM_UP_JUDGEMENT_TIME);
        render();
        for (const d of temp) d.destroy();
        this.judgements.clear();
    }

    update(time: number): void {
        const objs = this.o.beatmap.hitObjects;
        const preempt = this.ctx.preempt;
        while (this.next < objs.length && elementAt(objs, this.next).time - preempt <= time) {
            const d = this.create(this.next);
            // Later objects go underneath everything already on screen.
            this.objectLayer.addChildAt(d, 0);
            this.active.push(d);
            this.next++;
        }
        let spinnerFade = 0;
        for (let index = this.active.length - 1; index >= 0; index--) {
            const drawable = elementAt(this.active, index);
            if (!drawable.updateAt(time)) {
                this.active.splice(index, 1);
                drawable.destroy();
            } else if (drawable instanceof DrawableSpinner) spinnerFade = Math.max(spinnerFade, drawable.fadeAlpha);
        }
        this.spinnerFade.visible = this.fadeForSpinners && spinnerFade > MIN_VISIBLE_ALPHA;
        this.spinnerFade.alpha = spinnerFade;
        if (this.followPoints?.visible) this.followPoints.update(time);
        this.judgements.update(time);
    }

    /**
     * lazer's fail animation (FailAnimationContainer.dropOffScreen), `t`
     * 0..1 over its 2.5s: every object on screen falls 400px, spins to a
     * random ±90° and halves in size, while the objects fade out in the
     * first half.
     */
    failDrop(t: number): void {
        for (const d of this.active) {
            const c = d as unknown as Container;
            let f = this.failState.get(d);
            if (!f) {
                // Spin around the object's own centre without moving it at t = 0.
                const b = c.getLocalBounds();
                const cx = b.x + b.width / 2,
                    cy = b.y + b.height / 2;
                c.pivot.set(cx, cy);
                f = {
                    spin:
                        ((Math.random() * FAIL_SPIN_RANGE_DEGREES - FAIL_SPIN_MAX_DEGREES) * Math.PI) /
                        DEGREES_PER_HALF_TURN,
                    x: c.x + cx,
                    y: c.y + cy,
                };
                this.failState.set(d, f);
            }
            c.position.set(f.x, f.y + FAIL_DROP_DISTANCE * t);
            c.rotation = f.spin * t;
            c.scale.set(1 - t / 2);
        }
        const a = Math.max(0, 1 - t * 2);
        this.objectLayer.alpha = a;
        this.approachLayer.alpha = a;
        this.judgements.alpha = a;
        this.judgements.below.alpha = a;
        if (this.followPoints) this.followPoints.alpha = a;
    }

    private create(index: number): Drawable {
        const hitObject = elementAt(this.o.beatmap.hitObjects, index);
        // Hidden keeps the first object fully visible (lazer's IncreaseFirstObjectVisibility).
        const hiddenApplies = index > 0;
        switch (hitObject.kind) {
            case "circle":
                return new DrawableHitCircle(this.ctx, hitObject, hiddenApplies);
            case "slider":
                return new DrawableSlider(this.ctx, hitObject, hiddenApplies);
            case "spinner":
                return new DrawableSpinner(this.ctx, hitObject);
        }
    }

    override destroy(): void {
        this.offNested();
        for (const d of this.active) d.destroy();
        this.active.length = 0;
        super.destroy({ children: true });
        if (!this.spinnerFade.destroyed) this.spinnerFade.destroy();
        this.sliderResources.destroy();
    }
}
