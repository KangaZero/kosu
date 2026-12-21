import { type BitmapText, Container, Graphics } from "pixi.js";
import type { FrameStats } from "@/app/FrameLoop";
import { counterText } from "@/ui/text";
import { KangaColors, KangaStatusColors, Metrics } from "@/ui/theme";

/** The text refreshes this often (ms). */
const REFRESH_INTERVAL_MS = 250;
/** "n shown" appears once fewer than this fraction of the drawn frames reach the screen. */
const SHOWN_REPORT_RATIO = 0.9;
/** Rate colours: success above the first fraction of the limiter's target, warning above the second, else danger. */
const KEEPING_UP_RATIO = 0.9;
const STRUGGLING_RATIO = 0.45;
/** Gap (px) between the fps and the detail text. */
const TEXT_GAP = 8;
/** Background box (px): its padding around both texts, how far it reaches right of them, and its top above the baseline. */
const BACKGROUND_PADDING = 20;
const BACKGROUND_RIGHT_OVERHANG = 6;
const BACKGROUND_TOP = 22;
/** Height of the background pill, and the width of its outline, px. */
const BACKGROUND_HEIGHT = 24;
const BACKGROUND_BORDER_WIDTH = 1;

/**
 * lazer-style FPS display (bottom-right): frames drawn per second, then
 * updates per second (lazer's update rate; kosu updates once per drawn
 * frame), how many frames reached the screen when fewer did, the CPU time
 * of an update + draw and the longest gap between frames. The rate is
 * coloured by how close it is to the limiter's target. Bitmap text, so
 * updating it costs nothing.
 */
export class FpsCounter extends Container {
    private readonly bg = new Graphics();
    private readonly fpsText: BitmapText;
    private readonly msText: BitmapText;
    private accum = 0;

    constructor(private readonly stats: Readonly<FrameStats>) {
        super();
        this.fpsText = counterText("60fps", { size: 15 });
        this.msText = counterText("60ups", { size: 11, light: true, color: KangaColors.muted });
        this.fpsText.anchor.set(1, 1);
        this.msText.anchor.set(1, 1);
        this.addChild(this.bg, this.fpsText, this.msText);
        this.eventMode = "none";
        this.visible = false;
    }

    update(dt: number): void {
        if (!this.visible) return;
        this.accum += dt;
        if (this.accum < REFRESH_INTERVAL_MS) return;
        this.accum = 0;
        const s = this.stats;
        const draw = Math.round(s.drawHz);
        this.fpsText.text = `${draw}fps`;
        // Frames drawn outside rAF can be dropped before they're shown (browser flags with a cap).
        const shown = s.presentedHz < s.drawHz * SHOWN_REPORT_RATIO ? ` · ${Math.round(s.presentedHz)} shown` : "";
        this.msText.text = `${Math.round(s.updateHz)}ups${shown} · ${s.workMs.toFixed(1)}ms · ${s.worstGapMs.toFixed(0)}`;
        // Success while the loop keeps up with what the limiter asks for.
        const ratio = s.drawHz / Math.max(1, s.targetHz);
        const color =
            ratio > KEEPING_UP_RATIO
                ? KangaStatusColors.success
                : ratio > STRUGGLING_RATIO
                  ? KangaStatusColors.warning
                  : KangaStatusColors.danger;
        this.fpsText.tint = color;
        this.msText.position.set(0, 0);
        this.fpsText.position.set(-this.msText.width - TEXT_GAP, 0);
        const width = this.fpsText.width + this.msText.width + BACKGROUND_PADDING;
        this.bg
            .clear()
            .roundRect(
                -width + BACKGROUND_RIGHT_OVERHANG,
                -BACKGROUND_TOP,
                width,
                BACKGROUND_HEIGHT,
                Metrics.cornerRadius
            )
            .fill(KangaColors.card)
            .stroke({ width: BACKGROUND_BORDER_WIDTH, color: KangaColors.border });
    }
}
