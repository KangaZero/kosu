import { Graphics, type Text } from "pixi.js";
import { damp } from "@/core/math";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { icon } from "@/ui/icons";
import { label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const SIZE = 44;
/** The pause glyph's size (px). */
const GLYPH_SIZE = 16;
/** Gap between the caption's right edge and the button (px). */
const CAPTION_GAP = 8;
/** The hit area reaches this far left of the button, over the caption (px). */
const CAPTION_HIT_WIDTH = 120;
/** A released hold drains this many times faster than it fills. */
const HOLD_DRAIN_RATE = 3;
/** The button brightens while the pointer is within this distance of its centre (px). */
const REVEAL_DISTANCE = 160;
/** Opacity (0–1) while the pointer is far away and nothing is held. */
const IDLE_ALPHA = 0.25;
/** Half-life of the fade between idle and shown (ms). */
const REVEAL_HALF_LIFE = 80;
/** The caption starts fading in once the button's opacity passes this (0–1). */
const CAPTION_FADE_START = 0.4;
/** The ring sits this far inside the button's edge (px). */
const RING_INSET = 3;

/**
 * lazer's HoldForMenuButton (bottom-right): hold it to pause. It's the
 * only way to reach the pause menu on touch screens, and it's harmless
 * with a mouse: a stray click never pauses, it has to be held.
 */
export class HoldForMenuButton extends UIComponent {
    private readonly ring = new Graphics();
    private readonly caption: Text;
    private readonly glyph: Text;
    private held = 0;
    /** Hold time before it pauses (Settings → Gameplay → hold-to-confirm). */
    holdMs = 200;
    private holding = false;
    private fired = false;
    /** Faint until the pointer comes near (or always shown on touch). */
    private shown = 0.25;
    /** Hold progress the ring was last drawn at (-1: never drawn). */
    private drawnProgress = -1;
    onHeld: (() => void) | null = null;

    constructor() {
        super();
        this.caption = label(strings().player.holdForMenu, { size: 13, weight: "600", color: KangaColors.muted });
        this.caption.anchor.set(1, ANCHOR_CENTRE);
        this.glyph = icon("pause", GLYPH_SIZE, KangaColors.foreground);
        this.addChild(this.caption, this.ring, this.glyph);
        this.makeInteractive({ sounds: false, rectHitArea: false });
        this.on("pointerdown", () => this.beginHold());
        const stop = () => (this.holding = false);
        this.on("pointerup", stop);
        this.on("pointerupoutside", stop);
        this.resize(SIZE, SIZE);
    }

    /**
     * Start holding. Gameplay calls this directly while the pointer is
     * locked (Pixi can't hit-test a locked pointer); any release ends it.
     */
    beginHold(): void {
        this.holding = true;
        this.fired = false;
        if (typeof window !== "undefined") {
            window.addEventListener("pointerup", () => (this.holding = false), { once: true, passive: true });
        }
    }

    protected override onResize(w: number, h: number): void {
        this.glyph.position.set(w / 2, h / 2);
        this.caption.position.set(-CAPTION_GAP, h / 2);
        this.hitArea = { contains: (x: number, y: number) => x >= -CAPTION_HIT_WIDTH && x <= w && y >= 0 && y <= h };
    }

    /** True when a logical-space point is over the button (gameplay ignores those presses). */
    containsPoint(x: number, y: number): boolean {
        return (
            this.visible &&
            x >= this.x - CAPTION_HIT_WIDTH &&
            x <= this.x + this._w &&
            y >= this.y &&
            y <= this.y + this._h
        );
    }

    update(dt: number, pointer: { x: number; y: number }, touch: boolean): void {
        if (this.holding && !this.fired) {
            this.held += dt;
            if (this.held >= this.holdMs) {
                this.fired = true;
                this.held = 0;
                this.onHeld?.();
            }
        } else {
            this.held = Math.max(0, this.held - dt * HOLD_DRAIN_RATE);
        }
        const near =
            Math.hypot(pointer.x - (this.x + this._w / 2), pointer.y - (this.y + this._h / 2)) < REVEAL_DISTANCE;
        this.shown = damp(this.shown, touch || near || this.held > 0 ? 1 : IDLE_ALPHA, REVEAL_HALF_LIFE, dt);
        this.alpha = this.shown;
        this.caption.alpha = Math.max(0, (this.shown - CAPTION_FADE_START) / (1 - CAPTION_FADE_START));
        const p = this.holdMs > 0 ? Math.min(1, this.held / this.holdMs) : 0;
        // Rebuilding the ring's geometry allocates (stroke triangulation), so only redraw when it changes.
        if (p === this.drawnProgress) return;
        this.drawnProgress = p;
        const r = SIZE / 2 - RING_INSET;
        this.ring
            .clear()
            .circle(SIZE / 2, SIZE / 2, r)
            .fill({ color: Colors.black, alpha: 0.4 })
            .circle(SIZE / 2, SIZE / 2, r)
            .stroke({ width: 2, color: KangaColors.border });
        if (p > 0) {
            this.ring
                .arc(SIZE / 2, SIZE / 2, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2)
                .stroke({ width: 3, color: KangaColors.strokeFrom });
        }
    }
}
