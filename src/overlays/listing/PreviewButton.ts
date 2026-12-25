import { Graphics, type Text } from "pixi.js";
import { clamp01 } from "@/core/math";
import { tween } from "@/core/Tweener";
import { strings } from "@/localisation";
import { Icons, icon } from "@/ui/icons";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

export type PreviewState = "idle" | "loading" | "playing";

/** Ring thickness relative to its radius (lazer's CircularProgress InnerRadius = 0.2). */
const RING_THICKNESS = 0.2;
/** Re-sync the displayed ring to the clip when they drift further apart than this (0–1 of the clip). */
const PROGRESS_RESYNC_DRIFT = 0.03;
/** The ring only redraws when progress crosses one of this many steps per full sweep. */
const RING_REDRAW_STEPS = 2000;

/** Loading spinner: ms per radian of rotation, radius and stroke width relative to the icon size, and arc length in half turns (π radians). */
const SPINNER_MS_PER_RADIAN = 300;
const SPINNER_RADIUS_SCALE = 0.42;
const SPINNER_STROKE_SCALE = 0.16;
const SPINNER_ARC_HALF_TURNS = 1.4;

/** Glyph scale while hovered and while pressed. */
const HOVERED_GLYPH_SCALE = 1.15;
const PRESSED_GLYPH_SCALE = 0.9;
/** Disc alpha added on hover (0–1, capped at opaque). */
const HOVER_DISC_ALPHA_BOOST = 0.25;
/** Glyph scale transitions, ms: shrinking on press, springing back on release. */
const PRESS_DURATION = 200;
const RELEASE_DURATION = 500;

/**
 * Audio preview toggle (lazer's PlayButton + the CircularProgress in
 * BeatmapCardThumbnail): play glyph, stop glyph while playing with a
 * progress ring sweeping clockwise from the top, and a small spinner in
 * place of the glyph while the clip loads. Taps don't bubble to the card.
 */
export class PreviewButton extends UIComponent {
    private readonly disc = new Graphics();
    private readonly ring = new Graphics();
    private readonly spinner = new Graphics();
    private readonly glyph: Text;
    private state: PreviewState = "idle";
    private spin = 0;
    /** Displayed progress, advanced every frame and re-synced to the clip. */
    private shown = 0;
    private lastDrawn = -1;

    /**
     * @param radius button radius; the ring's outer edge sits on it
     */
    constructor(
        private readonly radius: number,
        private readonly iconSize: number,
        private readonly discAlpha: number
    ) {
        super();
        this.glyph = icon("play", iconSize, Colors.white);
        this.glyph.tint = KangaColors.foreground;
        this.spinner.alpha = 0;
        this.addChild(this.disc, this.ring, this.glyph, this.spinner);
        this.makeInteractive();
        this.on("pointertap", (e) => e.stopPropagation());
        this.resize(radius * 2, radius * 2);
        this.tooltip = strings().listing.actions.preview;
    }

    get previewState(): PreviewState {
        return this.state;
    }

    setState(next: PreviewState): void {
        if (next === this.state) return;
        const previous = this.state;
        this.state = next;
        this.glyph.text = Icons[next === "idle" ? "play" : "stop"];
        this.layoutGlyph();
        const actions = strings().listing.actions;
        this.tooltip = next === "idle" ? actions.preview : actions.stopPreview;
        // lazer swaps the glyph for a spinner while the clip loads.
        const loading = next === "loading";
        tween(this.glyph, { alpha: loading ? 0 : 1 }, { duration: 200, ease: "OutQuint" });
        tween(this.spinner, { alpha: loading ? 1 : 0 }, { duration: 200, ease: "OutQuint" });
        if (next === "playing") {
            this.shown = 0;
            this.lastDrawn = -1;
            this.ring.alpha = 1;
            this.ring.clear();
        } else if (previous === "playing") {
            // Stopped or finished: fade the ring rather than snapping it away.
            tween(
                this.ring,
                { alpha: 0 },
                { duration: 200, ease: "OutQuint", onComplete: () => this.state !== "playing" && this.ring.clear() }
            );
        }
    }

    /**
     * Per-frame while not idle. `progress` is 0..1 (NaN while unknown) and
     * `durationMs` the clip length: media clocks report in coarse steps, so
     * the ring advances at the clip's rate and only re-syncs on drift.
     */
    tick(dt: number, progress: number, durationMs: number): void {
        if (this.spinner.alpha > 0) this.drawSpinner(dt);
        if (this.state !== "playing") return;
        if (!Number.isFinite(progress)) return;
        const p = clamp01(progress);
        if (Number.isFinite(durationMs) && durationMs > 0) {
            this.shown += dt / durationMs;
            if (Math.abs(p - this.shown) > PROGRESS_RESYNC_DRIFT || p >= 1) this.shown = p;
        } else {
            this.shown = p;
        }
        this.shown = clamp01(this.shown);
        this.drawRing(this.shown);
    }

    private drawRing(p: number): void {
        const key = Math.round(p * RING_REDRAW_STEPS);
        if (key === this.lastDrawn) return;
        this.lastDrawn = key;
        const g = this.ring.clear();
        if (p <= 0) return;
        const w = this.radius * RING_THICKNESS;
        const r = this.radius - w / 2;
        const c = this.radius;
        if (p >= 1) {
            g.circle(c, c, r).stroke({ width: w, color: KangaColors.strokeFrom });
            return;
        }
        const a0 = -Math.PI / 2;
        const a1 = a0 + p * Math.PI * 2;
        // moveTo first: without it the arc is joined to the previous path
        // point by a straight segment (the old stray line from the left).
        g.moveTo(c + Math.cos(a0) * r, c + Math.sin(a0) * r)
            .arc(c, c, r, a0, a1)
            .stroke({ width: w, color: KangaColors.strokeFrom, cap: "butt" });
    }

    private drawSpinner(dt: number): void {
        this.spin += dt / SPINNER_MS_PER_RADIAN;
        const c = this.radius;
        const r = this.iconSize * SPINNER_RADIUS_SCALE;
        const a0 = this.spin;
        const a1 = a0 + Math.PI * SPINNER_ARC_HALF_TURNS;
        this.spinner
            .clear()
            .moveTo(c + Math.cos(a0) * r, c + Math.sin(a0) * r)
            .arc(c, c, r, a0, a1)
            .stroke({
                width: Math.max(2, this.iconSize * SPINNER_STROKE_SCALE),
                color: KangaColors.foreground,
                cap: "round",
            });
    }

    private layoutGlyph(): void {
        // Optical centring: the play triangle is weighted to the left.
        this.glyph.position.set(this._w / 2 + (this.state === "idle" ? 1 : 0), this._h / 2);
    }

    protected override onResize(w: number, h: number): void {
        this.disc
            .clear()
            .circle(w / 2, h / 2, Math.min(w, h) / 2)
            .fill({ color: Colors.black, alpha: 1 });
        this.disc.alpha = this.discAlpha;
        this.layoutGlyph();
        this.lastDrawn = -1;
    }

    protected override onHoverChange(hovered: boolean): void {
        // The glyph lights up in the accent on hover (lazer's OsuHoverContainer).
        this.glyph.tint = hovered ? KangaColors.strokeFrom : KangaColors.foreground;
        tween(this.glyph, { scale: hovered ? HOVERED_GLYPH_SCALE : 1 }, { duration: 300, ease: "OutQuint" });
        tween(
            this.disc,
            { alpha: hovered ? Math.min(1, this.discAlpha + HOVER_DISC_ALPHA_BOOST) : this.discAlpha },
            { duration: 200 }
        );
    }

    protected override onPressChange(pressed: boolean): void {
        tween(
            this.glyph,
            { scale: pressed ? PRESSED_GLYPH_SCALE : this.hovered ? HOVERED_GLYPH_SCALE : 1 },
            { duration: pressed ? PRESS_DURATION : RELEASE_DURATION, ease: pressed ? "OutQuint" : "OutElastic" }
        );
    }
}
