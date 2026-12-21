import { Graphics, type Text } from "pixi.js";
import { BindableNumber } from "@/core/Bindable";
import { clamp } from "@/core/math";
import { tween } from "@/core/Tweener";
import {
    BEATMAP_OFFSET_MAX,
    BEATMAP_OFFSET_MIN,
    BEATMAP_OFFSET_PRECISION,
    canCalibrate,
    describeAverage,
    errorHistogram,
    formatBeatmapOffset,
    type OffsetSuggestion,
    suggestOffset,
} from "@/gameplay/offsetCalibration";
import { beatmapOffsets } from "@/storage/BeatmapOffsets";
import { Button } from "@/ui/Button";
import { Slider } from "@/ui/Slider";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, KangaStatusColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const SLIDER_H = 52;
const GRAPH_H = 34;
/** Graph range (ms either side of zero) and bars. */
const GRAPH_RANGE = 60;
const GRAPH_BINS = 31;
const BUTTON_H = 30;
/** The "Previous play" block's vertical rhythm (px): gap above it, the heading row, and the gap under the graph. */
const REFERENCE_TOP_GAP = 10;
const HEADING_ROW_HEIGHT = 18;
const GRAPH_BOTTOM_GAP = 8;
/** The verdict text: never squeezed below this width, and kept this far from the heading (px). */
const VERDICT_MIN_WIDTH = 40;
const VERDICT_GAP = 8;
/** A mean error this large (ms, either way) tints the verdict as a warning. */
const VERDICT_WARNING_ERROR = 5;
/** The graph's backing corner radius (px). */
const GRAPH_CORNER_RADIUS = 4;
/** The histogram bars stay this far inside the graph's top and bottom (px). */
const BAR_INSET = 3;
/** Bars nearer the centre than these fractions of the half-width are greats, then oks; the rest mehs. */
const GREAT_ZONE_END = 0.35;
const OK_ZONE_END = 0.7;
/** The centre line's width and its inset from the graph's top and bottom (px). */
const CENTRE_LINE_WIDTH = 1;
const CENTRE_LINE_INSET = 2;
/** The mean marker triangle: half its width, and its tip below the graph's top (px). */
const MEAN_MARKER_HALF_WIDTH = 4;
const MEAN_MARKER_TIP = 5;

/**
 * lazer's BeatmapOffsetControl (player loader → audio settings): this
 * difficulty's own offset, and after a play "Previous play" with its
 * timing distribution and a button that sets the offset which would have
 * centred those hits ("Calibrate using last play"). Only offered when the
 * play had enough timed hits.
 */
export class BeatmapOffsetControl extends UIComponent {
    private readonly current = new BindableNumber(0, BEATMAP_OFFSET_MIN, BEATMAP_OFFSET_MAX, BEATMAP_OFFSET_PRECISION);
    private readonly slider: Slider;
    private readonly heading: Text;
    private readonly verdict: Text;
    private readonly graph = new Graphics();
    private readonly calibrate: Button;
    private suggestion: OffsetSuggestion | null = null;
    private errors: readonly number[] = [];
    private rate = 1;
    /** Owner callback: the control's height changed (the reference play appeared or went). */
    onHeightChange: (() => void) | null = null;

    constructor(private readonly key: string) {
        super();
        const store = beatmapOffsets();
        this.current.value = store.get(key);
        this.slider = new Slider("Beatmap offset", this.current, { format: formatBeatmapOffset, keyStep: 1 });
        this.slider.tooltip = "This difficulty only. Positive values delay hit timing (hit objects appear later).";
        this.disposer.add(this.current.bind((v) => store.set(key, v)));
        this.disposer.add(
            store.changed.add((k, v) => {
                if (k === key) this.current.value = v;
            })
        );
        this.heading = label("Previous play:", { size: 13, weight: "600", color: KangaColors.muted });
        this.verdict = label("", { size: 13, weight: "700" });
        this.verdict.anchor.set(1, 0);
        this.calibrate = new Button("Calibrate using last play", {
            color: KangaColors.strokeFrom,
            height: BUTTON_H,
            fontSize: 13,
        });
        this.calibrate.onActivate = () => {
            if (this.suggestion) this.current.value = this.suggestion.offset;
        };
        this.addChild(this.slider, this.heading, this.verdict, this.graph, this.calibrate);
        this.disposer.add(this.current.bind(() => this.updateButton()));
        this.disposer.add(
            store.played.add((k) => {
                if (k === key) this.refreshReference();
            })
        );
        this.refreshReference(false);
    }

    /** Re-read the difficulty's last play (after a retry, or coming back to the loader). */
    private refreshReference(notify = true): void {
        const play = beatmapOffsets().lastPlay(this.key);
        const suggestion = suggestOffset(play);
        const hadReference = !!this.suggestion;
        this.suggestion = suggestion;
        this.errors = play?.hitErrors ?? [];
        this.rate = play && play.rate > 0 ? play.rate : 1;
        const show = !!suggestion;
        this.heading.visible = this.verdict.visible = this.graph.visible = this.calibrate.visible = show;
        if (suggestion) this.verdict.text = describeAverage(suggestion.average);
        this.verdict.tint =
            suggestion && Math.abs(suggestion.average) >= VERDICT_WARNING_ERROR
                ? KangaStatusColors.warning
                : KangaColors.foreground;
        this.updateButton();
        const h = this.preferredHeight;
        if (h !== this._h) this.resize(this._w, h);
        else this.layout();
        if (show) {
            this.graph.alpha = 0;
            tween(this.graph, { alpha: 1 }, { duration: 400 });
        }
        if (notify && hadReference !== show) this.onHeightChange?.();
    }

    private updateButton(): void {
        const can = canCalibrate(this.current.value, this.suggestion);
        if (this.calibrate.enabled !== can) this.calibrate.enabled = can;
    }

    get dragging(): boolean {
        return this.slider.pressed;
    }

    get preferredHeight(): number {
        return (
            SLIDER_H +
            (this.suggestion ? REFERENCE_TOP_GAP + HEADING_ROW_HEIGHT + GRAPH_H + GRAPH_BOTTOM_GAP + BUTTON_H : 0)
        );
    }

    protected override onResize(): void {
        this.layout();
    }

    private layout(): void {
        const w = this._w;
        this.slider.resize(w, SLIDER_H);
        let y = SLIDER_H + REFERENCE_TOP_GAP;
        this.heading.position.set(0, y);
        fitText(this.verdict, Math.max(VERDICT_MIN_WIDTH, w - this.heading.width - VERDICT_GAP), this.verdict.text);
        this.verdict.position.set(w, y);
        y += HEADING_ROW_HEIGHT;
        this.drawGraph(w, y);
        y += GRAPH_H + GRAPH_BOTTOM_GAP;
        this.calibrate.resize(w, BUTTON_H);
        this.calibrate.position.set(0, y);
    }

    /** A small HitEventTimingDistributionGraph: bars per error bucket, the centre line, the mean marker. */
    private drawGraph(w: number, y: number): void {
        const g = this.graph.clear();
        if (!this.suggestion) return;
        // Errors in real ms, like the suggestion.
        const real = this.errors.map((e) => e / this.rate);
        const bins = errorHistogram(real, GRAPH_RANGE, GRAPH_BINS);
        const bw = w / GRAPH_BINS;
        g.roundRect(0, y, w, GRAPH_H, GRAPH_CORNER_RADIUS).fill(KangaColors.background);
        bins.forEach((v, i) => {
            if (v <= 0) return;
            const bh = Math.max(2, v * (GRAPH_H - BAR_INSET * 2));
            const centre = Math.abs(i - (GRAPH_BINS - 1) / 2) / ((GRAPH_BINS - 1) / 2);
            // Greats in the middle, then goods/mehs outwards (lazer's judgement colours).
            const color = centre < GREAT_ZONE_END ? Colors.great : centre < OK_ZONE_END ? Colors.ok : Colors.meh;
            g.roundRect(i * bw + 1, y + GRAPH_H - BAR_INSET - bh, Math.max(1, bw - 2), bh, 1).fill({
                color,
                alpha: 0.9,
            });
        });
        g.rect(
            w / 2 - CENTRE_LINE_WIDTH / 2,
            y + CENTRE_LINE_INSET,
            CENTRE_LINE_WIDTH,
            GRAPH_H - CENTRE_LINE_INSET * 2
        ).fill(KangaColors.muted);
        const mx = w / 2 + clamp(this.suggestion.average / GRAPH_RANGE, -1, 1) * (w / 2);
        g.poly([mx - MEAN_MARKER_HALF_WIDTH, y - 1, mx + MEAN_MARKER_HALF_WIDTH, y - 1, mx, y + MEAN_MARKER_TIP]).fill(
            KangaColors.strokeFrom
        );
    }
}
