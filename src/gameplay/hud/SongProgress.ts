import { type BitmapText, Container, Graphics } from "pixi.js";
import type { PlayableBeatmap } from "@/beatmap/types";
import { formatTime } from "@/core/format";
import { clamp01 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { MILLISECONDS_PER_SECOND, PERCENT_PER_UNIT } from "@/core/units";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { brandGradient } from "@/ui/brandGradient";
import { counterText } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";

const COLUMNS = 100;
const GRAPH_H = 36;
const BAR_H = 5;
const LABEL_H = 22;
/** Gap between the time labels' baseline and the graph (or bar) below them. */
const LABEL_GAP = 4;
/** The elapsed / remaining labels' inset from the left / right edge. */
const LABEL_SIDE_INSET = 8;
/** Each graph column is inset this far on both sides, leaving a gap between columns. */
const COLUMN_INSET = 0.5;
/** Graph column alpha (0–1): passed and still to come. */
const PASSED_COLUMN_ALPHA = 0.5;
const UPCOMING_COLUMN_ALPHA = 0.15;

/**
 * lazer's song progress (bottom): object-density graph that lights up as
 * the song passes, a thin fill bar, and elapsed / percent / remaining.
 */
export class SongProgress extends Container {
    private readonly graph = new Graphics();
    private readonly bar = new Graphics();
    private readonly elapsed: BitmapText;
    private readonly percent: BitmapText;
    private readonly remaining: BitmapText;
    private readonly density: number[];
    private readonly start: number;
    private readonly end: number;
    private w = 800;
    private drawnColumn = -2;
    private drawnFill = NaN;
    private drawnWidth = NaN;
    private lastSecond = NaN;
    private _showGraph = true;

    constructor(beatmap: PlayableBeatmap) {
        super();
        this.eventMode = "none";
        this.start = beatmap.startTime;
        this.end = Math.max(beatmap.endTime, this.start + 1);
        const counts = new Array<number>(COLUMNS).fill(0);
        for (const h of beatmap.hitObjects) {
            const a = Math.floor(((h.time - this.start) / (this.end - this.start)) * COLUMNS);
            const b = Math.floor(((h.endTime - this.start) / (this.end - this.start)) * COLUMNS);
            for (let c = Math.max(0, a); c <= Math.min(COLUMNS - 1, b); c++) counts[c] = elementAt(counts, c) + 1;
        }
        const max = Math.max(1, ...counts);
        this.density = counts.map((c) => c / max);
        this.elapsed = counterText("0:00", { size: 14 });
        this.percent = counterText("0%", { size: 14 });
        this.remaining = counterText("0:00", { size: 14 });
        this.percent.anchor.set(ANCHOR_CENTRE, 1);
        this.elapsed.anchor.set(0, 1);
        this.remaining.anchor.set(1, 1);
        this.addChild(this.graph, this.bar, this.elapsed, this.percent, this.remaining);
    }

    /** lazer's "show difficulty graph": without it only the bar and times remain. */
    set showGraph(v: boolean) {
        if (v === this._showGraph) return;
        this._showGraph = v;
        this.graph.visible = v;
        this.layout(this.w);
    }

    /** Height above the origin, including the time labels (unscaled). */
    get blockHeight(): number {
        return BAR_H + (this._showGraph ? GRAPH_H : 0) + LABEL_H;
    }

    /** Its box (unscaled, origin bottom-left) at the current width. */
    get box(): { x: number; y: number; w: number; h: number } {
        return { x: 0, y: -this.blockHeight, w: this.w, h: this.blockHeight };
    }

    /** Lay out across `width`; the component's origin is its bottom-left. */
    layout(width: number): void {
        this.w = width;
        this.drawnColumn = -2;
        const y = -BAR_H - (this._showGraph ? GRAPH_H : 0) - LABEL_GAP;
        this.elapsed.position.set(LABEL_SIDE_INSET, y);
        this.percent.position.set(width / 2, y);
        this.remaining.position.set(width - LABEL_SIDE_INSET, y);
    }

    update(time: number, rate: number): void {
        const p = clamp01((time - this.start) / (this.end - this.start));
        const col = Math.floor(p * COLUMNS);
        if (col !== this.drawnColumn && this._showGraph) {
            this.drawnColumn = col;
            const g = this.graph;
            g.clear();
            const cw = this.w / COLUMNS;
            for (let i = 0; i < COLUMNS; i++) {
                const hgt = Math.max(1, elementAt(this.density, i) * GRAPH_H);
                g.rect(i * cw + COLUMN_INSET, -BAR_H - hgt, Math.max(1, cw - 1), hgt).fill({
                    color: i < col ? KangaColors.strokeFrom : Colors.white,
                    alpha: i < col ? PASSED_COLUMN_ALPHA : UPCOMING_COLUMN_ALPHA,
                });
            }
        }
        // Redraw the bar only when its fill moves by half a unit (each rebuild allocates geometry).
        const fill = Math.round(this.w * p * 2) / 2;
        if (fill !== this.drawnFill || this.w !== this.drawnWidth) {
            this.drawnFill = fill;
            this.drawnWidth = this.w;
            this.bar.clear().rect(0, -BAR_H, this.w, BAR_H).fill(KangaColors.border);
            // In local texture space the gradient stretches across the filled width.
            if (fill > 0) this.bar.rect(0, -BAR_H, fill, BAR_H).fill(brandGradient("horizontal"));
        }
        const second = Math.floor(time / MILLISECONDS_PER_SECOND);
        if (second !== this.lastSecond) {
            this.lastSecond = second;
            this.elapsed.text = formatTime(Math.max(0, time - this.start) / rate);
            this.remaining.text = `-${formatTime(Math.max(0, this.end - time) / rate)}`;
            this.percent.text = `${Math.floor(p * PERCENT_PER_UNIT)}%`;
        }
    }
}
