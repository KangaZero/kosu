import { Graphics, type Text } from "pixi.js";
import { formatNumber } from "@/core/format";
import type { MonthlyPlays } from "@/gameplay/userStatistics";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Layout (px): space under the plot for the month labels, and the label size. */
const AXIS_HEIGHT = 18;
const LABEL_SIZE = 11;
/** The line's width, the dots' radius, and how opaque the area under the line is (0–1). */
const LINE_WIDTH = 2;
const DOT_RADIUS = 3;
const AREA_ALPHA = 0.18;
/** The plot keeps this much room above the highest month, so its dot isn't cut (px). */
const TOP_MARGIN = 14;

/**
 * osu-web's play history: counted plays per month as a line over a shaded
 * area, with the first and last month and the busiest month's count. It is
 * redrawn only when the months change, never per frame.
 */
export class PlayHistoryChart extends UIComponent {
    private readonly plot = new Graphics();
    private readonly firstMonth: Text;
    private readonly lastMonth: Text;
    private readonly peak: Text;
    private readonly emptyText: Text;
    /** The months last drawn, compared so an unchanged history isn't redrawn. */
    private drawnKey = "";
    private months: MonthlyPlays[] = [];

    constructor(width: number, height: number) {
        super();
        const muted = { size: LABEL_SIZE, weight: "600", color: KangaColors.muted } as const;
        this.firstMonth = label("", muted);
        this.lastMonth = label("", muted);
        this.lastMonth.anchor.set(1, 0);
        this.peak = label("", muted);
        this.emptyText = label("No plays yet.", muted);
        this.addChild(this.plot, this.firstMonth, this.lastMonth, this.peak, this.emptyText);
        this.eventMode = "none";
        this.resize(width, height);
    }

    setMonths(months: MonthlyPlays[]): void {
        const key = months.map((entry) => `${entry.month}:${entry.count}`).join(",");
        if (key === this.drawnKey) return;
        this.drawnKey = key;
        this.months = months;
        this.relayout();
    }

    protected override onResize(width: number, height: number): void {
        const months = this.months;
        const plotHeight = height - AXIS_HEIGHT;
        const plot = this.plot.clear();
        this.emptyText.visible = months.length === 0;
        for (const text of [this.firstMonth, this.lastMonth, this.peak]) text.visible = months.length > 0;
        if (months.length === 0) return;
        const highest = Math.max(1, ...months.map((entry) => entry.count));
        const step = months.length > 1 ? width / (months.length - 1) : 0;
        const points = months.map((entry, index) => ({
            x: months.length > 1 ? index * step : width / 2,
            y: plotHeight - (entry.count / highest) * (plotHeight - TOP_MARGIN),
        }));
        plot.moveTo(0, plotHeight).lineTo(width, plotHeight).stroke({ width: 1, color: KangaColors.border });
        const [first] = points;
        if (first && points.length > 1) {
            plot.moveTo(first.x, plotHeight);
            for (const point of points) plot.lineTo(point.x, point.y);
            plot.lineTo(width, plotHeight).closePath().fill({ color: KangaColors.strokeFrom, alpha: AREA_ALPHA });
            plot.moveTo(first.x, first.y);
            for (const point of points) plot.lineTo(point.x, point.y);
            plot.stroke({ width: LINE_WIDTH, color: KangaColors.strokeFrom, join: "round", cap: "round" });
        }
        for (const point of points) plot.circle(point.x, point.y, DOT_RADIUS);
        plot.fill(KangaColors.strokeTo);
        this.firstMonth.text = months[0]?.month ?? "";
        this.lastMonth.text = months.at(-1)?.month ?? "";
        this.firstMonth.position.set(0, plotHeight + 2);
        this.lastMonth.position.set(width, plotHeight + 2);
        this.lastMonth.visible = months.length > 1;
        this.peak.text = `${formatNumber(highest)} ${highest === 1 ? "play" : "plays"} at most`;
        this.peak.position.set(0, 0);
    }
}
