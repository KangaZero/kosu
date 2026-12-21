import { BitmapText, Container, FillGradient, Graphics, Sprite, type Texture } from "pixi.js";
import { clamp01 } from "@/core/math";
import { tween } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import { RANK_CUTOFFS } from "@/gameplay/scoring/grades";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { isGradeLetterSized } from "@/screens/results/rankingLayout";
import { GRADE_SPACING, VIRTUAL_SS } from "@/screens/results/resultsMath";
import type { SkinTexture } from "@/skin/LegacySkin";
import { opaqueBounds } from "@/skin/opaqueBounds";
import type { Grade } from "@/storage/ScoreStore";
import { label } from "@/ui/text";
import { Colors, Fonts, gradeColor, gradeLabel, KangaColors, ResultsColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiSounds } from "@/ui/UIContext";

type BandGrade = "D" | "C" | "B" | "A" | "S" | "X";

/** Rank bands in gauge units; SS is a virtual 1% slice so it stays visible. */
const BANDS: { from: number; to: number; grade: BandGrade }[] = [
    { from: RANK_CUTOFFS.D, to: RANK_CUTOFFS.C, grade: "D" },
    { from: RANK_CUTOFFS.C, to: RANK_CUTOFFS.B, grade: "C" },
    { from: RANK_CUTOFFS.B, to: RANK_CUTOFFS.A, grade: "B" },
    { from: RANK_CUTOFFS.A, to: RANK_CUTOFFS.S, grade: "A" },
    { from: RANK_CUTOFFS.S, to: 1 - VIRTUAL_SS, grade: "S" },
    { from: 1 - VIRTUAL_SS, to: 1, grade: "X" },
];

/**
 * Rank badges: `at` is the gauge value that lights the badge, `pos` where
 * it sits around the ring (lazer: mid-band for D/C/B, A and S nudged
 * clockwise so they don't collide with the SS badge at the top).
 */
const BADGES: { at: number; pos: number; grade: BandGrade }[] = [
    { at: RANK_CUTOFFS.D, pos: 0.35, grade: "D" },
    { at: RANK_CUTOFFS.C, pos: 0.75, grade: "C" },
    { at: RANK_CUTOFFS.B, pos: 0.85, grade: "B" },
    { at: RANK_CUTOFFS.A, pos: 0.9125, grade: "A" },
    { at: RANK_CUTOFFS.S, pos: 0.96, grade: "S" },
    { at: 1, pos: 1, grade: "X" },
];

const ORDER: Record<BandGrade, number> = { D: 0, C: 1, B: 2, A: 3, S: 4, X: 5 };

function bandOf(grade: Grade): BandGrade | null {
    switch (grade) {
        case "XH":
        case "X":
            return "X";
        case "SH":
        case "S":
            return "S";
        case "A":
        case "B":
        case "C":
        case "D":
            return grade;
        default:
            return null;
    }
}

export interface CircleTextures {
    /** The rank-pass burst's particle shape (kosu's outline hexagon). */
    particle: Texture;
    glow: Texture;
}

interface Particle {
    s: Sprite;
    vx: number;
    vy: number;
    vr: number;
    life: number;
}

const angleAt = (p: number): number => -Math.PI / 2 + p * Math.PI * 2;

/** Ring thickness of the accuracy gauge (lazer: 20% of the radius). */
const GAUGE_W = 0.2;
/** Graded-band ring: 80% of the gauge size, 5% thick (lazer's GradedCircles). */
const BANDS_R = 0.8;
const BANDS_W = 0.05;
/** Rank-pass particles: how long each lives, and the time constant its drift slows by (ms). */
const PARTICLE_LIFETIME_MS = 1100;
const PARTICLE_DAMPING_MS = 500;
/** Rank-pass burst: particle counts for S/SS and for other ranks; every WHITE_PARTICLE_EVERY-th particle is foreground (near white). */
const S_RANK_BURST_COUNT = 36;
const BURST_COUNT = 20;
const WHITE_PARTICLE_EVERY = 3;
/** Particle size in px: the smallest, plus up to the random range. */
const PARTICLE_MIN_SIZE = 6;
const PARTICLE_SIZE_RANGE = 12;
/** Particle speed in px/ms: the slowest, plus up to the random range. */
const PARTICLE_MIN_SPEED = 0.1;
const PARTICLE_SPEED_RANGE = 0.18;
/** Radians of random spread added to each particle's even share of the circle. */
const PARTICLE_ANGLE_JITTER = 0.4;
/** Particles start on a circle this fraction of the gauge radius. */
const PARTICLE_START_RADIUS = 0.35;
/** Particle spin, radians per ms: a random value up to this wide, centred on 0. */
const PARTICLE_SPIN_RANGE = 0.01;
/** Math.random()'s midpoint: subtracting it centres a random value on 0. */
const RANDOM_MIDPOINT = 0.5;

/** px the dark inner disc stops short of the band ring. */
const INNER_DISC_INSET = 6;
/** px the background track reaches inwards past the gauge, so no seam shows. */
const TRACK_SEAM_OVERLAP = 0.5;
/** px the band ring stops short of its nominal radius. */
const BAND_RING_INSET = 2.5;
/** Rank badges (px): smallest width, horizontal padding (both sides together) and height. */
const BADGE_MIN_WIDTH = 28;
const BADGE_PADDING = 12;
const BADGE_HEIGHT = 14;
/** lazer lays badges on an ellipse this many px out from the ring, sideways and vertically. */
const BADGE_OFFSET_X = 20;
const BADGE_OFFSET_Y = 15;
/** A badge appears at this scale and settles to 1. */
const BADGE_APPEAR_SCALE = 1.35;
/** Badge dinks rise in pitch: playback rate gained per unit of gauge. */
const BADGE_DINK_PITCH_RISE = 0.25;

/**
 * The rank letter's box: px kept clear inside the band ring, then the box's
 * width and height as multiples of what's left of the radius. A skin's letter
 * may be taller by SKIN_LETTER_HEIGHT_ALLOWANCE.
 */
const LETTER_BOX_INSET = 12;
const LETTER_BOX_WIDTH = 1.6;
const LETTER_BOX_HEIGHT = 1.25;
const SKIN_LETTER_HEIGHT_ALLOWANCE = 1.15;

/** Gauge units: at or above this the gauge is a full ring and lights the SS badge. */
const GAUGE_FULL = 0.9999;
/** Gauge units: below this nothing is drawn. */
const GAUGE_MIN_VISIBLE = 0.0005;
/** Progress changes smaller than these skip a redraw (bands, gauge). */
const BANDS_REDRAW_EPSILON = 1e-4;
const GAUGE_REDRAW_EPSILON = 1e-5;

/** Below-A drop (px above its rest), and the tip-over angle in degrees for D and failed plays. */
const LETTER_DROP_HEIGHT = 20;
const LETTER_TIP_DEGREES = 5;
const DEGREES_PER_HALF_TURN = 180;
/** S and above: the letter pops in this much larger and settles. */
const LETTER_POP_SCALE = 1.05;
/** Flash, glow and SS super-flash sizes, in gauge radii (diameters). */
const FLASH_SIZE = 2.1;
const GLOW_SIZE = 2.3;
const SUPER_FLASH_SIZE = 3;
/** ms the rank flash fades over: SS, then every other high rank. */
const SS_FLASH_FADE_DURATION = 3000;
const FLASH_FADE_DURATION = 1200;
/** The S/SS glow's slow breathing: mean alpha, swing either side, and ms per radian of the cosine. */
const GLOW_BREATH_MEAN_ALPHA = 0.39;
const GLOW_BREATH_SWING = 0.06;
const GLOW_BREATH_TIME_SCALE = 500;

/**
 * lazer's AccuracyCircle: a thick gradient gauge that fills to the
 * accuracy, the coloured rank bands just inside it, rank badges around
 * the outside that appear as the gauge passes them, and the rank letter.
 * Drawn centred on (0, 0) with outer radius `radius`.
 */
export class AccuracyCircle extends UIComponent {
    private readonly innerDisc = new Graphics();
    private readonly track = new Graphics();
    private readonly fill = new Graphics();
    private readonly bandRing = new Graphics();
    private readonly badges: { c: Container; at: number; lit: boolean; eligible: boolean }[] = [];
    private readonly rankLayer = new Container();
    private readonly glow: Sprite;
    private readonly flash: Sprite;
    private readonly superFlash: Sprite;
    /** The rank letter: drawn text, or the skin's ranking-* image. */
    private readonly letter: BitmapText | Sprite;
    private readonly particleLayer = new Container();
    private readonly particles: Particle[] = [];
    private readonly gradient: FillGradient;
    /** Letter scale that fits the inner disc. */
    private readonly letterScale: number;
    private readonly band: BandGrade | null;
    private progress = -1;
    private bandsProgress = -1;
    private glowClock = 0;
    private glowLive = false;
    revealed = false;

    constructor(
        private readonly textures: CircleTextures,
        private readonly grade: Grade,
        private readonly passed: boolean,
        readonly radius: number,
        skinLetter: SkinTexture | null
    ) {
        super();
        const r = radius;
        this.band = passed ? bandOf(grade) : null;
        // Silver S/SS (HD/FL) recolour the matching badges too.
        const silver = grade === "XH" || grade === "SH";
        const badgeColor = (g: BandGrade) => gradeColor(silver && (g === "S" || g === "X") ? `${g}H` : g);
        this.gradient = new FillGradient({
            type: "linear",
            start: { x: 0, y: -r },
            end: { x: 0, y: r },
            colorStops: passed
                ? [
                      { offset: 0, color: KangaColors.strokeFrom },
                      { offset: 1, color: KangaColors.strokeTo },
                  ]
                : [
                      { offset: 0, color: ResultsColors.accuracyFailFrom },
                      { offset: 1, color: ResultsColors.accuracyFailTo },
                  ],
            textureSpace: "global",
        });

        const gaugeW = r * GAUGE_W;
        this.innerDisc.circle(0, 0, r * BANDS_R - INNER_DISC_INSET).fill({ color: Colors.black, alpha: 0.28 });
        // Background track: a touch wider inwards so no seam shows under the gauge.
        this.track
            .circle(0, 0, r - gaugeW / 2 - TRACK_SEAM_OVERLAP)
            .stroke({ width: gaugeW + 1, color: KangaColors.border });

        for (const b of BADGES) {
            const c = new Container();
            const text = label(gradeLabel(b.grade), { size: 10, weight: "800", color: ResultsColors.badgeText });
            text.anchor.set(ANCHOR_CENTRE);
            const width = Math.max(BADGE_MIN_WIDTH, text.width + BADGE_PADDING);
            const bg = new Graphics()
                .roundRect(-width / 2, -BADGE_HEIGHT / 2, width, BADGE_HEIGHT, BADGE_HEIGHT / 2)
                .fill(badgeColor(b.grade));
            c.addChild(bg, text);
            // lazer lays badges on an ellipse 20px out sideways, 15px out vertically.
            const a = angleAt(b.pos);
            c.position.set(Math.cos(a) * (r + BADGE_OFFSET_X), Math.sin(a) * (r + BADGE_OFFSET_Y));
            c.alpha = 0;
            const eligible = this.band !== null && ORDER[b.grade] <= ORDER[this.band];
            this.badges.push({ c, at: b.at, lit: false, eligible });
        }

        const color = gradeColor(grade);
        this.glow = new Sprite(textures.glow);
        this.glow.anchor.set(ANCHOR_CENTRE);
        this.glow.tint = color;
        this.glow.alpha = 0;
        this.glow.blendMode = "add";
        // lazer's flash is a blurred copy of the letter in the rank colour,
        // added on top; a soft glow sprite reads the same at this size.
        this.flash = new Sprite(textures.glow);
        this.flash.anchor.set(ANCHOR_CENTRE);
        this.flash.alpha = 0;
        this.flash.blendMode = "add";
        this.flash.tint = color;
        this.superFlash = new Sprite(textures.glow);
        this.superFlash.anchor.set(ANCHOR_CENTRE);
        this.superFlash.alpha = 0;
        this.superFlash.blendMode = "add";
        // Keep wide letters ("SS") inside the inner disc.
        const maxW = (r * BANDS_R - LETTER_BOX_INSET) * LETTER_BOX_WIDTH;
        const maxH = (r * BANDS_R - LETTER_BOX_INSET) * LETTER_BOX_HEIGHT;
        const letterBounds = skinLetter ? opaqueBounds(skinLetter.texture) : null;
        if (
            skinLetter &&
            letterBounds &&
            isGradeLetterSized(letterBounds.width * skinLetter.scale, letterBounds.height * skinLetter.scale)
        ) {
            // The skin's letter keeps its own colours; its visible part (many skins pad
            // the letter with a large transparent canvas) is fitted to the same box.
            const tex = skinLetter.texture;
            const b = letterBounds;
            this.letter = new Sprite(tex);
            this.letter.anchor.set(
                (b.x + b.width / 2) / Math.max(1, tex.width),
                (b.y + b.height / 2) / Math.max(1, tex.height)
            );
            this.letterScale = Math.min(
                maxW / Math.max(1, b.width),
                (maxH * SKIN_LETTER_HEIGHT_ALLOWANCE) / Math.max(1, b.height)
            );
        } else {
            this.letter = new BitmapText({
                text: gradeLabel(grade),
                style: { fontFamily: Fonts.venera, fontSize: 96 },
            });
            this.letter.anchor.set(ANCHOR_CENTRE);
            this.letter.tint = color;
            this.letterScale = Math.min(1, maxW / this.letter.width, maxH / this.letter.height);
        }
        this.letter.scale.set(this.letterScale);
        this.rankLayer.addChild(this.glow, this.letter, this.flash, this.superFlash);
        this.rankLayer.visible = false;

        this.addChild(this.innerDisc, this.track, this.fill, this.bandRing);
        for (const b of this.badges) this.addChild(b.c);
        this.addChild(this.particleLayer, this.rankLayer);
        this.eventMode = "none";
        this.onFrame((dt) => this.tick(dt));
        this.setBandsProgress(0);
        this.setProgress(0);
    }

    /** Reveal of the coloured rank bands (0..1, sweeping clockwise). */
    setBandsProgress(progress: number): void {
        const p = clamp01(progress);
        if (Math.abs(p - this.bandsProgress) < BANDS_REDRAW_EPSILON) return;
        this.bandsProgress = p;
        const g = this.bandRing.clear();
        if (p <= 0) return;
        const outer = this.radius * BANDS_R - BAND_RING_INSET;
        const w = outer * BANDS_W * 2;
        const rr = outer - w / 2;
        const half = GRADE_SPACING / 2;
        for (const band of BANDS) {
            const from = band.from + half;
            const to = Math.min(p, band.to - half);
            if (to <= from) continue;
            const a0 = angleAt(from),
                a1 = angleAt(to);
            g.moveTo(Math.cos(a0) * rr, Math.sin(a0) * rr)
                .arc(0, 0, rr, a0, a1)
                .stroke({ width: w, color: gradeColor(band.grade) });
        }
    }

    /**
     * Gauge fill in accuracy units (0..1). Badges only light once the fill
     * has `started` (else the D badge, at 0%, would pop before the gauge).
     */
    setProgress(progress: number, started = progress > 0): void {
        const p = clamp01(progress);
        if (started) this.lightBadges(p);
        if (Math.abs(p - this.progress) < GAUGE_REDRAW_EPSILON) return;
        this.progress = p;
        const gaugeW = this.radius * GAUGE_W;
        const rr = this.radius - gaugeW / 2;
        const g = this.fill.clear();
        if (p >= GAUGE_FULL) {
            g.circle(0, 0, rr).stroke({ width: gaugeW, fill: this.gradient });
        } else if (p > GAUGE_MIN_VISIBLE) {
            // Butt caps: a round cap would overshoot the accuracy by half the
            // ring's thickness at both ends.
            const a0 = angleAt(0);
            const a1 = angleAt(p);
            g.moveTo(Math.cos(a0) * rr, Math.sin(a0) * rr)
                .arc(0, 0, rr, a0, a1)
                .stroke({ width: gaugeW, fill: this.gradient, cap: "butt" });
        }
    }

    private lightBadges(p: number): void {
        for (const b of this.badges) {
            if (!b.eligible || b.lit) continue;
            if (b.at >= 1 ? p >= GAUGE_FULL : p >= b.at) {
                b.lit = true;
                // lazer's badge dinks rise in pitch; the SS badge gets its own.
                if (b.at >= 1) uiSounds()?.play("Results/badge-dink-max");
                else uiSounds()?.play("Results/badge-dink", { rate: 1 + b.at * BADGE_DINK_PITCH_RISE });
                // lazer's RankBadge.Appear: quick fade in with a glow pulse.
                b.c.alpha = 1;
                b.c.scale.set(BADGE_APPEAR_SCALE);
                tween(b.c, { scale: 1 }, { duration: 500, ease: "OutQuint" });
            }
        }
    }

    /** Land the rank letter (lazer's RankText.Appear). */
    revealRank(): void {
        if (this.revealed) return;
        this.revealed = true;
        const ls = this.letterScale;
        const g = this.grade;
        this.rankLayer.visible = true;
        const high = this.passed && (g === "A" || g === "S" || g === "SH" || g === "X" || g === "XH");
        const s = g === "S" || g === "SH" || g === "X" || g === "XH";
        const ss = g === "X" || g === "XH";
        if (!high) {
            // Below A: drop in with a bounce; D and failed tip over a little.
            this.letter.alpha = 0;
            this.letter.y = -LETTER_DROP_HEIGHT;
            const tip = g === "D" || !this.passed;
            tween(this.letter, { alpha: 1 }, { duration: 200, ease: "OutQuint" });
            // Chained, not delayed: a second tween on `y` would replace the drop.
            tween(
                this.letter,
                { y: 0 },
                {
                    duration: 200,
                    ease: "OutBounce",
                    onComplete: () => {
                        if (tip && !this.destroyed)
                            tween(
                                this.letter,
                                { rotation: (LETTER_TIP_DEGREES * Math.PI) / DEGREES_PER_HALF_TURN, y: 3 },
                                { duration: 150, delay: 500, ease: "In" }
                            );
                    },
                }
            );
            return;
        }
        this.letter.alpha = 1;
        const flashSize = this.radius * FLASH_SIZE;
        this.flash.width = this.flash.height = flashSize;
        this.flash.alpha = 1;
        tween(
            this.flash,
            { alpha: 0 },
            { duration: ss ? SS_FLASH_FADE_DURATION : FLASH_FADE_DURATION, ease: ss ? "Out" : "OutQuint" }
        );
        if (s) {
            this.letter.scale.set(ls * LETTER_POP_SCALE);
            tween(this.letter, { scale: ls }, { duration: 3000, ease: "OutQuint" });
            this.glow.width = this.glow.height = this.radius * GLOW_SIZE;
            tween(this.glow, { alpha: 0.45 }, { duration: 600, onComplete: () => (this.glowLive = true) });
        }
        if (ss) {
            this.superFlash.tint = Colors.white;
            this.superFlash.width = this.superFlash.height = this.radius * SUPER_FLASH_SIZE;
            this.superFlash.alpha = 1;
            tween(this.superFlash, { alpha: 0 }, { duration: 800, ease: "OutQuint" });
        }
        this.burst(gradeColor(g), s ? S_RANK_BURST_COUNT : BURST_COUNT);
    }

    private burst(color: number, n: number): void {
        for (let i = 0; i < n; i++) {
            const s = new Sprite(this.textures.particle);
            s.anchor.set(ANCHOR_CENTRE);
            s.tint = i % WHITE_PARTICLE_EVERY === 0 ? KangaColors.foreground : color;
            const size = PARTICLE_MIN_SIZE + Math.random() * PARTICLE_SIZE_RANGE;
            s.scale.set(size / this.textures.particle.width);
            s.rotation = Math.random() * Math.PI * 2;
            const a = (i / n) * Math.PI * 2 + Math.random() * PARTICLE_ANGLE_JITTER;
            const speed = PARTICLE_MIN_SPEED + Math.random() * PARTICLE_SPEED_RANGE;
            const startRadius = this.radius * PARTICLE_START_RADIUS;
            s.position.set(Math.cos(a) * startRadius, Math.sin(a) * startRadius);
            this.particleLayer.addChild(s);
            this.particles.push({
                s,
                vx: Math.cos(a) * speed,
                vy: Math.sin(a) * speed,
                vr: (Math.random() - RANDOM_MIDPOINT) * PARTICLE_SPIN_RANGE,
                life: 0,
            });
        }
    }

    private tick(dt: number): void {
        if (this.particles.length) {
            for (let i = this.particles.length - 1; i >= 0; i--) {
                const particle = elementAt(this.particles, i);
                particle.life += dt;
                const damping = Math.exp(-particle.life / PARTICLE_DAMPING_MS);
                particle.s.x += particle.vx * dt * damping;
                particle.s.y += particle.vy * dt * damping;
                particle.s.rotation += particle.vr * dt;
                particle.s.alpha = Math.max(0, 1 - particle.life / PARTICLE_LIFETIME_MS);
                if (particle.life > PARTICLE_LIFETIME_MS) {
                    particle.s.destroy();
                    this.particles.splice(i, 1);
                }
            }
        }
        if (this.glowLive) {
            // Slow breathing on S/SS ranks, continuing from the fade-in's 0.45.
            this.glowClock += dt;
            this.glow.alpha =
                GLOW_BREATH_MEAN_ALPHA + GLOW_BREATH_SWING * Math.cos(this.glowClock / GLOW_BREATH_TIME_SCALE);
        }
    }

    /**
     * Graphics free their fill gradient only when destroyed with `texture: true`,
     * which the UI tree doesn't use: free this one's canvas and GPU texture here.
     */
    override destroy(options?: Parameters<UIComponent["destroy"]>[0]): void {
        if (this.destroyed) return;
        super.destroy(options);
        this.gradient.destroy();
    }
}
