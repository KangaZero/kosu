import { Container, type Sprite, Texture } from "pixi.js";
import type { PlayableSpinner } from "@/beatmap/types";
import { clamp01 } from "@/core/math";
import {
    type DrawableContext,
    ease,
    fromDefaultSkin,
    legacyVersion,
    MIN_VISIBLE_ALPHA,
    sprite,
} from "@/gameplay/drawables/context";
import type { Drawable } from "@/gameplay/drawables/DrawableHitCircle";
import {
    LegacyNewStyleSpinner,
    LegacyOldStyleSpinner,
    SPINNER_TOP_OFFSET,
    SPRITE_SCALE,
    type SpinnerBody,
    type SpinnerFrame,
    spinnerStyle,
    WINDOW_TOP,
} from "@/gameplay/drawables/LegacySpinnerBody";
import { LegacySpriteText } from "@/gameplay/drawables/LegacySpriteText";
import type { SpinnerState } from "@/gameplay/GameplayRules";

/** lazer DrawableSpinner.fade_out_duration, from the judgement. */
const FADE_OUT = 240;
/** LegacySpinner.spm_hide_offset: the RPM counter slides up this far while fading in. */
const SPM_HIDE_OFFSET = 50;
/** How long Version 1 skins' spinner-osu takes to fade once the spinner is gone (an estimate: stable's timing isn't documented). */
const OSU_TEXT_FADE = 600;
/** Prompt and counter positions: stable window-space y below the spinner's top offset, in px. */
const BONUS_COUNTER_Y = 299;
const SPIN_PROMPT_Y = 335;
const CLEAR_PROMPT_Y = 115;
/** spinner-rpm and its counter: x from the spinner centre and window-space y (from the window's top), in px. */
const SPM_BACKGROUND_X = -87;
const SPM_BACKGROUND_Y = 445;
const SPM_COUNTER_X = 80;
const SPM_COUNTER_Y = 448;
/** The RPM counter's size relative to SPRITE_SCALE. */
const SPM_COUNTER_SCALE = 0.9;
/**
 * spinner-spin fades out over the spinner's last SPIN_PROMPT_FADE_OUT ms (or
 * all of it, if shorter), or over SPIN_FIRST_SPIN_FADE ms from the first full spin.
 */
const SPIN_PROMPT_FADE_OUT = 400;
const SPIN_FIRST_SPIN_FADE = 300;
/**
 * spinner-clear: fades in over CLEAR_FADE_IN (ms), starting at least that
 * long before the judgement, while scaling CLEAR_START_SCALE → CLEAR_DIP_SCALE
 * over CLEAR_DIP_DURATION (ms) and growing by CLEAR_SETTLE_GROWTH (back to 1)
 * over CLEAR_SETTLE_DURATION (ms); fades out over the last CLEAR_FADE_OUT (ms).
 */
const CLEAR_FADE_IN = 400;
const CLEAR_START_SCALE = 2;
const CLEAR_DIP_SCALE = 0.8;
const CLEAR_DIP_DURATION = 240;
const CLEAR_SETTLE_GROWTH = 0.2;
const CLEAR_SETTLE_DURATION = 160;
const CLEAR_FADE_OUT = 50;
/** Score each bonus spin is worth, as the bonus counter shows it. */
const BONUS_SPIN_SCORE = 1000;
/**
 * The bonus counter fades out over BONUS_FADE (ms) while shrinking from
 * BONUS_START_SCALE to BONUS_END_SCALE (× SPRITE_SCALE).
 */
const BONUS_FADE = 800;
const BONUS_START_SCALE = 2;
const BONUS_END_SCALE = 1.28;

/**
 * A spinner skinned like osu! (lazer's LegacySpinner and its two
 * subclasses): a new-style (spinner-glow/bottom/top/middle/middle2) or
 * old-style (spinner-background/circle/metre) body, chosen per skin like
 * lazer's OsuLegacySkinTransformer, plus the shared spinner-approachcircle,
 * spinner-spin and spinner-clear prompts, the spinner-rpm counter and
 * the bonus counter in the skin's score font.
 *
 * Version 1 skins with spinner-osu (osu!stable's old "osu!" text) show it
 * where the spinner was once a cleared spinner has faded out.
 *
 * Everything is a function of song time and the rules' SpinnerState; the
 * only memory is when the spinner was completed, first spun and last gave
 * bonus (the rules keep totals only), which is forgotten on rewind.
 */
export class DrawableSpinner extends Container implements Drawable {
    readonly index: number;
    private readonly body: SpinnerBody;
    private readonly spin: Sprite;
    private readonly clear: Sprite;
    private readonly clearScale: number;
    private readonly bonusCounter: LegacySpriteText;
    private readonly spmBackground: Sprite;
    private readonly spmCounter: LegacySpriteText;
    private readonly frame: SpinnerFrame;
    /** The spinner's own parts (body and prompts), faded together. */
    private readonly parts = new Container();
    private readonly osuText: Sprite | null = null;
    /** The body's opacity this frame (0 when gone): how far osu!stable's SpinnerFadePlayfield darkens the screen. */
    fadeAlpha = 0;
    private completedAt = Infinity;
    private firstSpinAt = Infinity;
    private lastBonus = 0;
    private bonusAt = -Infinity;

    constructor(
        private readonly ctx: DrawableContext,
        private readonly h: PlayableSpinner
    ) {
        super();
        this.index = h.index;
        this.eventMode = "none";
        this.position.set(h.x, h.y);
        const chain = ctx.skin;
        this.body = spinnerStyle(chain) === "old" ? new LegacyOldStyleSpinner(chain) : new LegacyNewStyleSpinner(chain);
        // HD hides the spinner's approach circle (lazer OsuModHidden.hideSpinner).
        if (this.body.approachCircle && ctx.hideApproachCircles) this.body.approachCircle.visible = false;

        const skinSprite = (name: string, anchor = 0.5): Sprite => {
            const t = chain.texture(name);
            return sprite(t?.texture ?? Texture.EMPTY, SPRITE_SCALE * (t?.scale ?? 1), anchor);
        };
        // stable window-space y (below the spinner's top offset) → local y.
        const y = (stableY: number) => WINDOW_TOP + SPINNER_TOP_OFFSET + stableY;

        this.bonusCounter = new LegacySpriteText(chain, "scorePrefix");
        this.bonusCounter.y = y(BONUS_COUNTER_Y);
        this.bonusCounter.alpha = 0;
        this.spmBackground = skinSprite("spinner-rpm", 0);
        this.spmBackground.x = SPM_BACKGROUND_X;
        this.spmCounter = new LegacySpriteText(chain, "scorePrefix", 1, 0);
        this.spmCounter.scale.set(SPRITE_SCALE * SPM_COUNTER_SCALE);
        this.spmCounter.x = SPM_COUNTER_X;
        this.spin = skinSprite("spinner-spin");
        this.spin.y = y(SPIN_PROMPT_Y);
        this.clear = skinSprite("spinner-clear");
        this.clear.y = y(CLEAR_PROMPT_Y);
        this.clearScale = this.clear.scale.x;
        // The shared parts sit in front of the body (Depth = float.MinValue).
        const front = new Container();
        front.addChild(this.bonusCounter, this.spmBackground, this.spmCounter, this.spin, this.clear);
        this.parts.addChild(this.body, front);
        this.addChild(this.parts);
        // stable: Version 1 skins only ("Beatmap skinnable if the player skin is using v1.0").
        if (legacyVersion(chain) < 2 && chain.texture("spinner-osu") && !fromDefaultSkin(chain, "spinner-osu")) {
            this.osuText = skinSprite("spinner-osu");
            this.osuText.visible = false;
            this.addChild(this.osuText);
        }

        this.frame = { time: 0, start: h.time, end: h.endTime, progress: 0, rotation: 0, bonusAt: -Infinity };
    }

    updateAt(time: number): boolean {
        const ctx = this.ctx,
            h = this.h;
        const s = ctx.rules.states[h.index] as SpinnerState;
        const fadeIn = Math.max(1, ctx.fadeIn);
        // lazer's HitStateUpdateTime: the judgement, or the end time until then.
        const judged = s.result !== null ? s.judgedAt : h.endTime;
        const gone = judged + FADE_OUT;
        const osuText = this.osuText && s.result !== null && s.result !== "miss" ? this.osuText : null;
        if (time > gone + (osuText ? OSU_TEXT_FADE : 0)) {
            this.fadeAlpha = 0;
            return false;
        }
        this.observe(time, s);

        // The body fades in over TimeFadeIn before the start (LegacyNew/OldStyleSpinner);
        // the whole spinner fades out over 240ms from the judgement (DrawableSpinner).
        let alpha = clamp01((time - (h.time - fadeIn)) / fadeIn);
        if (time > judged) alpha *= 1 - clamp01((time - judged) / FADE_OUT);
        this.fadeAlpha = alpha;
        this.parts.visible = alpha > MIN_VISIBLE_ALPHA;
        this.parts.alpha = alpha;
        if (this.osuText) {
            this.osuText.visible = !!osuText && time >= gone;
            this.osuText.alpha = 1 - clamp01((time - gone) / OSU_TEXT_FADE);
        }
        this.visible = this.parts.visible || this.osuText?.visible === true;
        if (!this.parts.visible) return true;

        const f = this.frame;
        f.time = time;
        f.progress = s.required > 0 ? clamp01(s.progress / s.required) : 1;
        f.rotation = s.rotation;
        f.bonusAt = this.bonusAt;
        this.body.update(f);
        this.body.approachCircle?.update(f);

        this.updateSpm(time, s, fadeIn);
        this.updateSpin(time, judged, fadeIn);
        this.updateClear(time, judged);
        this.updateBonus(time);
        return true;
    }

    /** Remember when things happened (the rules only keep totals); forget them on rewind. */
    private observe(time: number, s: SpinnerState): void {
        const progress = s.required > 0 ? s.progress / s.required : 1;
        // lazer's Result.TimeCompleted (only checked from the start time on).
        if (progress >= 1 && time >= this.h.time) this.completedAt = Math.min(this.completedAt, time);
        else this.completedAt = Infinity;
        if (s.spinsAwarded > 0) this.firstSpinAt = Math.min(this.firstSpinAt, time);
        else this.firstSpinAt = Infinity;
        // Spins beyond required + 1 are bonus (GameplayRules.updateSpinner).
        const bonus = Math.max(0, s.spinsAwarded - Math.floor(s.required / (Math.PI * 2) + 1));
        if (bonus > this.lastBonus) this.bonusAt = time;
        else if (bonus < this.lastBonus) this.bonusAt = -Infinity;
        this.lastBonus = bonus;
    }

    /** spinner-rpm and its counter slide up 50px over TimeFadeIn before the start (Out). */
    private updateSpm(time: number, s: SpinnerState, fadeIn: number): void {
        const offset = SPM_HIDE_OFFSET * (1 - ease.Out(clamp01((time - (this.h.time - fadeIn)) / fadeIn)));
        this.spmBackground.y = WINDOW_TOP + SPM_BACKGROUND_Y + offset;
        this.spmCounter.y = WINDOW_TOP + SPM_COUNTER_Y + offset;
        this.spmCounter.text = String(Math.trunc(s.rpm));
    }

    /**
     * spinner-spin fades in over the last half of TimeFadeIn and out over
     * the last min(400, duration) ms; the first full spin (lazer's first
     * spinner tick) fades it out over 300ms instead, replacing the later
     * fade (osu-framework drops transforms that start after a new one).
     */
    private updateSpin(time: number, judged: number, fadeIn: number): void {
        const h = this.h;
        const fadeOutLength = Math.min(SPIN_PROMPT_FADE_OUT, h.duration);
        const base = (t: number): number =>
            t < judged - fadeOutLength
                ? clamp01((t - (h.time - fadeIn / 2)) / (fadeIn / 2))
                : 1 - clamp01((t - (judged - fadeOutLength)) / Math.max(1, fadeOutLength));
        const tick = this.firstSpinAt;
        this.spin.alpha = time >= tick ? base(tick) * (1 - clamp01((time - tick) / SPIN_FIRST_SPIN_FADE)) : base(time);
    }

    /**
     * spinner-clear on completion (lazer's LegacySpinner): fades in over
     * 400ms (Out) while scaling 2 → 0.8 (240ms, Out) → 1 (160ms), starting
     * at completion or 400ms before the end, whichever is earlier, so the
     * fade-in is done by the end at the latest; fades out over the last 50ms.
     */
    private updateClear(time: number, judged: number): void {
        if (time < this.completedAt) {
            this.clear.alpha = 0;
            return;
        }
        const start = Math.min(this.completedAt, judged - CLEAR_FADE_IN);
        const fade = (t: number) => ease.Out(clamp01((t - start) / CLEAR_FADE_IN));
        const d = time - start;
        const scale =
            d < CLEAR_DIP_DURATION
                ? CLEAR_START_SCALE + (CLEAR_DIP_SCALE - CLEAR_START_SCALE) * ease.Out(clamp01(d / CLEAR_DIP_DURATION))
                : CLEAR_DIP_SCALE + CLEAR_SETTLE_GROWTH * clamp01((d - CLEAR_DIP_DURATION) / CLEAR_SETTLE_DURATION);
        this.clear.scale.set(this.clearScale * scale);
        const fadeOutAt = judged - CLEAR_FADE_OUT;
        this.clear.alpha =
            time < fadeOutAt ? fade(time) : fade(fadeOutAt) * (1 - clamp01((time - fadeOutAt) / CLEAR_FADE_OUT));
    }

    /** Each bonus spin: the counter shows the bonus score, fading out (800ms, Out) as it shrinks 2 → 1.28 × SPRITE_SCALE. */
    private updateBonus(time: number): void {
        const c = this.bonusCounter;
        if (this.lastBonus <= 0 || time < this.bonusAt) {
            c.alpha = 0;
            return;
        }
        c.text = String(this.lastBonus * BONUS_SPIN_SCORE);
        const k = ease.Out(clamp01((time - this.bonusAt) / BONUS_FADE));
        c.alpha = 1 - k;
        c.scale.set(SPRITE_SCALE * (BONUS_START_SCALE + (BONUS_END_SCALE - BONUS_START_SCALE) * k));
    }
}
