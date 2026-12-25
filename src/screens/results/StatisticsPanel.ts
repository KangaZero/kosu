import { Container, Graphics, type Text } from "pixi.js";
import type { Selection } from "@/app/Game";
import type { HitWindows } from "@/beatmap/difficultyFormulas";
import { formatNumber, formatOffsetMs, formatTime } from "@/core/format";
import { clamp01 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { hitErrorColour } from "@/gameplay/hud/hitErrorColour";
import type { ScoreResult } from "@/gameplay/ScoreResult";
import { TIMED_HIT_RESULTS } from "@/gameplay/scoring/ScoreProcessor";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { HALF_HEALTH } from "@/screens/results/rankingLayout";
import { easeOutQuint, errorStats, formatSigned, hitWindowsFor, timingHistogram } from "@/screens/results/resultsMath";
import { PANEL_H } from "@/screens/results/ScorePanel";
import { Box } from "@/ui/Box";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

export const STATS_W = 480;
const PAD = 24;
const HIST_TOP = 104;
const HIST_H = 200;
const GRAPH_TOP = 404;
/** Design px of the panel not given to the health graph (everything above it and the footer facts below). */
const NON_GRAPH_HEIGHT = 518;
/** The health graph takes whatever height the shared panel size leaves. */
const GRAPH_H = PANEL_H - NON_GRAPH_HEIGHT;
const RADIUS = Metrics.cornerRadius;
/** Width of the panel's outline and of its hairlines (histogram baseline, health midline), px. */
const BORDER_WIDTH = 1;
/** OD assumed when the difficulty doesn't state one. */
const FALLBACK_OD = 5;

/** Text rows (px from the panel's top): the timing heading, the average / UR line, and the judgement legend. */
const TIMING_HEADING_Y = 20;
const SUMMARY_Y = 46;
const LEGEND_Y = 70;
/** Legend items (px): the dot's top and corner radius, the label's offset from the dot, and the gap after each label. */
const LEGEND_DOT_Y = 4;
const LEGEND_DOT_RADIUS = 3;
const LEGEND_LABEL_X = 15;
const LEGEND_ITEM_GAP = 16;

/** The "on time" line (px): its width, and how far it reaches above the histogram. */
const ZERO_LINE_WIDTH = 1;
const ZERO_LINE_OVERHANG = 6;
/**
 * Labels under the histogram (px below its baseline): early / 0 / late, the
 * ±range labels (inset past early and late by the two insets), and the counts line.
 */
const AXIS_LABEL_GAP = 8;
const RANGE_LABEL_GAP = 9;
const RANGE_LABEL_LEFT_INSET = 44;
const RANGE_LABEL_RIGHT_INSET = 36;
const COUNTS_LABEL_GAP = 30;

/** Histogram bars: smallest width (px), width as a fraction of the bin's slot, and a bin's centre (in bins from its start). */
const BAR_MIN_WIDTH = 1.5;
const BAR_WIDTH_RATIO = 0.72;
const BIN_CENTRE = 0.5;
/** Histogram bars (px): an empty bin's dot height, the smallest bar, the tallest bar's gap below the top, and the corner radius. */
const EMPTY_BIN_HEIGHT = 3;
const BAR_MIN_HEIGHT = 3;
const BAR_HEADROOM = 4;
const BAR_CORNER_RADIUS = 3;

/** Health graph (px): the heading's height above the graph, its corner radius, and the line's inset from the top and bottom. */
const HEALTH_HEADING_OFFSET = 34;
const GRAPH_CORNER_RADIUS = 8;
const GRAPH_PADDING_Y = 4;
/** px the reveal mask reaches past the graph above and below, and its narrowest width. */
const GRAPH_MASK_BLEED = 4;
const GRAPH_MASK_MIN_WIDTH = 0.01;
/** Footer facts (px): their gap below the graph, and the value's top under the title. */
const FACTS_GAP = 26;
const FACT_VALUE_Y = 15;

/** Timeline offsets relative to the screen clock (ms). */
const T_IN = 600;
const T_BARS = 900;
const T_GRAPH = 1200;
/** ms: the panel fades in, the bars grow, the health graph wipes in. */
const FADE_IN_DURATION = 400;
const BARS_GROW_DURATION = 900;
const GRAPH_REVEAL_DURATION = 1100;
/** px the panel slides in from the left. */
const SLIDE_IN_DISTANCE = 30;
/** Progress changes (0–1) smaller than this skip a redraw. */
const REDRAW_EPSILON = 0.001;

/**
 * lazer's StatisticsPanel: hit timing distribution (bars coloured by the
 * hit window they fall in, centred on "on time") plus the HP graph.
 */
export class StatisticsPanel extends UIComponent {
    private readonly background = new Box({
        color: KangaColors.card,
        radius: RADIUS,
        border: { width: BORDER_WIDTH, color: KangaColors.border },
    });
    private readonly bars = new Graphics();
    private readonly graphLayer = new Container();
    private readonly graphMask = new Graphics();
    private readonly counts: number[];
    private readonly binWidth: number;
    private readonly range: number;
    private readonly windows: HitWindows;
    private lastBarK = -1;
    private lastGraphK = -1;
    private readonly histW = STATS_W - PAD * 2;

    constructor(
        private readonly result: ScoreResult,
        selection: Selection
    ) {
        super();
        const r = result;
        this.windows = hitWindowsFor(selection.diff.od ?? FALLBACK_OD, r.mods, r.modSettings);
        const hist = timingHistogram(r.hitErrors, this.windows.meh);
        this.counts = hist.counts;
        this.binWidth = hist.binWidth;
        this.range = hist.range;

        this.background.resize(STATS_W, PANEL_H);
        this.addChild(this.background);

        // --- timing distribution -------------------------------------------
        const text = strings().results.statistics;
        this.addChild(this.heading(text.hitTiming, TIMING_HEADING_Y));
        const stats = errorStats(r.hitErrors);
        const tendency = Math.abs(stats.mean) < 1 ? text.onTime : stats.mean < 0 ? text.early : text.late;
        const summary = r.hitErrors.length ? text.averageError(formatSigned(stats.mean), tendency) : text.noTimedHits;
        const sub = label(summary, {
            size: 13,
            weight: "600",
            color: KangaColors.muted,
        });
        sub.position.set(PAD, SUMMARY_Y);
        const ur = label(`${r.unstableRate.toFixed(2)} UR`, { size: 13, weight: "700", color: KangaColors.strokeFrom });
        ur.anchor.set(1, 0);
        ur.position.set(STATS_W - PAD, SUMMARY_Y);
        this.addChild(sub, ur);
        this.addChild(this.legend(LEGEND_Y));

        const axis = new Graphics();
        const baseY = HIST_TOP + HIST_H;
        axis.rect(PAD, baseY, this.histW, BORDER_WIDTH).fill(KangaColors.border);
        axis.rect(
            PAD + this.histW / 2 - ZERO_LINE_WIDTH / 2,
            HIST_TOP - ZERO_LINE_OVERHANG,
            ZERO_LINE_WIDTH,
            HIST_H + 10
        ).fill(KangaColors.border);
        this.addChild(axis, this.bars);
        const early = label(text.early, { size: 12, weight: "700", color: KangaColors.muted });
        early.position.set(PAD, baseY + AXIS_LABEL_GAP);
        const late = label(text.late, { size: 12, weight: "700", color: KangaColors.muted });
        late.anchor.set(1, 0);
        late.position.set(STATS_W - PAD, baseY + AXIS_LABEL_GAP);
        const zero = label("0", { size: 11, weight: "700", color: KangaColors.muted });
        zero.anchor.set(ANCHOR_CENTRE, 0);
        zero.position.set(STATS_W / 2, baseY + AXIS_LABEL_GAP);
        const minus = label(`-${Math.round(this.range)}ms`, { size: 11, weight: "600", color: KangaColors.muted });
        minus.position.set(PAD + RANGE_LABEL_LEFT_INSET, baseY + RANGE_LABEL_GAP);
        const plus = label(formatOffsetMs(this.range), { size: 11, weight: "600", color: KangaColors.muted });
        plus.anchor.set(1, 0);
        plus.position.set(STATS_W - PAD - RANGE_LABEL_RIGHT_INSET, baseY + RANGE_LABEL_GAP);
        this.addChild(early, late, zero, minus, plus);
        const counts = label(text.earlyLateCounts(stats.early, stats.late), {
            size: 12,
            weight: "600",
            color: KangaColors.muted,
        });
        counts.anchor.set(ANCHOR_CENTRE, 0);
        counts.position.set(STATS_W / 2, baseY + COUNTS_LABEL_GAP);
        this.addChild(counts);

        // --- health graph -----------------------------------------------------
        this.addChild(this.heading(text.health, GRAPH_TOP - HEALTH_HEADING_OFFSET));
        const graphBg = new Graphics()
            .roundRect(PAD, GRAPH_TOP, this.histW, GRAPH_H, GRAPH_CORNER_RADIUS)
            .fill(KangaColors.background)
            .rect(PAD, GRAPH_TOP + GRAPH_H / 2, this.histW, BORDER_WIDTH)
            .fill(KangaColors.border);
        this.addChild(graphBg, this.graphLayer, this.graphMask);
        this.drawHealth();
        this.graphLayer.mask = this.graphMask;

        // --- footer facts -------------------------------------------------------
        const facts: [string, string][] = [
            [text.length, formatTime(r.length)],
            [text.mapCombo, `${formatNumber(r.maxCombo)}/${formatNumber(r.mapMaxCombo)}x`],
            [text.hits, formatNumber(r.count300 + r.count100 + r.count50 + r.countMiss)],
        ];
        const colW = this.histW / facts.length;
        facts.forEach(([k, v], i) => {
            const c = new Container();
            const t = label(k, { size: 10, weight: "800", color: KangaColors.muted, letterSpacing: 1 });
            t.anchor.set(ANCHOR_CENTRE, 0);
            const val = label(v, { size: 16, weight: "700", color: KangaColors.foreground });
            val.anchor.set(ANCHOR_CENTRE, 0);
            val.position.set(0, FACT_VALUE_Y);
            c.addChild(t, val);
            c.position.set(PAD + colW * i + colW / 2, GRAPH_TOP + GRAPH_H + FACTS_GAP);
            this.addChild(c);
        });

        this.eventMode = "none";
        this.resize(STATS_W, PANEL_H);
    }

    private heading(text: string, y: number): Text {
        const t = label(text, { size: 17, weight: "700", color: KangaColors.muted });
        fitText(t, STATS_W - PAD * 2, text);
        t.position.set(PAD, y);
        return t;
    }

    private legend(y: number): Container {
        const c = new Container();
        let x = PAD;
        for (const judgement of TIMED_HIT_RESULTS) {
            const dot = new Graphics().roundRect(x, LEGEND_DOT_Y, 10, 10, LEGEND_DOT_RADIUS).fill(Colors[judgement]);
            const window = Math.round(this.windows[judgement]);
            const t = label(`${judgement} ±${window}ms`, { size: 11, weight: "600", color: KangaColors.muted });
            t.position.set(x + LEGEND_LABEL_X, 1);
            c.addChild(dot, t);
            x += LEGEND_LABEL_X + t.width + LEGEND_ITEM_GAP;
        }
        c.position.set(0, y);
        return c;
    }

    /** Draw bars at `k` (0..1) of their final height. */
    private drawBars(k: number): void {
        const g = this.bars;
        g.clear();
        const n = this.counts.length;
        const max = Math.max(1, ...this.counts);
        const slot = this.histW / n;
        const bw = Math.max(BAR_MIN_WIDTH, slot * BAR_WIDTH_RATIO);
        const baseY = HIST_TOP + HIST_H;
        for (let i = 0; i < n; i++) {
            const center = -this.range + this.binWidth * (i + BIN_CENTRE);
            const x = PAD + slot * i + (slot - bw) / 2;
            const c = elementAt(this.counts, i);
            if (c === 0) {
                // lazer draws empty bins as faint dots so the scale stays readable.
                g.roundRect(
                    x,
                    baseY - EMPTY_BIN_HEIGHT,
                    bw,
                    EMPTY_BIN_HEIGHT,
                    Math.min(EMPTY_BIN_HEIGHT / 2, bw / 2)
                ).fill({
                    color: hitErrorColour(center, this.windows),
                    alpha: 0.18,
                });
                continue;
            }
            const h = Math.max(BAR_MIN_HEIGHT, (c / max) * (HIST_H - BAR_HEADROOM) * k);
            g.roundRect(x, baseY - h, bw, h, Math.min(BAR_CORNER_RADIUS, bw / 2)).fill(
                hitErrorColour(center, this.windows)
            );
        }
    }

    private drawHealth(): void {
        const pts = this.result.healthGraph;
        const g = new Graphics();
        this.graphLayer.addChild(g);
        if (pts.length < 2) return;
        const t0 = elementAt(pts, 0)[0],
            t1 = elementAt(pts, pts.length - 1)[0];
        const span = Math.max(1, t1 - t0);
        const x = (t: number) => PAD + ((t - t0) / span) * this.histW;
        const y = (hp: number) => GRAPH_TOP + GRAPH_H - GRAPH_PADDING_Y - clamp01(hp) * (GRAPH_H - GRAPH_PADDING_Y * 2);
        const base = GRAPH_TOP + GRAPH_H;
        // Filled area per segment, green above half HP and red below (stable's ranking graph).
        for (let i = 1; i < pts.length; i++) {
            const [ta, ha] = elementAt(pts, i - 1);
            const [tb, hb] = elementAt(pts, i);
            const col = (ha + hb) / 2 >= HALF_HEALTH ? Colors.lime : Colors.red;
            g.poly([x(ta), y(ha), x(tb), y(hb), x(tb), base, x(ta), base]).fill({ color: col, alpha: 0.12 });
        }
        for (let i = 1; i < pts.length; i++) {
            const [ta, ha] = elementAt(pts, i - 1);
            const [tb, hb] = elementAt(pts, i);
            const col = (ha + hb) / 2 >= HALF_HEALTH ? Colors.lime : Colors.red;
            g.moveTo(x(ta), y(ha)).lineTo(x(tb), y(hb)).stroke({ width: 2, color: col, cap: "round", join: "round" });
        }
    }

    applyTime(t: number): void {
        const a = clamp01((t - T_IN) / FADE_IN_DURATION);
        this.alpha = a;
        this.pivot.x = -(1 - easeOutQuint(a)) * SLIDE_IN_DISTANCE;
        const k = easeOutQuint((t - T_BARS) / BARS_GROW_DURATION);
        if (Math.abs(k - this.lastBarK) > REDRAW_EPSILON) {
            this.lastBarK = k;
            this.drawBars(k);
        }
        const g = easeOutQuint((t - T_GRAPH) / GRAPH_REVEAL_DURATION);
        if (Math.abs(g - this.lastGraphK) > REDRAW_EPSILON) {
            this.lastGraphK = g;
            this.graphMask
                .clear()
                .rect(
                    PAD,
                    GRAPH_TOP - GRAPH_MASK_BLEED,
                    Math.max(GRAPH_MASK_MIN_WIDTH, this.histW * g),
                    GRAPH_H + GRAPH_MASK_BLEED * 2
                )
                .fill(Colors.white);
        }
    }
}
