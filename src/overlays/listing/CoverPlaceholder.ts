import { Container, Graphics, type Text } from "pixi.js";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { brandGradient } from "@/ui/brandGradient";
import { reducedMotion } from "@/ui/motion";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";

/** The ring: radius to the middle of its stroke, and the stroke width, px. */
const RING_RADIUS = 28;
const RING_STROKE_WIDTH = 6;
/** Fraction of the ring the gradient arc covers. */
const ARC_FRACTION = 0.28;
/** Time for the arc to rotate once, ms. */
const ROTATION_PERIOD = 1100;
/** Radius of the centre dot, px. */
const CENTRE_DOT_RADIUS = 4;
/** Reduced motion: the still spinner's alpha pulses between these over one period, ms. */
const PULSE_MIN_ALPHA = 0.55;
const PULSE_MAX_ALPHA = 1;
const PULSE_PERIOD = 2400;
/** Alpha of the frozen spinner once the cover turns out to be missing. */
const MISSING_ALPHA = 0.4;
/** Alpha of the whole placeholder while the card is hovered (the preview button sits over it). */
const DIMMED_ALPHA = 0.3;
/** How long hover dimming takes, ms. */
const DIM_DURATION = 200;
/** "NO COVER" label: size (px), letter spacing (px), and its centre's rise above the thumbnail's bottom edge (px). */
const MISSING_LABEL_SIZE = 9;
const MISSING_LABEL_LETTER_SPACING = 1.2;
const MISSING_LABEL_BOTTOM_RISE = 12;
/**
 * Spreads consecutive set ids evenly around the rotation (the golden
 * ratio's fractional part), so a grid of cards doesn't spin in lockstep.
 */
const PHASE_SPREAD = 0.618_034;

const FULL_TURN = Math.PI * 2;

/**
 * Stands in for a beatmap card's cover art while it loads (the picked "P3
 * spinner"): a border-coloured ring with a brand-gradient arc rotating
 * around a centre dot, its starting angle offset per set. Under reduced
 * motion the arc holds still and the spinner pulses instead. If the cover
 * never arrives it freezes, dimmed, with a "NO COVER" label. The owner
 * drives it from its frame hook through `update`.
 */
export class CoverPlaceholder extends Container {
    /** Hover dimming; the placeholder's own alpha is left to the owner's fade-out. */
    private readonly dimLayer = new Container();
    private readonly spinner = new Container();
    private readonly arc = new Graphics();
    private readonly missingLabel: Text;
    /** Fraction of a turn this card's arc starts at, 0–1. */
    private phase = 0;
    private missing = false;

    /** Sized to the thumbnail it fills (`width` × `height`, px); the spinner sits at its centre. */
    constructor(width: number, height: number) {
        super();
        const track = new Graphics()
            .circle(0, 0, RING_RADIUS)
            .stroke({ width: RING_STROKE_WIDTH, color: KangaColors.border });
        this.arc
            .arc(0, 0, RING_RADIUS, 0, ARC_FRACTION * FULL_TURN)
            .stroke({ width: RING_STROKE_WIDTH, fill: brandGradient("diagonal"), cap: "round" });
        const dot = new Graphics().circle(0, 0, CENTRE_DOT_RADIUS).fill(KangaColors.foreground);
        this.spinner.addChild(track, this.arc, dot);
        this.spinner.position.set(width / 2, height / 2);
        this.missingLabel = label(strings().listing.set.noCover, {
            size: MISSING_LABEL_SIZE,
            weight: "700",
            letterSpacing: MISSING_LABEL_LETTER_SPACING,
            color: KangaColors.muted,
        });
        this.missingLabel.anchor.set(ANCHOR_CENTRE);
        this.missingLabel.position.set(width / 2, height - MISSING_LABEL_BOTTOM_RISE);
        this.dimLayer.addChild(this.spinner, this.missingLabel);
        this.addChild(this.dimLayer);
        this.eventMode = "none";
    }

    /** Start over for another set (cards are pooled): spinning, at that set's phase. */
    reset(setId: number): void {
        this.phase = (setId * PHASE_SPREAD) % 1;
        this.missing = false;
        this.missingLabel.visible = false;
        this.alpha = 1;
        this.visible = true;
        this.update(0);
    }

    /** The cover will not come: stop animating and say so. */
    showMissing(): void {
        this.missing = true;
        this.spinner.alpha = MISSING_ALPHA;
        this.missingLabel.visible = true;
    }

    /** Dim under the hovered card's preview button. */
    setDimmed(dimmed: boolean, instant: boolean): void {
        tween(this.dimLayer, { alpha: dimmed ? DIMMED_ALPHA : 1 }, { duration: instant ? 0 : DIM_DURATION });
    }

    /** Pose for `elapsedMs` since the card was bound. */
    update(elapsedMs: number): void {
        if (this.missing || !this.visible) return;
        if (reducedMotion.value) {
            this.arc.rotation = this.phase * FULL_TURN;
            const wave = (1 - Math.cos((elapsedMs / PULSE_PERIOD + this.phase) * FULL_TURN)) / 2;
            this.spinner.alpha = PULSE_MIN_ALPHA + (PULSE_MAX_ALPHA - PULSE_MIN_ALPHA) * wave;
            return;
        }
        this.arc.rotation = (elapsedMs / ROTATION_PERIOD + this.phase) * FULL_TURN;
        this.spinner.alpha = 1;
    }
}
