import { BlurFilter, Container, Graphics, type Renderer, Sprite, Texture } from "pixi.js";
import type { ArtKey } from "@/app/beatmapArt";
import type { Screen } from "@/app/Screen";
import { LatestRequest } from "@/core/LatestRequest";
import { clamp, clamp01, damp } from "@/core/math";
import { tween } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { Colors } from "@/ui/theme";

/** Blur levels pre-rendered on demand, in this many equal steps from 0 to 1; intermediate values crossfade. */
const BLUR_STEPS = 4;
const BLUR_LEVELS = Array.from({ length: BLUR_STEPS + 1 }, (_, step) => step / BLUR_STEPS);
/** Blurred copies are rendered at this width: blur hides the detail anyway. */
const BLUR_WIDTH = 720;
/** Blur strength runs from the minimum at level 0 to minimum + range at level 1, for a source this tall (px). */
const MIN_BLUR_STRENGTH = 4;
const BLUR_STRENGTH_RANGE = 26;
const BLUR_REFERENCE_HEIGHT = 540;
/** Shorter sources scale the strength down with their height, but never below this factor. */
const MIN_BLUR_HEIGHT_FACTOR = 0.2;
/** Blur amounts and crossfade weights at or below this count as none. */
const BLUR_EPSILON = 0.001;
/** The screen's centre, as a fraction of its size (parallax measures the pointer from it). */
const SCREEN_CENTRE_FRACTION = 0.5;
/** Parallax eases toward the pointer with this half-life (ms). */
const PARALLAX_HALF_LIFE = 120;

/** What a background shows: the default (a skin's or wosu!'s own), or a beatmap's art. */
export type BackgroundKey = ArtKey | "default" | `default:${string}`;

class BackgroundLayer extends Container {
    readonly sharp: Sprite;
    private readonly blurred = new Map<number, Texture>();
    private readonly lo = new Sprite();
    private readonly hi = new Sprite();
    /** Screen scale of the sharp texture (blurred copies are smaller: scaled up to match). */
    private coverScale = 1;

    constructor(
        readonly key: BackgroundKey,
        readonly texture: Texture,
        private readonly owned: boolean,
        private readonly renderer: Renderer
    ) {
        super();
        this.sharp = new Sprite(texture);
        this.addChild(this.sharp, this.lo, this.hi);
        for (const s of [this.sharp, this.lo, this.hi]) s.anchor.set(ANCHOR_CENTRE);
    }

    private blurredAt(level: number): Texture {
        if (level === 0) return this.texture;
        let t = this.blurred.get(level);
        if (t) return t;
        const src = new Sprite(this.texture);
        const scale = Math.min(1, BLUR_WIDTH / Math.max(1, this.texture.width));
        src.scale.set(scale);
        // Blur is specified in screen terms: a small source (900×250 cover)
        // is magnified more on screen, so it needs a smaller texel radius.
        const sourceH = this.texture.height * scale;
        const strength =
            (MIN_BLUR_STRENGTH + BLUR_STRENGTH_RANGE * level) *
            clamp(sourceH / BLUR_REFERENCE_HEIGHT, MIN_BLUR_HEIGHT_FACTOR, 1);
        const blur = new BlurFilter({ strength, quality: 4 });
        blur.repeatEdgePixels = true;
        src.filters = [blur];
        t = this.renderer.generateTexture({
            target: src,
            resolution: 1,
            antialias: false,
        });
        src.destroy();
        blur.destroy();
        this.blurred.set(level, t);
        return t;
    }

    applyBlur(amount: number): void {
        if (amount <= BLUR_EPSILON) {
            this.sharp.visible = true;
            this.lo.visible = this.hi.visible = false;
            return;
        }
        let i = 0;
        while (i < BLUR_LEVELS.length - 2 && elementAt(BLUR_LEVELS, i + 1) < amount) i++;
        const a = elementAt(BLUR_LEVELS, i),
            b = elementAt(BLUR_LEVELS, i + 1);
        const t = clamp01((amount - a) / (b - a));
        this.sharp.visible = a === 0;
        this.sharp.alpha = 1;
        this.lo.visible = a !== 0;
        if (this.lo.visible) this.lo.texture = this.blurredAt(a);
        this.hi.visible = t > BLUR_EPSILON;
        if (this.hi.visible) {
            this.hi.texture = this.blurredAt(b);
            this.hi.alpha = t;
        }
        this.scaleBlurred();
    }

    cover(w: number, h: number, extraScale: number): void {
        const tw = this.texture.width || 1,
            th = this.texture.height || 1;
        this.coverScale = Math.max(w / tw, h / th) * extraScale;
        this.sharp.scale.set(this.coverScale);
        this.scaleBlurred();
    }

    /** Blurred copies may be rendered smaller than the source; match the sharp sprite's size. */
    private scaleBlurred(): void {
        const tw = this.texture.width || 1;
        for (const sp of [this.lo, this.hi]) {
            const k = sp.texture.width > 1 ? tw / sp.texture.width : 1;
            sp.scale.set(this.coverScale * k);
        }
    }

    override destroy(): void {
        for (const t of this.blurred.values()) t.destroy(true);
        this.blurred.clear();
        if (this.owned) this.texture.destroy(true);
        super.destroy({ children: true });
    }
}

/**
 * The global background (lazer's BackgroundScreenStack, simplified):
 * crossfades between textures, applies animated blur/dim, and drifts with
 * the cursor (parallax). Screens describe what they want; this does the
 * transitions.
 */
export class BackgroundManager {
    readonly root = new Container({ label: "background-root" });
    private readonly content = new Container();
    private readonly dimRect = new Graphics();
    private layers: BackgroundLayer[] = [];
    private custom: Container | null = null;
    private w = 1;
    private h = 1;
    private blur = { v: 0 };
    private dim = { v: 0.2 };
    private parallaxX = 0;
    private parallaxY = 0;
    parallaxEnabled = true;
    parallaxAmount = 0.02;
    /** Screens that switched parallax off (gameplay: lazer's Player uses no parallax). */
    private readonly parallaxBlockers = new Set<Screen>();
    /** The background being loaded; a newer request or a direct texture supersedes it. */
    private readonly loadRequest = new LatestRequest();
    /** Names the default texture, so a different one (a skin's menu-background) crossfades in. */
    defaultKey: () => BackgroundKey = () => "default";

    constructor(
        private readonly renderer: Renderer,
        private readonly defaultTexture: () => Texture
    ) {
        this.root.addChild(this.content, this.dimRect);
        this.root.eventMode = "none";
    }

    get currentKey(): BackgroundKey | null {
        return this.layers[this.layers.length - 1]?.key ?? null;
    }

    setDefault(): void {
        this.setTexture(this.defaultKey(), this.defaultTexture(), false);
    }

    /** A default texture exists: the menu skin's menu-background or wosu!'s own, not the empty placeholder. */
    get hasDefaultTexture(): boolean {
        return this.defaultTexture() !== Texture.EMPTY;
    }

    /** The default background (no beatmap's) is what's showing or fading in. */
    get showingDefault(): boolean {
        return this.currentKey?.startsWith("default") ?? false;
    }

    /**
     * Load and show a texture identified by `key`; repeated requests for
     * the current key are ignored, stale async loads are dropped.
     */
    async setFrom(key: BackgroundKey, load: (signal: AbortSignal) => Promise<Texture | null>): Promise<void> {
        if (this.currentKey === key) return;
        const signal = this.loadRequest.start();
        let tex: Texture | null = null;
        try {
            tex = await load(signal);
        } catch (e) {
            if (!signal.aborted) console.warn("background load failed", e);
        }
        if (signal.aborted) {
            tex?.destroy(true);
            return;
        }
        if (!tex || !(tex.width > 0)) {
            this.setDefault();
            return;
        }
        this.setTexture(key, tex, true);
    }

    setTexture(key: BackgroundKey, texture: Texture, owned: boolean): void {
        if (this.currentKey === key) {
            if (owned) texture.destroy(true);
            return;
        }
        this.loadRequest.cancel();
        const layer = new BackgroundLayer(key, texture, owned, this.renderer);
        layer.alpha = 0;
        this.layers.push(layer);
        this.content.addChild(layer);
        this.layoutLayer(layer);
        layer.applyBlur(this.blur.v);
        tween(layer, { alpha: 1 }, { duration: 800, ease: "OutQuad" }).finished.then(() => {
            // Drop everything beneath the fully-opaque newest layer.
            const idx = this.layers.indexOf(layer);
            if (idx <= 0) return;
            for (const old of this.layers.splice(0, idx)) old.destroy();
        });
    }

    /** Put an arbitrary display (e.g. a video sprite) above the image. */
    setCustom(display: Container | null): void {
        if (this.custom) this.content.removeChild(this.custom);
        this.custom = display;
        if (display) this.content.addChild(display);
    }

    setBlur(amount: number, duration: number): void {
        tween(
            this.blur,
            { v: clamp01(amount) },
            {
                duration,
                ease: "OutQuint",
                onUpdate: () => {
                    for (const l of this.layers) l.applyBlur(this.blur.v);
                },
            }
        );
    }

    setDim(amount: number, duration: number): void {
        tween(this.dim, { v: clamp01(amount) }, { duration, ease: "OutQuint" });
    }

    get dimLevel(): number {
        return this.dim.v;
    }

    resize(w: number, h: number): void {
        this.w = w;
        this.h = h;
        for (const l of this.layers) this.layoutLayer(l);
        this.dimRect.clear().rect(0, 0, w, h).fill(Colors.black);
    }

    private layoutLayer(l: BackgroundLayer): void {
        l.position.set(this.w / 2, this.h / 2);
        l.cover(this.w, this.h, 1 + this.parallaxAmount * 2);
    }

    /**
     * Turn parallax off while `owner` holds the returned release (or until
     * `release(owner)`); the background eases back to centre.
     */
    suppressParallax(owner: Screen): () => void {
        this.parallaxBlockers.add(owner);
        return () => this.parallaxBlockers.delete(owner);
    }

    releaseParallax(owner: Screen): void {
        this.parallaxBlockers.delete(owner);
    }

    get parallaxActive(): boolean {
        return this.parallaxEnabled && this.parallaxBlockers.size === 0;
    }

    update(dt: number, pointer: { x: number; y: number }): void {
        const on = this.parallaxActive;
        const tx = on ? -(pointer.x / Math.max(1, this.w) - SCREEN_CENTRE_FRACTION) * this.w * this.parallaxAmount : 0;
        const ty = on ? -(pointer.y / Math.max(1, this.h) - SCREEN_CENTRE_FRACTION) * this.h * this.parallaxAmount : 0;
        this.parallaxX = damp(this.parallaxX, tx, PARALLAX_HALF_LIFE, dt);
        this.parallaxY = damp(this.parallaxY, ty, PARALLAX_HALF_LIFE, dt);
        this.content.position.set(this.parallaxX, this.parallaxY);
        this.dimRect.alpha = this.dim.v;
    }
}
