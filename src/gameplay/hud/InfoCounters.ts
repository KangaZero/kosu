import { type BitmapText, Container, type Text } from "pixi.js";
import { Easing } from "@/core/easing";
import { formatStars } from "@/core/format";
import { elementAt } from "@/core/typeHelpers";
import { strings } from "@/localisation";
import { counterText, fitText, label } from "@/ui/text";
import { Colors, KangaColors, starColor } from "@/ui/theme";

/** A box in a component's own units. */
export interface UnitBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** What the beatmap info component shows. */
export interface BeatmapInfo {
    artist: string;
    title: string;
    version: string;
    creator: string;
    /** Star rating with the mods played (null when unknown). */
    stars: number | null;
    /** Mod acronyms, in display order. */
    mods: readonly string[];
}

const INFO_WIDTH = 520;
/** Tops of the beatmap info's second (difficulty) and third (stars and mods) lines, layout units. */
const DIFFICULTY_LINE_Y = 27;
const STATS_LINE_Y = 49;
/** The beatmap info box is at least this wide, layout units. */
const MIN_INFO_WIDTH = 40;
/** Text resolution changes smaller than this keep the current text textures. */
const RESOLUTION_EPSILON = 0.01;
/** Suffix counters: the shared baseline of value and suffix, and the gap between them, layout units. */
const COUNTER_BASELINE = 30;
const SUFFIX_GAP = 4;
/** The unstable rate counter's alpha (0–1) before the first hit. */
const DIMMED_ALPHA = 0.5;
/** UR is shown to two decimals: multiplied by this, rounded, divided back. */
const UR_PRECISION_SCALE = 100;
/** pp changes smaller than this don't restart the roll. */
const PP_CHANGE_EPSILON = 1e-9;
/** The pp counter's OutQuint roll to each new value, ms. */
const PP_ROLL_DURATION = 500;

/**
 * Beatmap info (lazer's BeatmapAttributeText, combined): "Artist - Title"
 * over "[Difficulty] mapped by Mapper" and the star rating with mods.
 * Origin: top-left; units are layout units.
 */
export class BeatmapInfoDisplay extends Container {
    private readonly texts: Text[];
    private readonly measured: UnitBox;

    constructor(info: BeatmapInfo) {
        super();
        this.eventMode = "none";
        const title = label("", { size: 22, weight: "700", shadow: true });
        fitText(title, INFO_WIDTH, `${info.artist} - ${info.title}`);
        const diff = label("", { size: 16, weight: "600", color: KangaColors.muted, shadow: true });
        const text = strings().player.beatmapInfo;
        fitText(diff, INFO_WIDTH, text.mappedBy(info.version, info.creator));
        diff.y = DIFFICULTY_LINE_Y;
        const parts: string[] = [];
        if (info.stars !== null) parts.push(`★ ${formatStars(info.stars)}`);
        if (info.mods.length) parts.push(`+${info.mods.join("")}`);
        const stats = label(parts.join("   ") || text.noMods, {
            size: 16,
            weight: "700",
            color: info.stars !== null ? starColor(info.stars) : KangaColors.muted,
            shadow: true,
        });
        stats.y = STATS_LINE_Y;
        this.texts = [title, diff, stats];
        this.addChild(...this.texts);
        const w = Math.max(...this.texts.map((t) => t.width));
        this.measured = { x: 0, y: 0, w: Math.max(MIN_INFO_WIDTH, w), h: stats.y + stats.height };
    }

    get box(): UnitBox {
        return this.measured;
    }

    /** Render text at the pixel scale it is shown at (stays crisp when scaled up). */
    setResolution(r: number): void {
        for (const t of this.texts) if (Math.abs(t.resolution - r) > RESOLUTION_EPSILON) t.resolution = r;
    }
}

/** A value + small suffix counter (bitmap digits), top-left origin. */
abstract class SuffixCounter extends Container {
    protected readonly value: BitmapText;
    private readonly suffix: BitmapText;
    private measured: UnitBox = { x: 0, y: 0, w: 1, h: 32 };

    constructor(suffixText: string, sample: string, suffixColor: number) {
        super();
        this.eventMode = "none";
        this.value = counterText(sample, { size: 30 });
        this.suffix = counterText(suffixText, { size: 16, color: suffixColor });
        this.value.anchor.set(0, 1);
        this.suffix.anchor.set(0, 1);
        this.value.y = this.suffix.y = COUNTER_BASELINE;
        this.addChild(this.value, this.suffix);
        this.setText(sample);
        this.setText("0");
    }

    protected setText(t: string): void {
        if (this.value.text === t) return;
        this.value.text = t;
        this.suffix.x = this.value.width + SUFFIX_GAP;
        this.measured = { x: 0, y: 0, w: this.suffix.x + this.suffix.width, h: 32 };
    }

    /** Sized to the text shown (lazer's autosize): the layout's origin keeps that edge in place as it changes. */
    get box(): UnitBox {
        return this.measured;
    }
}

/**
 * lazer's UnstableRateCounter: "UR" after 10 × the standard deviation of
 * hit errors (rate-adjusted), dimmed until the first hit.
 */
export class UnstableRateCounter extends SuffixCounter {
    private shown = NaN;

    constructor() {
        super("UR", "000.00", KangaColors.strokeFrom);
        this.alpha = DIMMED_ALPHA;
    }

    set(ur: number | null): void {
        this.alpha = ur === null ? DIMMED_ALPHA : 1;
        const v = ur === null ? 0 : Math.round(ur * UR_PRECISION_SCALE) / UR_PRECISION_SCALE;
        if (v === this.shown) return;
        this.shown = v;
        this.setText(v.toFixed(2));
    }
}

/**
 * lazer's PerformancePointsCounter: the pp the play so far is worth (an
 * estimate, see gameplay/performance), rolling to each new value.
 */
export class PerformancePointsCounter extends SuffixCounter {
    private from = 0;
    private to = 0;
    private shownValue = 0;
    private elapsed = 0;
    private shown = -1;

    constructor() {
        super("pp", "0000", KangaColors.strokeTo);
    }

    set(pp: number): void {
        if (Math.abs(pp - this.to) < PP_CHANGE_EPSILON) return;
        this.from = this.shownValue;
        this.to = pp;
        this.elapsed = 0;
    }

    update(dt: number): void {
        this.elapsed += dt;
        const t = Math.min(1, this.elapsed / PP_ROLL_DURATION);
        this.shownValue = this.from + (this.to - this.from) * Easing.OutQuint(t);
        const v = Math.round(this.shownValue);
        if (v === this.shown) return;
        this.shown = v;
        this.setText(String(v));
    }
}

const ROW_H = 24;
/** Each judgement row's count column, layout units from the left. */
const COUNT_COLUMN_X = 52;
/** Space under each row's text within ROW_H; the box leaves off the last row's. */
const ROW_BOTTOM_GAP = 4;
const JUDGEMENTS = [
    { name: "300", color: Colors.great },
    { name: "100", color: Colors.ok },
    { name: "50", color: Colors.meh },
    { name: "Miss", color: Colors.miss },
] as const;

/** lazer's JudgementCounterDisplay: one row per result (300 / 100 / 50 / miss). Origin top-left. */
export class JudgementCounter extends Container {
    private readonly counts: BitmapText[] = [];
    private readonly shown = [-1, -1, -1, -1];

    constructor() {
        super();
        this.eventMode = "none";
        JUDGEMENTS.forEach((j, i) => {
            const name = counterText(j.name, { size: 18, color: j.color });
            const count = counterText("0", { size: 18 });
            name.y = count.y = i * ROW_H;
            count.x = COUNT_COLUMN_X;
            this.counts.push(count);
            this.addChild(name, count);
        });
    }

    get box(): UnitBox {
        return { x: 0, y: 0, w: 110, h: JUDGEMENTS.length * ROW_H - ROW_BOTTOM_GAP };
    }

    set(great: number, ok: number, meh: number, miss: number): void {
        [great, ok, meh, miss].forEach((v, i) => {
            if (v === this.shown[i]) return;
            this.shown[i] = v;
            elementAt(this.counts, i).text = String(v);
        });
    }
}
