import { Container, Graphics, Particle, ParticleContainer, Rectangle, type Texture } from "pixi.js";
import { lerpColor } from "@/core/color";
import { clamp, mulberry32 } from "@/core/math";
import { drawRoundedRect } from "@/ui/Box";
import { reducedMotion } from "@/ui/motion";
import { Colors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Random seed when `seed` isn't given. */
const DEFAULT_SEED = 1337;
/** Area `density` is counted over: 100 × 100 px. */
const DENSITY_AREA = 10000;
/** Fraction of the nominal density actually spawned. */
const DENSITY_FACTOR = 0.8;
/** Fewest and most triangles one backdrop holds. */
const MIN_TRIANGLES = 4;
const MAX_TRIANGLES = 200;
/**
 * Triangle size, px: (SIZE_MIN_FRACTION + SIZE_FRACTION_RANGE × r^SIZE_SKEW_EXPONENT) × SIZE_FRACTION_PIXELS
 * × scale + SIZE_BASE, with r uniform in 0–1; the exponent skews the sizes toward small.
 */
const SIZE_MIN_FRACTION = 0.1;
const SIZE_FRACTION_RANGE = 0.9;
const SIZE_SKEW_EXPONENT = 2.5;
const SIZE_FRACTION_PIXELS = 60;
const SIZE_BASE = 6;
/** Upward speed at velocity 1, before the size factor, px/ms. */
const BASE_SPEED = 0.012;
/** Size factor on speed: MIN_SPEED_FACTOR for a size-0 triangle, plus 1 per SIZE_PER_SPEED_FACTOR px of size. */
const MIN_SPEED_FACTOR = 0.5;
const SIZE_PER_SPEED_FACTOR = 40;

export interface TrianglesOptions {
    colorLight: number;
    colorDark: number;
    /** Triangles per 100x100 px. */
    density: number;
    /** Upward speed multiplier. */
    velocity: number;
    /** Size multiplier. */
    scale?: number;
    /** Mask to a rounded rect of this radius (null = no mask). */
    maskRadius: number | null;
    seed?: number;
    alpha?: number;
}

interface Tri {
    p: Particle;
    x: number; // 0..1 across width
    y: number; // px
    size: number;
}

/**
 * osu!lazer's drifting triangle backdrop. Triangles are particles in one
 * ParticleContainer (a single draw call) sharing a generated texture; the
 * optional rounded mask clips them to the owner's shape.
 */
export class Triangles extends UIComponent {
    private readonly particles: ParticleContainer;
    private readonly tris: Tri[] = [];
    private readonly maskG: Graphics | null = null;
    private readonly rand: () => number;
    private readonly content = new Container();
    paused = false;

    constructor(
        private readonly texture: Texture,
        private opts: TrianglesOptions
    ) {
        super();
        this.rand = mulberry32(opts.seed ?? DEFAULT_SEED);
        this.particles = new ParticleContainer({
            dynamicProperties: { position: true, vertex: false, rotation: false, uvs: false, color: false },
        });
        this.content.addChild(this.particles);
        this.addChild(this.content);
        if (opts.maskRadius !== null) {
            this.maskG = new Graphics();
            this.addChild(this.maskG);
            this.content.mask = this.maskG;
        }
        this.eventMode = "none";
        this.onFrame((dt) => this.update(dt));
        this.alpha = opts.alpha ?? 1;
    }

    setColors(light: number, dark: number): void {
        this.opts.colorLight = light;
        this.opts.colorDark = dark;
        for (const t of this.tris) t.p.tint = lerpColor(dark, light, this.rand());
    }

    protected override onResize(w: number, h: number): void {
        this.particles.boundsArea = new Rectangle(0, 0, w, h);
        if (this.maskG) {
            this.maskG.clear();
            drawRoundedRect(this.maskG, 0, 0, w, h, this.opts.maskRadius ?? 0).fill(Colors.white);
        }
        const target = clamp(
            Math.round(((w * h) / DENSITY_AREA) * this.opts.density * DENSITY_FACTOR),
            MIN_TRIANGLES,
            MAX_TRIANGLES
        );
        while (this.tris.length < target) this.spawn(true);
        for (const surplus of this.tris.splice(target)) this.particles.removeParticle(surplus.p);
        for (const t of this.tris) t.p.x = t.x * w;
    }

    private spawn(randomY: boolean): void {
        const scale = this.opts.scale ?? 1;
        // Size distribution skewed toward small triangles, like lazer.
        const size =
            (SIZE_MIN_FRACTION + SIZE_FRACTION_RANGE * this.rand() ** SIZE_SKEW_EXPONENT) *
                SIZE_FRACTION_PIXELS *
                scale +
            SIZE_BASE;
        const p = new Particle({
            texture: this.texture,
            anchorX: 0.5,
            anchorY: 0.5,
            scaleX: size / this.texture.width,
            scaleY: size / this.texture.width,
            tint: lerpColor(this.opts.colorDark, this.opts.colorLight, this.rand()),
            alpha: 1,
        });
        const t: Tri = { p, x: this.rand(), y: 0, size };
        t.y = randomY ? this.rand() * (this._h + size) : this._h + size;
        p.x = t.x * this._w;
        p.y = t.y;
        this.particles.addParticle(p);
        this.tris.push(t);
    }

    update(dt: number): void {
        // Reduced motion: the triangles stay where they are, as a still pattern.
        if (this.paused || reducedMotion.value) return;
        const v = this.opts.velocity * dt * BASE_SPEED;
        const h = this._h;
        for (const t of this.tris) {
            // Bigger triangles move faster (parallax-ish depth cue).
            t.y -= v * (MIN_SPEED_FACTOR + t.size / SIZE_PER_SPEED_FACTOR);
            if (t.y < -t.size) {
                t.y = h + t.size;
                t.x = this.rand();
                t.p.x = t.x * this._w;
                t.p.tint = lerpColor(this.opts.colorDark, this.opts.colorLight, this.rand());
            }
            t.p.y = t.y;
        }
    }
}
