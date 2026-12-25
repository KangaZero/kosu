import { Container, Graphics, type Text } from "pixi.js";
import { snapToStep } from "@/core/math";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { brandGradient } from "@/ui/brandGradient";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";

/** A press resumes within this multiple of the circle's radius. */
const HIT_RADIUS_SCALE = 1.2;
/** The idle circle pulses by this fraction of its radius... */
const PULSE_AMPLITUDE = 0.08;
/** ...advancing its sine one radian per this many milliseconds. */
const PULSE_MILLISECONDS_PER_RADIAN = 150;
/** The circle's radius multiple while the cursor is over it. */
const HOVER_SCALE = 1.15;
/** The circle's card fill opacity (0–1) with the cursor over it, and otherwise. */
const HOVER_FILL_ALPHA = 0.85;
const IDLE_FILL_ALPHA = 0.7;
/** The ring's stroke width (px). */
const RING_WIDTH = 4;
/** The ring's radius snaps to this many steps per pixel, so the pulse redraws only on a visible change. */
const RING_STEPS_PER_PIXEL = 4;
/** The prompt's centre, as a fraction of the view height from the top. */
const PROMPT_TOP_FRACTION = 0.25;

/**
 * lazer's OsuResumeOverlay: after "continue", gameplay waits until the
 * player puts the cursor back on the brand-ringed circle (where it was
 * when they paused) and clicks or presses a gameplay key, so resuming never
 * costs a miss.
 */
export class ResumeOverlay extends Container {
    private readonly ring = new Graphics();
    private readonly text: Text;
    private clock = 0;
    private radius = 30;
    private drawnRingRadius = Number.NaN;
    private drawnHover = false;
    active = false;
    /** Target position in logical px: set only by show(), which also places the ring there. */
    private targetX = 0;
    private targetY = 0;

    constructor() {
        super();
        this.eventMode = "none";
        this.text = label(strings().player.resumePrompt, {
            size: 22,
            weight: "600",
            color: KangaColors.foreground,
            shadow: true,
        });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.addChild(this.ring, this.text);
        this.visible = false;
    }

    show(x: number, y: number, radius: number): void {
        this.active = true;
        this.visible = true;
        this.targetX = x;
        this.targetY = y;
        this.radius = Math.max(24, radius);
        this.clock = 0;
        this.ring.position.set(x, y);
    }

    hide(): void {
        this.active = false;
        this.visible = false;
    }

    /** True when a press at (x, y) should resume. */
    hits(x: number, y: number): boolean {
        return this.active && Math.hypot(x - this.targetX, y - this.targetY) <= this.radius * HIT_RADIUS_SCALE;
    }

    update(dt: number, viewW: number, viewH: number, cursorX: number, cursorY: number): void {
        if (!this.active) return;
        this.clock += dt;
        const over = this.hits(cursorX, cursorY);
        const pulse = 1 + PULSE_AMPLITUDE * Math.sin(this.clock / PULSE_MILLISECONDS_PER_RADIAN);
        const ringRadius = snapToStep(this.radius * (over ? HOVER_SCALE : pulse), RING_STEPS_PER_PIXEL);
        // Rebuilding the geometry allocates (triangulation, buffer upload): only when the ring visibly changes.
        if (ringRadius !== this.drawnRingRadius || over !== this.drawnHover) {
            this.drawnRingRadius = ringRadius;
            this.drawnHover = over;
            this.ring
                .clear()
                .circle(0, 0, ringRadius)
                .fill({ color: KangaColors.card, alpha: over ? HOVER_FILL_ALPHA : IDLE_FILL_ALPHA })
                .circle(0, 0, ringRadius)
                .stroke({ width: RING_WIDTH, fill: brandGradient("diagonal") });
        }
        this.text.position.set(viewW / 2, viewH * PROMPT_TOP_FRACTION);
    }
}
