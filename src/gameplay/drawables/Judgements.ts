import { BitmapText, Container, type Sprite, Texture } from "pixi.js";
import { clamp01 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import {
    DEGREES_PER_HALF_TURN,
    ease,
    frameAt,
    fromDefaultSkin,
    layerVersion,
    legacyScale,
    legacyVersion,
    MIN_VISIBLE_ALPHA,
    OBJECT_RADIUS,
    SIXTY_FRAME_TIME,
    sprite,
} from "@/gameplay/drawables/context";
import { type ComboEndKind, type ComboEndVariant, comboEndKind } from "@/gameplay/scoring/comboEnd";
import type { HitResult } from "@/gameplay/scoring/ScoreProcessor";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { SkinTexture } from "@/skin/LegacySkin";
import type { SkinChain } from "@/skin/SkinChain";
import { Colors, Fonts } from "@/ui/theme";

const LIFETIME = 800;
const LIGHTING_LIFETIME = 600;
/** lazer's DrawableOsuJudgement lighting: 0.8× → 1.2× over 600ms, in over 200ms, out from 400ms to 1400ms. */
const LEGACY_LIGHTING_GROW = 600;
const LEGACY_LIGHTING_FADE_IN = 200;
const LEGACY_LIGHTING_FADE_OUT_START = 400;
const LEGACY_LIGHTING_FADE_OUT = 1000;
const LEGACY_LIGHTING_LIFETIME = LEGACY_LIGHTING_FADE_OUT_START + LEGACY_LIGHTING_FADE_OUT;
/** Hit lighting (legacy and kosu's default alike) grows from LIGHTING_START_SCALE by LIGHTING_GROWTH (0.8× → 1.2×). */
const LIGHTING_START_SCALE = 0.8;
const LIGHTING_GROWTH = 0.4;
/** kosu's default hit lighting's starting opacity (0–1); it fades out over LIGHTING_LIFETIME. */
const DEFAULT_LIGHTING_ALPHA = 0.6;
/** LegacyJudgementPieceOld/New: fade in over 120ms, fade out from 500ms over 600ms. */
const FADE_IN = 120;
const FADE_OUT_DELAY = 500;
const FADE_OUT = 600;
const LEGACY_LIFETIME = FADE_OUT_DELAY + FADE_OUT;
/** ParticleExplosion(texture, 150, 1600) in a 140-unit box, started 100ms early. */
const PARTICLES = 150;
const PARTICLE_DURATION = 1600;
const PARTICLE_AREA = 140;
const PARTICLE_LEAD = 100;
/**
 * Each particle flies out at most PARTICLE_REACH (0–1) of PARTICLE_AREA and
 * lives between PARTICLE_DURATION / PARTICLE_DURATION_DIVISOR and all of PARTICLE_DURATION.
 */
const PARTICLE_REACH = 0.5;
const PARTICLE_DURATION_DIVISOR = 3;
/** LegacyJudgementPieceSliderTickHit: rises 10 units over 300ms, then fades over 60ms. */
const TICK_HIT_RISE = 10;
const TICK_HIT_RISE_DURATION = 300;
const TICK_HIT_FADE = 60;
const TICK_HIT_LIFETIME = TICK_HIT_RISE_DURATION + TICK_HIT_FADE;
/** Entries timed more than this many ms ahead of the song (after a seek back) are dropped. */
const REWIND_TOLERANCE = 50;
/** Miss tilt limits: kosu's default misses tilt up to ±DEFAULT_MISS_TILT rad, legacy ones ±LEGACY_MISS_TILT_DEGREES. */
const DEFAULT_MISS_TILT = 0.2;
const LEGACY_MISS_TILT_DEGREES = 8.6;
/** The chance (0–1) that a fallback-text miss tilts left rather than right. */
const TEXT_TILT_LEFT_CHANCE = 0.5;
/**
 * Misses of every style shrink from MISS_START_SCALE by MISS_SHRINK (to 1×)
 * over MISS_SHRINK_DURATION ms; legacy slider point misses start at
 * TICK_MISS_START_SCALE and shrink by TICK_MISS_SHRINK instead.
 */
const MISS_START_SCALE = 1.6;
const MISS_SHRINK = 0.6;
const MISS_SHRINK_DURATION = 100;
const TICK_MISS_START_SCALE = 1.2;
const TICK_MISS_SHRINK = 0.2;
/** Version 2+ legacy misses drop from LEGACY_MISS_RISE units above their spot by LEGACY_MISS_DROP units (−5 → +75). */
const LEGACY_MISS_RISE = 5;
const LEGACY_MISS_DROP = 80;
/**
 * kosu's default judgements fade in over DEFAULT_FADE_IN ms and out over the
 * last DEFAULT_FADE_OUT ms of LIFETIME; misses drop DEFAULT_MISS_DROP units.
 */
const DEFAULT_FADE_IN = 120;
const DEFAULT_FADE_OUT = 200;
const DEFAULT_FADE_OUT_START = LIFETIME - DEFAULT_FADE_OUT;
const DEFAULT_MISS_DROP = 20;
/**
 * kosu's default hit pop keyframes (scales relative to the image, times in
 * ms): from startScale, grow by `growth` (ease out) until growEnd, shrink by
 * `shrink` over shrinkDuration (to settleScale at shrinkEnd), then grow by
 * settleGrowth over settleDuration (to 1×).
 */
const DEFAULT_POP = {
    startScale: 0.6,
    growth: 0.5,
    growEnd: 96,
    peakScale: 1.1,
    shrink: 0.2,
    shrinkDuration: 24,
    shrinkEnd: 120,
    settleScale: 0.9,
    settleGrowth: 0.1,
    settleDuration: 100,
};
/**
 * LegacyJudgementPieceOld's hit pop keyframes (scales relative to the image,
 * times in ms): from startScale, grow by `growth` until growEnd, hold
 * peakScale until holdEnd, shrink by `shrink` over stepDuration (until
 * shrinkEnd), then go from settleScale to the final scale over another
 * stepDuration (until settleEnd).
 */
const LEGACY_HIT_POP = {
    startScale: 0.6,
    growth: 0.5,
    growEnd: 96,
    peakScale: 1.1,
    holdEnd: 120,
    shrink: 0.2,
    shrinkEnd: 144,
    settleScale: 0.95,
    settleEnd: 168,
    stepDuration: 24,
};
/** LegacyJudgementPieceNew: the image grows from NEW_STYLE_START_SCALE by NEW_STYLE_GROWTH (0.9× → 1.05×). */
const NEW_STYLE_START_SCALE = 0.9;
const NEW_STYLE_GROWTH = 0.15;
/**
 * LegacyJudgementPieceNew's additive flash: rises to FLASH_ALPHA (ease out)
 * over FLASH_RISE ms from FLASH_LEAD ms before the judgement, peaking at
 * FLASH_PEAK, then fades over FLASH_FADE ms, popping like the old style to
 * FLASH_FINAL_SCALE.
 */
const FLASH_ALPHA = 0.5;
const FLASH_LEAD = 16;
const FLASH_RISE = 56;
const FLASH_PEAK = FLASH_RISE - FLASH_LEAD;
const FLASH_FADE = 300;
const FLASH_FINAL_SCALE = 1.05;
/**
 * The fallback text: 1× for circles of TEXT_SCALE_RADIUS osu! px, fading in
 * over TEXT_FADE_IN ms. Hits stretch from TEXT_START_WIDTH by
 * TEXT_WIDTH_GROWTH over TEXT_STRETCH_DURATION ms; misses fall TEXT_MISS_DROP
 * units and tilt up to TEXT_MISS_TILT rad.
 */
const TEXT_SCALE_RADIUS = 48;
const TEXT_FADE_IN = 100;
const TEXT_START_WIDTH = 0.8;
const TEXT_WIDTH_GROWTH = 0.4;
const TEXT_STRETCH_DURATION = 1800;
const TEXT_MISS_DROP = 40;
const TEXT_MISS_TILT = 0.7;

const TEXT: Record<HitResult, string> = { great: "GREAT", ok: "OK", meh: "MEH", miss: "MISS" };
const COLOR: Record<HitResult, number> = { great: Colors.great, ok: Colors.ok, meh: Colors.meh, miss: Colors.miss };
const IMAGE: Record<HitResult, string> = { great: "hit300", ok: "hit100", meh: "hit50", miss: "hit0" };
const PARTICLE: Record<HitResult, string | null> = {
    great: "particle300",
    ok: "particle100",
    meh: "particle50",
    miss: null,
};

/**
 * What a judgement can show: the four results, osu!stable's combo-end
 * variants (hit300g, hit300k, hit100k: see scoring/comboEnd), plus the
 * slider's nested ones (lazer's LargeTickHit / LargeTickMiss: a slider
 * head, tick or repeat; `smallTickHit` is a hit tick, which osu!stable
 * shows apart from heads and repeats).
 */
export type JudgementKind = HitResult | ComboEndKind | "tickHit" | "smallTickHit" | "tickMiss" | "tailMiss";

/**
 * lazer's LegacyJudgementPieceOld.isMissedTick: any miss but a hit
 * object's own (a slider tick, repeat or tail) shrinks in place rather
 * than dropping and turning.
 */
const isMissedTick = (kind: JudgementKind): boolean => kind === "tickMiss" || kind === "tailMiss";

/** The combo-end images and the particles they share with their plain judgement (osu! wiki, Skinning/osu!). */
const VARIANT_IMAGE: Record<ComboEndKind, string> = { geki: "hit300g", katuGreat: "hit300k", katuOk: "hit100k" };
const VARIANT_PARTICLE: Record<ComboEndKind, string> = {
    geki: "particle300",
    katuGreat: "particle300",
    katuOk: "particle100",
};

/**
 * A skin's judgement for one kind (lazer's LegacySkin / OsuLegacySkinTransformer):
 * `old` = LegacyJudgementPieceOld, `new` = LegacyJudgementPieceNew (the
 * same skin also has particleNNN), `tickHit` = LegacyJudgementPieceSliderTickHit.
 */
interface Piece {
    frames: SkinTexture[];
    particle: SkinTexture | null;
    style: "old" | "new" | "tickHit";
    /** From kosu's default skin: kosu's own animation. */
    defaultLook: boolean;
}

/** One particle of an explosion (osu!stable's randomised pattern). */
interface Particle {
    distance: number;
    duration: number;
    direction: number;
}

interface SpriteEntry {
    kind: JudgementKind;
    piece: Piece;
    /** The judgement image: below hit objects for the new style, above for the rest. */
    main: Sprite;
    /** New style: the additive old-style flash above hit objects. */
    temp: Sprite | null;
    particles: Sprite[];
    parts: Particle[];
    x: number;
    y: number;
    time: number;
    /** kosu's default misses tilt by up to ±0.2 rad; legacy ones by ±8.6° then twice that. */
    spin: number;
}

interface Entry {
    text: BitmapText;
    result: HitResult;
    x: number;
    y: number;
    time: number;
    /** Miss judgements tilt to one side. */
    spin: number;
}

interface Light {
    sprite: Sprite;
    time: number;
}

/** A pool of sprites in one container. */
class SpritePool {
    private readonly free: Sprite[] = [];

    constructor(
        readonly layer: Container,
        private readonly additive: boolean
    ) {}

    get(texture: Texture): Sprite {
        const s = this.free.pop() ?? this.make();
        s.visible = true;
        s.texture = texture;
        s.rotation = 0;
        s.alpha = 1;
        return s;
    }

    release(s: Sprite): void {
        s.visible = false;
        this.free.push(s);
    }

    private make(): Sprite {
        const s = sprite(Texture.EMPTY);
        if (this.additive) s.blendMode = "add";
        this.layer.addChild(s);
        return s;
    }
}

/** LegacyJudgementPieceOld's hit pop: 0.6 → 1.1 (96ms), hold, → 0.9 (to 144ms), then 0.95 → `final` (to 168ms). */
function legacyHitScale(dt: number, final: number): number {
    const pop = LEGACY_HIT_POP;
    if (dt < pop.growEnd) return pop.startScale + pop.growth * clamp01(dt / pop.growEnd);
    if (dt < pop.holdEnd) return pop.peakScale;
    if (dt < pop.shrinkEnd) return pop.peakScale - pop.shrink * ((dt - pop.holdEnd) / pop.stepDuration);
    if (dt < pop.settleEnd)
        return pop.settleScale + (final - pop.settleScale) * ((dt - pop.shrinkEnd) / pop.stepDuration);
    return final;
}

const legacyAlpha = (dt: number): number =>
    Math.min(clamp01(dt / FADE_IN), 1 - clamp01((dt - FADE_OUT_DELAY) / FADE_OUT));

/**
 * Judgements and hit lighting, pooled. Like the objects, every frame is
 * computed from song time.
 *
 * Skin judgements follow lazer's legacy pieces: LegacyJudgementPieceOld,
 * or LegacyJudgementPieceNew when the skin that has the hitNNN image also
 * has particleNNN (an explosion of particles and the image under the hit
 * objects, with a brief additive old-style flash above them), and slider
 * point judgements (slidertickmiss; sliderpoint30 / sliderpoint10 for Version 1 skins).
 * kosu's default skin keeps its own animations; our text is the last
 * fallback.
 */
export class Judgements extends Container {
    /**
     * What lazer draws under the hit objects: new-style judgements and their
     * particles. The playfield places (and destroys) it.
     */
    readonly below = new Container();
    private readonly lights = new Container();
    private readonly texts = new Container();
    private readonly active: Entry[] = [];
    private readonly free: BitmapText[] = [];
    private readonly activeLights: Light[] = [];
    private readonly freeLights: Sprite[] = [];
    hideGreat = false;
    hitLighting = true;
    /** The skin's judgement for each kind; our text is only a fallback for the four results. */
    private readonly pieces: Partial<Record<JudgementKind, Piece>> = {};
    private readonly lighting: SkinTexture | null;
    private readonly legacyLighting: boolean;
    private readonly version: number;
    private readonly activeSprites: SpriteEntry[] = [];
    private readonly mains: SpritePool;
    private readonly belowMains: SpritePool;
    private readonly temps: SpritePool;
    private readonly particleSprites: SpritePool;

    constructor(
        private readonly chain: SkinChain,
        private readonly radius: number
    ) {
        super();
        // osu!'s lighting.png: an additive glow under every hit (only when the skin has one).
        this.lighting = chain.texture("lighting");
        this.legacyLighting = !fromDefaultSkin(chain, "lighting");
        this.version = legacyVersion(chain);
        for (const kind of [
            "great",
            "ok",
            "meh",
            "miss",
            "tickHit",
            "smallTickHit",
            "tickMiss",
            "tailMiss",
            "geki",
            "katuGreat",
            "katuOk",
        ] as const) {
            const p = this.resolve(kind);
            if (p) this.pieces[kind] = p;
        }
        const particles = new Container(),
            belowMains = new Container(),
            mains = new Container(),
            temps = new Container();
        this.particleSprites = new SpritePool(particles, true);
        this.belowMains = new SpritePool(belowMains, false);
        this.mains = new SpritePool(mains, false);
        this.temps = new SpritePool(temps, true);
        this.eventMode = "none";
        this.below.eventMode = "none";
        this.below.addChild(particles, belowMains);
        this.addChild(this.lights, this.texts, mains, temps);
    }

    /**
     * The first skin in the chain with an image for `kind` provides it
     * (with its own particle, for the new style). Slider point hits only
     * show for Version 1 skins with sliderpoint images, as in osu!stable:
     * sliderpoint30 for heads and repeats, sliderpoint10 for ticks (lazer
     * remaps these by result instead). Such a skin also stops a missing
     * slidertickmiss from falling through to the skins below.
     * The combo-end variants only come from skins that have their images
     * (stable's default skin draws them like the plain ones; kosu's
     * default skin keeps its normal judgement).
     */
    private resolve(kind: JudgementKind): Piece | null {
        const layers = this.chain.layers;
        for (const [index, layer] of layers.entries()) {
            if (!layer.skin || layer.textures === false) continue;
            const skin = layer.skin;
            const defaultLook = index === layers.length - 1;
            // Beatmap skins have no version of their own.
            const oldPoints =
                layer.config === undefined &&
                layerVersion(skin.config) < 2 &&
                !!(skin.texture("sliderpoint30") || skin.texture("sliderpoint10"));
            if (kind === "tickHit" || kind === "smallTickHit") {
                const t = oldPoints ? skin.texture(kind === "tickHit" ? "sliderpoint30" : "sliderpoint10") : null;
                if (t) return { frames: [t], particle: null, style: "tickHit", defaultLook };
                continue;
            }
            if (kind === "tailMiss") {
                // lazer's IgnoreMiss (a missed slider tail): only from a skin with the image.
                const frames = skin.frames("sliderendmiss");
                if (frames.length) return { frames, particle: null, style: "old", defaultLook };
                continue;
            }
            if (kind === "tickMiss") {
                const frames = skin.frames("slidertickmiss");
                if (frames.length) return { frames, particle: null, style: "old", defaultLook };
                if (oldPoints) return null;
                continue;
            }
            const variant = kind === "geki" || kind === "katuGreat" || kind === "katuOk";
            if (variant && defaultLook) return null;
            const frames = skin.frames(variant ? VARIANT_IMAGE[kind] : IMAGE[kind]);
            if (!frames.length) continue;
            const name = variant ? VARIANT_PARTICLE[kind] : PARTICLE[kind];
            const particle = name ? skin.texture(name) : null;
            return { frames, particle, style: particle ? "new" : "old", defaultLook };
        }
        return null;
    }

    /** A main judgement; `variant`: stable's geki / katu for a combo's last object (shown when the skin has the image). */
    add(
        result: HitResult,
        x: number,
        y: number,
        time: number,
        color: number,
        variant: ComboEndVariant | null = null
    ): void {
        if (result !== "miss" && this.hitLighting && this.lighting) this.addLight(x, y, time, color);
        if (result === "great" && this.hideGreat) return;
        const end = comboEndKind(result, variant);
        if (end && this.addPiece(end, x, y, time)) return;
        if (this.addPiece(result, x, y, time)) return;
        const text = this.free.pop() ?? this.makeText();
        text.visible = true;
        text.text = TEXT[result];
        text.tint = COLOR[result];
        this.active.push({ text, result, x, y, time, spin: Math.random() < TEXT_TILT_LEFT_CHANCE ? -1 : 1 });
    }

    /** A slider head, tick (`tick`) or repeat was hit or missed (shown only if the skin has art for it). */
    addNested(hit: boolean, x: number, y: number, time: number, tick: boolean): void {
        this.addPiece(!hit ? "tickMiss" : tick ? "smallTickHit" : "tickHit", x, y, time);
    }

    /** A missed slider tail (lazer's IgnoreMiss): sliderendmiss, shown only if a skin has it. */
    addTailMiss(x: number, y: number, time: number): void {
        this.addPiece("tailMiss", x, y, time);
    }

    private addPiece(kind: JudgementKind, x: number, y: number, time: number): boolean {
        const piece = this.pieces[kind];
        if (!piece) return false;
        // Every resolved piece has at least one frame.
        const texture = elementAt(piece.frames, 0).texture;
        const isNew = piece.style === "new" && !piece.defaultLook;
        const main = (isNew ? this.belowMains : this.mains).get(texture);
        main.position.set(x, y);
        const legacyMiss = kind === "miss" && !piece.defaultLook;
        const e: SpriteEntry = {
            kind,
            piece,
            main,
            x,
            y,
            time,
            temp: isNew ? this.temps.get(texture) : null,
            particles: [],
            parts: [],
            spin: legacyMiss
                ? ((Math.random() * 2 - 1) * LEGACY_MISS_TILT_DEGREES * Math.PI) / DEGREES_PER_HALF_TURN
                : (Math.random() * 2 - 1) * DEFAULT_MISS_TILT,
        };
        e.temp?.position.set(x, y);
        if (isNew && piece.particle) {
            for (let i = 0; i < PARTICLES; i++) {
                e.parts.push({
                    distance: Math.random() * PARTICLE_REACH,
                    duration:
                        PARTICLE_DURATION / PARTICLE_DURATION_DIVISOR +
                        Math.random() * ((PARTICLE_DURATION * 2) / PARTICLE_DURATION_DIVISOR),
                    direction: Math.random() * Math.PI * 2,
                });
                e.particles.push(this.particleSprites.get(piece.particle.texture));
            }
        }
        this.activeSprites.push(e);
        return true;
    }

    private release(e: SpriteEntry): void {
        (e.piece.style === "new" && !e.piece.defaultLook ? this.belowMains : this.mains).release(e.main);
        if (e.temp) this.temps.release(e.temp);
        for (const p of e.particles) this.particleSprites.release(p);
    }

    private lifetime(e: SpriteEntry): number {
        if (e.piece.defaultLook) return LIFETIME;
        if (e.piece.style === "tickHit") return TICK_HIT_LIFETIME;
        return LEGACY_LIFETIME;
    }

    private updateSprites(time: number): void {
        const base = this.radius / OBJECT_RADIUS;
        for (let index = this.activeSprites.length - 1; index >= 0; index--) {
            const entry = elementAt(this.activeSprites, index);
            const elapsed = time - entry.time;
            if (elapsed > this.lifetime(entry) || elapsed < -REWIND_TOLERANCE) {
                this.release(entry);
                this.activeSprites.splice(index, 1);
                continue;
            }
            if (entry.piece.defaultLook) this.updateDefault(entry, elapsed, base);
            else this.updateLegacy(entry, elapsed, base);
        }
    }

    /**
     * kosu's default-skin judgements: pop 0.6 → 1.1 → 0.9 → 1 while
     * fading in over 120ms, hold, fade out by 800ms; misses drop and tilt.
     * Animated judgements play their frames once over their lifetime.
     */
    private updateDefault(e: SpriteEntry, dt: number, base: number): void {
        const s = e.main;
        const frames = e.piece.frames;
        const n = frames.length;
        // Animated judgements play once at the skin's frame rate, holding the last frame.
        const f = frameAt(frames, dt, this.chain.frameDuration(n), false);
        if (s.texture !== f.texture) s.texture = f.texture;
        s.alpha = Math.min(
            clamp01(dt / DEFAULT_FADE_IN),
            1 - clamp01((dt - DEFAULT_FADE_OUT_START) / DEFAULT_FADE_OUT)
        );
        let pop: number;
        if (e.kind === "miss" || isMissedTick(e.kind)) {
            pop = MISS_START_SCALE - MISS_SHRINK * ease.OutQuad(clamp01(dt / MISS_SHRINK_DURATION));
            s.rotation = e.spin * clamp01(dt / LIFETIME);
            s.y = e.y + DEFAULT_MISS_DROP * ease.InQuad(clamp01(dt / LIFETIME));
        } else if (n > 1) {
            pop = 1;
        } else if (dt < DEFAULT_POP.growEnd) {
            pop = DEFAULT_POP.startScale + DEFAULT_POP.growth * ease.OutQuad(dt / DEFAULT_POP.growEnd);
        } else if (dt < DEFAULT_POP.shrinkEnd) {
            pop =
                DEFAULT_POP.peakScale - DEFAULT_POP.shrink * ((dt - DEFAULT_POP.growEnd) / DEFAULT_POP.shrinkDuration);
        } else {
            pop =
                DEFAULT_POP.settleScale +
                DEFAULT_POP.settleGrowth * clamp01((dt - DEFAULT_POP.shrinkEnd) / DEFAULT_POP.settleDuration);
        }
        s.scale.set(base * f.scale * pop);
    }

    /**
     * lazer's legacy judgement pieces, `dt` ms after the judgement.
     * Animations play once at 60fps; an animated judgement skips the
     * scale/move/rotate transforms (except the new style's flash).
     *
     * - Old style: fade in over 120ms, out from 500ms over 600ms. Hits pop
     *   0.6 → 1.1 → 0.9 → 1; misses shrink 1.6 → 1 (100ms, ease in), tilt
     *   by up to ±8.6° (120ms) then twice that (ease in), and for Version
     *   2+ skins drop from −5 to +75 units (ease in). Slider point misses
     *   shrink 1.2 → 1 and fade out from 250ms.
     * - New style: the image fades the same way while growing 0.9 → 1.05;
     *   150 particles fly out from 100ms before the judgement over up to
     *   1.6s; an additive copy flashes to 50% (56ms from −16ms, ease out)
     *   and fades over 300ms while popping like the old style (to 1.05).
     * - Slider point hits rise 10 units over 300ms (ease out), then fade
     *   in 60ms.
     */
    private updateLegacy(e: SpriteEntry, dt: number, base: number): void {
        const s = e.main;
        const frames = e.piece.frames;
        const animated = frames.length > 1;
        const f = frameAt(frames, dt, SIXTY_FRAME_TIME, false);
        if (s.texture !== f.texture) s.texture = f.texture;
        const scale = base * f.scale;
        s.position.set(e.x, e.y);
        s.rotation = 0;
        if (e.piece.style === "tickHit") {
            s.alpha = 1 - clamp01((dt - TICK_HIT_RISE_DURATION) / TICK_HIT_FADE);
            s.y = e.y - TICK_HIT_RISE * ease.OutQuad(clamp01(dt / TICK_HIT_RISE_DURATION));
            s.scale.set(scale);
            return;
        }
        s.alpha = legacyAlpha(dt);
        if (e.piece.style === "new") {
            s.scale.set(
                scale * (animated ? 1 : NEW_STYLE_START_SCALE + NEW_STYLE_GROWTH * clamp01(dt / LEGACY_LIFETIME))
            );
            const t = e.temp;
            if (t) {
                if (t.texture !== f.texture) t.texture = f.texture;
                t.alpha =
                    dt < FLASH_PEAK
                        ? FLASH_ALPHA * ease.OutQuad(clamp01((dt + FLASH_LEAD) / FLASH_RISE))
                        : FLASH_ALPHA * (1 - clamp01((dt - FLASH_PEAK) / FLASH_FADE));
                t.visible = t.alpha > MIN_VISIBLE_ALPHA;
                t.scale.set(scale * legacyHitScale(dt, FLASH_FINAL_SCALE));
            }
            const p = e.piece.particle;
            if (p) {
                const pt = dt + PARTICLE_LEAD;
                const explosion = (1 - clamp01(pt / PARTICLE_DURATION)) * s.alpha;
                const ps = legacyScale(this.radius, p);
                const area = PARTICLE_AREA * base;
                // `parts` and `particles` are filled together, one sprite per particle.
                for (let particleIndex = 0; particleIndex < e.parts.length; particleIndex++) {
                    const part = elementAt(e.parts, particleIndex);
                    const particleSprite = elementAt(e.particles, particleIndex);
                    const progress = clamp01(pt / part.duration);
                    const d = part.distance * progress * area;
                    particleSprite.position.set(e.x + d * Math.sin(part.direction), e.y + d * Math.cos(part.direction));
                    particleSprite.alpha = (1 - progress) * explosion;
                    particleSprite.visible = particleSprite.alpha > MIN_VISIBLE_ALPHA;
                    particleSprite.scale.set(ps);
                }
            }
            return;
        }
        if (animated) {
            s.scale.set(scale);
            return;
        }
        if (isMissedTick(e.kind)) {
            s.alpha = Math.min(clamp01(dt / FADE_IN), 1 - clamp01((dt - FADE_OUT_DELAY / 2) / FADE_OUT));
            s.scale.set(
                scale * (TICK_MISS_START_SCALE - TICK_MISS_SHRINK * ease.InQuad(clamp01(dt / MISS_SHRINK_DURATION)))
            );
        } else if (e.kind === "miss") {
            s.scale.set(scale * (MISS_START_SCALE - MISS_SHRINK * ease.InQuad(clamp01(dt / MISS_SHRINK_DURATION))));
            if (this.version > 1)
                s.y = e.y - LEGACY_MISS_RISE + LEGACY_MISS_DROP * ease.InQuad(clamp01(dt / LEGACY_LIFETIME));
            s.rotation =
                dt < FADE_IN
                    ? e.spin * (dt / FADE_IN)
                    : e.spin * (1 + ease.InQuad(clamp01((dt - FADE_IN) / (LEGACY_LIFETIME - FADE_IN))));
        } else {
            s.scale.set(scale * legacyHitScale(dt, 1));
        }
    }

    private makeText(): BitmapText {
        const t = new BitmapText({ text: "", style: { fontFamily: Fonts.venera, fontSize: 20 } });
        t.anchor.set(ANCHOR_CENTRE);
        this.texts.addChild(t);
        return t;
    }

    private addLight(x: number, y: number, time: number, color: number): void {
        const s = this.freeLights.pop() ?? this.makeLight();
        s.visible = true;
        s.tint = color;
        s.position.set(x, y);
        this.activeLights.push({ sprite: s, time });
    }

    private makeLight(): Sprite {
        const s = sprite(this.lighting?.texture ?? Texture.EMPTY);
        s.blendMode = "add";
        this.lights.addChild(s);
        return s;
    }

    update(time: number): void {
        this.updateSprites(time);
        const scale = this.radius / TEXT_SCALE_RADIUS;
        for (let index = this.active.length - 1; index >= 0; index--) {
            const entry = elementAt(this.active, index);
            const elapsed = time - entry.time;
            if (elapsed > LIFETIME || elapsed < -REWIND_TOLERANCE) {
                entry.text.visible = false;
                this.free.push(entry.text);
                this.active.splice(index, 1);
                continue;
            }
            const progress = clamp01(elapsed / LIFETIME);
            const fadeIn = clamp01(elapsed / TEXT_FADE_IN);
            entry.text.alpha = Math.min(fadeIn, 1 - ease.InQuad(progress));
            if (entry.result === "miss") {
                const fall = ease.InQuint(progress);
                const pop = MISS_START_SCALE - MISS_SHRINK * ease.InQuad(clamp01(elapsed / MISS_SHRINK_DURATION));
                entry.text.scale.set(scale * pop);
                entry.text.position.set(entry.x, entry.y + TEXT_MISS_DROP * fall);
                entry.text.rotation = entry.spin * TEXT_MISS_TILT * fall;
            } else {
                const stretch = ease.OutQuint(clamp01(elapsed / TEXT_STRETCH_DURATION));
                entry.text.scale.set(scale * (TEXT_START_WIDTH + TEXT_WIDTH_GROWTH * stretch), scale);
                entry.text.position.set(entry.x, entry.y);
                entry.text.rotation = 0;
            }
        }
        const lightBase = legacyScale(this.radius, this.lighting);
        const lifetime = this.legacyLighting ? LEGACY_LIGHTING_LIFETIME : LIGHTING_LIFETIME;
        for (let index = this.activeLights.length - 1; index >= 0; index--) {
            const light = elementAt(this.activeLights, index);
            const elapsed = time - light.time;
            if (elapsed > lifetime || elapsed < -REWIND_TOLERANCE) {
                light.sprite.visible = false;
                this.freeLights.push(light.sprite);
                this.activeLights.splice(index, 1);
                continue;
            }
            if (this.legacyLighting) {
                light.sprite.scale.set(
                    lightBase *
                        (LIGHTING_START_SCALE + LIGHTING_GROWTH * ease.OutQuad(clamp01(elapsed / LEGACY_LIGHTING_GROW)))
                );
                light.sprite.alpha = Math.min(
                    clamp01(elapsed / LEGACY_LIGHTING_FADE_IN),
                    1 - clamp01((elapsed - LEGACY_LIGHTING_FADE_OUT_START) / LEGACY_LIGHTING_FADE_OUT)
                );
                continue;
            }
            const progress = clamp01(elapsed / LIGHTING_LIFETIME);
            light.sprite.scale.set(lightBase * (LIGHTING_START_SCALE + LIGHTING_GROWTH * ease.OutQuint(progress)));
            light.sprite.alpha = DEFAULT_LIGHTING_ALPHA * (1 - ease.OutQuad(progress));
        }
    }

    clear(): void {
        for (const e of this.activeSprites) this.release(e);
        this.activeSprites.length = 0;
        for (const e of this.active) {
            e.text.visible = false;
            this.free.push(e.text);
        }
        this.active.length = 0;
        for (const l of this.activeLights) {
            l.sprite.visible = false;
            this.freeLights.push(l.sprite);
        }
        this.activeLights.length = 0;
    }
}
