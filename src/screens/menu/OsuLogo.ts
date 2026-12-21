import { Container, Graphics, Sprite, type Text, type Texture } from "pixi.js";
import type { BeatState } from "@/app/MusicController";
import type { AudioLevels } from "@/audio/AudioEngine";
import { DEFAULT_BEAT_LENGTH } from "@/beatmap/controlPoints";
import { clamp, damp } from "@/core/math";
import { type TweenOptions, tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { DEFAULT_SAMPLE_RATE, LogoVisualiser } from "@/screens/menu/LogoVisualiser";
import { brandGradient } from "@/ui/brandGradient";
import { reducedMotion } from "@/ui/motion";
import { Triangles } from "@/ui/Triangles";
import { label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiSounds } from "@/ui/UIContext";

export interface LogoAudio {
    beat(): BeatState;
    levels(): AudioLevels;
    fft(out: Uint8Array<ArrayBuffer>): void;
    /** dB spectrum; preferred by the visualiser (bytes clip at −30 dB). */
    fftDb?(out: Float32Array<ArrayBuffer>): void;
    /** Music gain before the analyser, divided back out by the visualiser. */
    inputGain?(): number;
    /** Analyser sample rate (Hz), for lazer's frequency → bar mapping. */
    sampleRate?: number;
}

/** lazer's visualizer_default_alpha. */
const VISUALISER_ALPHA = 0.5;
/** Diameter (px) until the owner calls setDiameter. */
const INITIAL_DIAMETER = 400;
/** Glow shadow behind the disc: its alpha, and its size as a multiple of the diameter. */
const SHADOW_ALPHA = 0.6;
const SHADOW_SIZE_SCALE = 1.45;
/** The hexagons' mask radius as a fraction of the disc's, keeping them just inside the rim. */
const MASK_RADIUS_SCALE = 0.97;
/** Gradient ring width as a fraction of the diameter; the kiai ripple's stroke as a fraction of the ring's. */
const RING_WIDTH_SCALE = 0.055;
const RIPPLE_WIDTH_SCALE = 0.8;
/**
 * Wordmark: its vertical anchor (fraction of its height, a touch below
 * centre), the diameter (px) its scale is relative to, its scale at that
 * diameter, and its downward offset as a fraction of the diameter.
 */
const WORDMARK_ANCHOR_Y = 0.56;
const WORDMARK_REFERENCE_DIAMETER = 400;
const WORDMARK_SCALE = 0.86;
const WORDMARK_OFFSET_Y_SCALE = 0.02;
/** Hover and press scales of the whole logo. */
const HOVER_SCALE = 1.1;
const PRESSED_SCALE = 0.9;
/**
 * How the logo settles after a hover change or a release: lazer's elastic
 * overshoot, or under reduced motion a plain ease-out with no bounce.
 */
const ELASTIC_SETTLE: TweenOptions = { duration: 500, ease: "OutElastic" };
const REDUCED_SETTLE: TweenOptions = { duration: 300, ease: "OutQuint" };
/** Flash alpha on a click, and per unit of impact strength. */
const CLICK_FLASH_ALPHA = 0.4;
const IMPACT_FLASH_ALPHA = 0.1;
/** How much a beat pulse shrinks the logo per unit of strength (fraction of its scale). */
const BEAT_SHRINK = 0.02;
/** Kiai ripple's starting alpha. */
const RIPPLE_ALPHA = 0.25;
/**
 * Bass-onset detection without timing info: the running bass average's
 * half-life (ms); a beat needs bass above the floor (0–1), above the average
 * by the ratio, and at least the interval (ms) since the last beat.
 */
const BASS_AVERAGE_HALF_LIFE = 300;
const ONSET_MIN_BASS = 0.35;
const ONSET_BASS_RATIO = 1.25;
const ONSET_MIN_INTERVAL = 280;
/** Without timing info, overall loudness (0–1) above this counts as kiai. */
const UNTIMED_KIAI_LOUDNESS = 0.55;
/** A beat's strength: overall loudness times the gain, clamped to [minimum, 1]. */
const BEAT_LOUDNESS_GAIN = 1.4;
const MIN_BEAT_STRENGTH = 0.4;
/** Shortest beat pulse (ms). */
const MIN_BEAT_PULSE_DURATION = 200;
/** Beat flash alpha at full strength, in kiai and outside it. */
const KIAI_BEAT_FLASH_ALPHA = 0.18;
const BEAT_FLASH_ALPHA = 0.07;
/** Beat flash and visualiser flare fade (ms) when the beat length is unknown. */
const UNTIMED_BEAT_FADE_DURATION = 400;
/** Visualiser flare on a kiai beat: a multiple of its alpha, times the beat strength. */
const KIAI_VISUALISER_FLARE = 1.8;
/** Loudness scale: overall loudness (0–1) above the threshold shrinks the logo by this fraction per unit. */
const LOUDNESS_SHRINK_THRESHOLD = 0.4;
const LOUDNESS_SHRINK = 0.06;
/**
 * Drifting hexagon backdrop: shapes per 100 × 100 px, upward speed and size
 * multipliers (Triangles' options), and the layer's alpha (from the mockup's tuning).
 */
const HEXAGON_DENSITY = 1.6;
const HEXAGON_VELOCITY = 0.6;
const HEXAGON_SCALE = 1.6;
const HEXAGON_ALPHA = 0.55;

/** The settle tween for hover and release, by the current motion setting. */
function settle(): TweenOptions {
    return reducedMotion.value ? REDUCED_SETTLE : ELASTIC_SETTLE;
}

/**
 * The menu logo (after lazer's OsuLogo): a dark card disc with drifting
 * outline hexagons, a cyan → pink gradient ring and the wordmark, pulsing on the beat, rippling in kiai,
 * surrounded by the spectrum visualiser. Diameter = `size`.
 */
export class OsuLogo extends UIComponent {
    /** The spectrum; its alpha is the caller's (default lazer 0.5). */
    readonly visualiser: LogoVisualiser;
    /** Kiai beat flash multiplier on top of the visualiser's own alpha. */
    private readonly visualiserFlash = new Container();
    private readonly beatContainer = new Container();
    private readonly bounceContainer = new Container();
    private readonly amplitudeContainer = new Container();
    private readonly hoverContainer = new Container();
    private readonly shadow: Sprite;
    private readonly disc = new Graphics();
    private readonly discMask = new Graphics();
    private readonly hexagons: Triangles;
    private readonly ring = new Graphics();
    private readonly flash = new Graphics();
    private readonly ripple = new Graphics();
    private readonly wordmark: Text;
    private lastBeat = -1;
    private sinceBeat = 0;
    private bassAvg = 0;
    private size = 400;
    /** Disable beat reactions (e.g. during transitions). */
    beatsEnabled = true;
    onClickLogo: (() => void) | null = null;

    constructor(
        textures: { hexagon: Texture; glow: Texture; white: Texture },
        private readonly audio: LogoAudio
    ) {
        super();
        this.visualiser = new LogoVisualiser(textures.white, audio);
        this.visualiser.setSampleRate(audio.sampleRate ?? DEFAULT_SAMPLE_RATE);
        this.visualiser.alpha = VISUALISER_ALPHA;
        this.visualiserFlash.addChild(this.visualiser);
        this.shadow = new Sprite(textures.glow);
        this.shadow.anchor.set(ANCHOR_CENTRE);
        this.shadow.tint = Colors.black;
        this.shadow.alpha = SHADOW_ALPHA;
        // Triangles drifts any texture; each shape is tinted somewhere between the two ends.
        this.hexagons = new Triangles(textures.hexagon, {
            colorLight: KangaColors.strokeFrom,
            colorDark: KangaColors.strokeTo,
            density: HEXAGON_DENSITY,
            velocity: HEXAGON_VELOCITY,
            maskRadius: null,
            scale: HEXAGON_SCALE,
            alpha: HEXAGON_ALPHA,
        });
        this.hexagons.mask = this.discMask;
        this.wordmark = label("kosu", { size: 120, weight: "800", color: KangaColors.foreground });
        this.wordmark.anchor.set(ANCHOR_CENTRE, WORDMARK_ANCHOR_Y);
        this.flash.alpha = 0;
        this.ripple.alpha = 0;
        // lazer's nesting: hover → bounce (press) → [ripple, amplitude → beat → [visualiser, logo]].
        // Hover and bounce scale everything, visualiser included, and are what
        // the menu's button flow sizes its gap from (see flowScale).
        this.beatContainer.addChild(
            this.visualiserFlash,
            this.shadow,
            this.disc,
            this.hexagons,
            this.discMask,
            this.flash,
            this.ring,
            this.wordmark
        );
        this.amplitudeContainer.addChild(this.beatContainer);
        this.bounceContainer.addChild(this.ripple, this.amplitudeContainer);
        this.hoverContainer.addChild(this.bounceContainer);
        this.addChild(this.hoverContainer);
        this.makeInteractive({ sounds: false });
        this.onFrame((dt) => this.tick(dt));
        this.setDiameter(INITIAL_DIAMETER);
    }

    get diameter(): number {
        return this.size;
    }

    /**
     * Hover × press scale (lazer's SizeForFlow factor). The menu's buttons
     * are laid out around `diameter × scale × flowScale` every frame, so
     * hovering or pressing the logo pushes them in sync with its bounce.
     */
    get flowScale(): number {
        return this.hoverContainer.scale.x * this.bounceContainer.scale.x;
    }

    /** Resize the logo; positions are relative to its centre (0,0). */
    setDiameter(size: number): void {
        this.size = size;
        const r = size / 2;
        const g = this.disc;
        g.clear().circle(0, 0, r).fill(KangaColors.card);
        this.discMask
            .clear()
            .circle(0, 0, r * MASK_RADIUS_SCALE)
            .fill(Colors.white);
        this.hexagons.position.set(-r, -r);
        this.hexagons.resize(size, size);
        const ringW = size * RING_WIDTH_SCALE;
        this.ring
            .clear()
            .circle(0, 0, r - ringW / 2)
            .stroke({ width: ringW, fill: brandGradient("diagonal") });
        this.flash.clear().circle(0, 0, r).fill(Colors.white);
        this.ripple
            .clear()
            .circle(0, 0, r)
            .stroke({ width: ringW * RIPPLE_WIDTH_SCALE, color: Colors.white });
        this.shadow.width = this.shadow.height = size * SHADOW_SIZE_SCALE;
        this.wordmark.scale.set((size / WORDMARK_REFERENCE_DIAMETER) * WORDMARK_SCALE);
        this.wordmark.position.set(0, size * WORDMARK_OFFSET_Y_SCALE);
        this.visualiser.setRadius(r);
        this.hitArea = {
            contains: (x: number, y: number) => {
                const rr = r * this.flowScale;
                return x * x + y * y <= rr * rr;
            },
        };
    }

    protected override onResize(): void {
        /* sized via setDiameter */
    }

    protected override updateHitArea(): void {
        /* circular hit area set in setDiameter */
    }

    protected override onHoverChange(hovered: boolean): void {
        if (hovered && !this.onClickLogo) return;
        // osu!stable skins: a heartbeat when hovering the cookie.
        if (hovered) uiSounds()?.playSkin(["heartbeat"], { throttle: 300 });
        tween(this.hoverContainer, { scale: hovered ? HOVER_SCALE : 1 }, settle());
    }

    protected override onPressChange(pressed: boolean): void {
        tween(
            this.bounceContainer,
            { scale: pressed ? PRESSED_SCALE : 1 },
            pressed ? { duration: 1000, ease: "Out" } : settle()
        );
    }

    protected override onClick(): void {
        uiSounds()?.play("Menu/osu-logo-select");
        this.flash.alpha = CLICK_FLASH_ALPHA;
        tween(this.flash, { alpha: 0 }, { duration: 500, ease: "OutQuint" });
        this.onClickLogo?.();
    }

    /** One beat pulse (also used for impact on transitions). */
    impact(strength: number): void {
        if (!reducedMotion.value) {
            this.beatContainer.scale.set(1 - BEAT_SHRINK * strength);
            tween(this.beatContainer, { scale: 1 }, { duration: 600, ease: "OutQuint" });
        }
        this.flash.alpha = IMPACT_FLASH_ALPHA * strength;
        tween(this.flash, { alpha: 0 }, { duration: 500, ease: "OutQuint" });
    }

    private rippleOut(): void {
        this.ripple.scale.set(1);
        this.ripple.alpha = RIPPLE_ALPHA;
        tween(this.ripple, { scale: 1.3, alpha: 0 }, { duration: 800, ease: "OutQuint" });
    }

    private tick(dt: number): void {
        const levels = this.audio.levels();
        const beat = this.audio.beat();
        this.visualiser.kiai = beat.kiai;
        this.visualiser.update(dt);
        this.sinceBeat += dt;
        if (!this.beatsEnabled) return;
        let isBeat = false;
        let kiai = beat.kiai;
        if (beat.beatLength > 0) {
            if (beat.beatIndex !== this.lastBeat) {
                this.lastBeat = beat.beatIndex;
                isBeat = true;
            }
        } else {
            // No timing info (online preview): detect bass onsets.
            this.bassAvg = damp(this.bassAvg, levels.bass, BASS_AVERAGE_HALF_LIFE, dt);
            if (
                levels.bass > ONSET_MIN_BASS &&
                levels.bass > this.bassAvg * ONSET_BASS_RATIO &&
                this.sinceBeat > ONSET_MIN_INTERVAL
            )
                isBeat = true;
            kiai = levels.overall > UNTIMED_KIAI_LOUDNESS;
        }
        if (isBeat) {
            this.sinceBeat = 0;
            const amp = clamp(levels.overall * BEAT_LOUDNESS_GAIN, MIN_BEAT_STRENGTH, 1);
            // Reduced motion keeps the beat as light (flash, visualiser flare) but drops the pulse and ripple.
            const motionReduced = reducedMotion.value;
            if (!motionReduced) {
                this.beatContainer.scale.set(1 - BEAT_SHRINK * amp);
                tween(
                    this.beatContainer,
                    { scale: 1 },
                    {
                        duration: Math.max(MIN_BEAT_PULSE_DURATION, (beat.beatLength || DEFAULT_BEAT_LENGTH) * 2),
                        ease: "OutQuint",
                    }
                );
            }
            this.flash.alpha = (kiai ? KIAI_BEAT_FLASH_ALPHA : BEAT_FLASH_ALPHA) * amp;
            tween(
                this.flash,
                { alpha: 0 },
                { duration: beat.beatLength || UNTIMED_BEAT_FADE_DURATION, ease: "OutQuint" }
            );
            if (kiai) {
                if (!motionReduced) this.rippleOut();
                // lazer: the visualiser flares to 1.8× on kiai beats.
                this.visualiserFlash.alpha = KIAI_VISUALISER_FLARE * amp;
                tween(this.visualiserFlash, { alpha: 1 }, { duration: beat.beatLength || UNTIMED_BEAT_FADE_DURATION });
            }
        }
        // Loud passages shrink the logo slightly (lazer's amplitude scale).
        const target = reducedMotion.value
            ? 1
            : 1 - Math.max(0, levels.overall - LOUDNESS_SHRINK_THRESHOLD) * LOUDNESS_SHRINK;
        this.amplitudeContainer.scale.set(damp(this.amplitudeContainer.scale.x, target, 60, dt));
    }
}
