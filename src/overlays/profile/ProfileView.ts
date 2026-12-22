import { Container, type Text } from "pixi.js";
import { formatNumber, formatPerformance, formatPlayTime } from "@/core/format";
import { COUNTED_GRADES, type UserStatisticsSnapshot } from "@/gameplay/userStatistics";
import { PlayHistoryChart } from "@/overlays/profile/PlayHistoryChart";
import { ProfileList } from "@/overlays/profile/ProfileList";
import {
    bestPerformanceRows,
    historyMonths,
    mostPlayedRows,
    recentPlayRows,
    statRowsOf,
} from "@/overlays/profile/profileRows";
import { GradePill } from "@/ui/GradePill";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** How many rows each list shows: osu-web pages Best performance and Most played by 5; kosu shows two pages' worth. */
const LIST_ROW_LIMIT = 10;

/** Font sizes (px): the pp figure, the strip's labels and values, section headings, stats rows. */
const PP_SIZE = 30;
const STRIP_LABEL_SIZE = 12;
const STRIP_VALUE_SIZE = 18;
const SECTION_SIZE = 18;
const SUBSECTION_SIZE = 15;
const STAT_SIZE = 13;
/** Layout (px): the header strip's height, the grade pills' size and spacing, a stats row's height, section gaps. */
const STRIP_HEIGHT = 58;
const PILL_WIDTH = 34;
const PILL_HEIGHT = 18;
const PILL_COUNT_GAP = 6;
const PILL_SPACING = 64;
const PILL_ROW_HEIGHT = 30;
const STAT_ROW_HEIGHT = 22;
const SECTION_GAP = 22;
const SECTION_HEADING_HEIGHT = 30;
const SUBSECTION_HEADING_HEIGHT = 26;
/** Gap between a strip label and its value, a footnote and the stats above it, and a pill and its count's baseline nudge (px). */
const LABEL_VALUE_GAP = 2;
const FOOTNOTE_TOP_GAP = 4;
const PILL_COUNT_NUDGE = 1;
const FOOTNOTE_HEIGHT = 20;
const CHART_HEIGHT = 110;
/** The play time column starts this far across the strip (0–1). */
const PLAY_TIME_COLUMN = 0.55;

/**
 * View profile's body (osu-web's profile page, offline): a header strip
 * with local pp, play time and the grade counts, the stats list, Best
 * performance, and the Historical section (play history, most played,
 * recent plays). Built at the card's fixed width; {@link update} refreshes
 * it from a statistics snapshot.
 */
export class ProfileView extends UIComponent {
    private readonly ppValue: Text;
    private readonly playTimeValue: Text;
    private readonly gradeCounts = new Map<string, Text>();
    private readonly statRows = new Container();
    private readonly footnote: Text;
    private readonly bestPerformance: ProfileList;
    private readonly historicalHeading: Text;
    private readonly historyHeading: Text;
    private readonly chart: PlayHistoryChart;
    private readonly mostPlayed: ProfileList;
    private readonly recentPlays: ProfileList;
    private height_ = 0;

    constructor(width: number) {
        super();
        const muted = { size: STRIP_LABEL_SIZE, weight: "600", color: KangaColors.muted } as const;
        const ppLabel = label("Local pp", muted);
        this.ppValue = label("", { size: PP_SIZE, weight: "800", color: KangaColors.foreground });
        this.ppValue.y = STRIP_LABEL_SIZE + LABEL_VALUE_GAP;
        const playTimeLabel = label("Play time", muted);
        this.playTimeValue = label("", { size: STRIP_VALUE_SIZE, weight: "700", color: KangaColors.foreground });
        playTimeLabel.x = this.playTimeValue.x = Math.round(width * PLAY_TIME_COLUMN);
        this.playTimeValue.y = STRIP_LABEL_SIZE + LABEL_VALUE_GAP;
        this.addChild(ppLabel, this.ppValue, playTimeLabel, this.playTimeValue);
        COUNTED_GRADES.forEach((grade, index) => {
            const pill = new GradePill(grade, PILL_WIDTH, PILL_HEIGHT);
            pill.position.set(index * PILL_SPACING, STRIP_HEIGHT);
            const count = label("0", { size: STAT_SIZE, weight: "700", color: KangaColors.foreground });
            count.position.set(pill.x + PILL_WIDTH + PILL_COUNT_GAP, STRIP_HEIGHT + PILL_COUNT_NUDGE);
            this.gradeCounts.set(grade, count);
            this.addChild(pill, count);
        });
        this.statRows.y = STRIP_HEIGHT + PILL_ROW_HEIGHT;
        this.footnote = label("", { size: STRIP_LABEL_SIZE, weight: "500", color: KangaColors.muted });
        const section = (text: string) =>
            label(text, { size: SECTION_SIZE, weight: "700", color: KangaColors.foreground });
        this.bestPerformance = new ProfileList(
            "Best performance",
            "No scores with pp yet. Pass a beatmap to set one.",
            width
        );
        this.historicalHeading = section("Historical");
        this.historyHeading = label("Play history", {
            size: SUBSECTION_SIZE,
            weight: "700",
            color: KangaColors.foreground,
        });
        this.chart = new PlayHistoryChart(width, CHART_HEIGHT);
        this.mostPlayed = new ProfileList("Most played beatmaps", "No plays yet.", width);
        this.recentPlays = new ProfileList("Recent plays (24h)", "No plays in the last 24 hours.", width);
        this.addChild(
            this.statRows,
            this.footnote,
            this.bestPerformance,
            this.historicalHeading,
            this.historyHeading,
            this.chart,
            this.mostPlayed,
            this.recentPlays
        );
        this.eventMode = "passive";
        this.resize(width, 0);
    }

    /** The body's height after the last {@link update} (px). */
    get contentHeight(): number {
        return this.height_;
    }

    update(statistics: UserStatisticsSnapshot, now: number): void {
        this.ppValue.text = formatPerformance(statistics.performance.pp);
        this.playTimeValue.text = formatPlayTime(statistics.playTimeMs);
        for (const grade of COUNTED_GRADES) {
            const count = this.gradeCounts.get(grade);
            if (count) count.text = formatNumber(statistics.grades[grade]);
        }
        this.drawStatRows(statistics);
        let y = this.statRows.y + this.statRows.height;
        const missing = statistics.scoresWithoutPerformance;
        this.footnote.visible = missing > 0;
        if (missing > 0) {
            this.footnote.text = `${formatNumber(missing)} ${missing === 1 ? "score" : "scores"} from before kosu saved pp ${missing === 1 ? "isn't" : "aren't"} counted.`;
            this.footnote.y = y + FOOTNOTE_TOP_GAP;
            y += FOOTNOTE_HEIGHT;
        }
        y += SECTION_GAP;
        this.bestPerformance.setRows(bestPerformanceRows(statistics.bestPerformance.slice(0, LIST_ROW_LIMIT)));
        this.bestPerformance.y = y;
        y += this.bestPerformance.contentHeight + SECTION_GAP;
        this.historicalHeading.y = y;
        y += SECTION_HEADING_HEIGHT;
        this.historyHeading.y = y;
        y += SUBSECTION_HEADING_HEIGHT;
        this.chart.setMonths(historyMonths(statistics.monthlyPlayCounts));
        this.chart.y = y;
        y += CHART_HEIGHT + SECTION_GAP;
        this.mostPlayed.setRows(mostPlayedRows(statistics.mostPlayed.slice(0, LIST_ROW_LIMIT)));
        this.mostPlayed.y = y;
        y += this.mostPlayed.contentHeight + SECTION_GAP;
        this.recentPlays.setRows(recentPlayRows(statistics.recentPlays, now).slice(0, LIST_ROW_LIMIT));
        this.recentPlays.y = y;
        y += this.recentPlays.contentHeight;
        this.height_ = y;
    }

    private drawStatRows(statistics: UserStatisticsSnapshot): void {
        for (const child of this.statRows.removeChildren()) child.destroy({ children: true });
        statRowsOf(statistics).forEach((row, index) => {
            const name = label(row.label, { size: STAT_SIZE, weight: "600", color: KangaColors.muted });
            const value = label(row.value, { size: STAT_SIZE, weight: "700", color: KangaColors.foreground });
            value.anchor.set(1, 0);
            name.y = value.y = index * STAT_ROW_HEIGHT;
            value.x = this.w;
            this.statRows.addChild(name, value);
        });
    }
}
