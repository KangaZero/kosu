import { Container, Graphics, type Text, type Texture } from "pixi.js";
import { cachedBeatmapArt } from "@/app/beatmapArt";
import type { Game } from "@/app/Game";
import type { LibrarySet } from "@/beatmap/Library";
import type { DifficultySummary } from "@/beatmap/types";
import { formatStars } from "@/core/format";
import { LatestRequest } from "@/core/LatestRequest";
import { clamp01 } from "@/core/math";
import { tween } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import { adjustDifficulty, type ModSet, modsKey, playbackRate } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { effectiveAr, effectiveOd } from "@/screens/select/filter";
import { modAdjustedStars, ratingMods } from "@/screens/select/modStars";
import { coverFill, EDGE_HIDE, formatBpm, formatLength, wedgeCardGradient } from "@/screens/select/visuals";
import { type IconName, icon } from "@/ui/icons";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, Metrics, SelectColors, starColor, starTextColor } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

export const WEDGE_HEIGHT = 210;
const HARDER = SelectColors.harder;
const EASIER = SelectColors.easier;
/** Width until song select's first layout gives the real one (px). */
const INITIAL_WIDTH = 640;
/** How far the card runs past the screen's left edge, so the slide-in from the left never shows its end (px). */
const LEFT_OVERHANG = 60;
/** Width of the card's outline (px). */
const BORDER_WIDTH = 1;
/** On a set change the content fades in sliding left from this far right (px). */
const CONTENT_SLIDE_DISTANCE = 16;
/** Fraction of the wedge's width left of the attribute bars, which the title block shares. */
const TEXT_COLUMN_FRACTION = 0.6;
/** Title block width: at least the minimum, and this gap short of the bars (px). */
const MIN_TEXT_WIDTH = 120;
const TEXT_BARS_GAP = 40;
/** Left edge of the version, mapper and stats lines, and of the larger, nudged-left title and artist lines (px). */
const TEXT_LEFT = 28;
const LARGE_TEXT_LEFT = 26;
/** Tops of the version, title, artist and mapper lines (px). */
const VERSION_TOP = 18;
const TITLE_TOP = 42;
const ARTIST_TOP = 78;
const MAPPER_TOP = 108;
/** Stats row (length, BPM, circles, sliders): centre line up from the wedge bottom (px). */
const STATS_BOTTOM_OFFSET = 30;
/** Stats row: icon size, its centre past the item's left, the text's indent, and the gap before the next item (px). */
const STAT_ICON_SIZE = 13;
const STAT_ICON_CENTRE_X = 7;
const STAT_TEXT_INDENT = 18;
const STAT_GAP = 22;
/** Star pill: padding around the text (both sides together), right margin, top and height (px); fully rounded. */
const STAR_PILL_HORIZONTAL_PADDING = 18;
const STAR_PILL_RIGHT_MARGIN = 18;
const STAR_PILL_TOP = 16;
const STAR_PILL_HEIGHT = 22;
/** OD and AR bars run to 11, since rate mods push the effective values past 10. */
const EFFECTIVE_RATING_MAX = 11;
/** Row index of the star rating bar (after CS, HP, OD and AR). */
const STAR_BAR_INDEX = 4;
/** Bar block: widest it gets, room for the caption left of the bar, and room for the value right of it (px). */
const BARS_MAX_WIDTH = 270;
const BAR_CAPTION_WIDTH = 28;
const BAR_VALUE_ROOM = 70;
/** Narrowest a bar gets, and the value text's right edge past the bar's end (px). */
const MIN_BAR_WIDTH = 40;
const BAR_VALUE_OFFSET = 36;
/** Bar thickness (px); bars are fully rounded, and a non-empty fill is never narrower than a round dot. */
const BAR_THICKNESS = 6;
const MIN_BAR_FILL_WIDTH = BAR_THICKNESS;
/** Values within this of a whole number show without a decimal. */
const WHOLE_VALUE_TOLERANCE = 0.05;
/** Mods changing a value by less than this leave its bar unchanged. */
const UNCHANGED_TOLERANCE = 0.01;

interface Bar {
    caption: Text;
    value: Text;
    g: Graphics;
}

/**
 * lazer's BeatmapInfoWedge: a kosu card showing the selected
 * difficulty over its background, plus attribute bars that reflect the
 * active mods (red = harder, blue = easier than the map's base values).
 */
export class BeatmapInfoWedge extends UIComponent {
    private readonly shape = new Graphics();
    private readonly content = new Container();
    private readonly version: Text;
    private readonly title: Text;
    private readonly artist: Text;
    private readonly mapper: Text;
    private readonly starText: Text;
    private readonly starPill = new Graphics();
    private readonly stats: { glyph: Text; text: Text }[] = [];
    private readonly bars: Bar[] = [];
    private readonly barsLayer = new Container();
    private set: LibrarySet | null = null;
    private diff: DifficultySummary | null = null;
    private mods: ModSet = new Set();
    private texture: Texture | null = null;
    private readonly backgroundRequest = new LatestRequest();
    /** Mod-adjusted rating (null = show the difficulty's own). */
    private shownStars: number | null = null;
    private starsKey = "";

    constructor(private readonly game: Game) {
        super();
        this.version = label("", {
            size: 16,
            weight: "700",
            italic: true,
            color: KangaColors.strokeFrom,
            shadow: true,
        });
        this.title = label("", { size: 28, weight: "700", italic: true, color: KangaColors.foreground, shadow: true });
        this.artist = label("", { size: 18, weight: "600", italic: true, color: KangaColors.muted, shadow: true });
        this.mapper = label("", { size: 13, weight: "500", color: KangaColors.muted, shadow: true });
        this.starText = label("", { size: 13, weight: "800", color: Colors.white });
        this.starText.anchor.set(ANCHOR_CENTRE);
        this.content.addChild(this.version, this.title, this.artist, this.mapper, this.starPill, this.starText);
        const statIcons: IconName[] = ["clock", "music", "circle", "sliders"];
        for (const name of statIcons) {
            const glyph = icon(name, STAT_ICON_SIZE, KangaColors.strokeTo);
            const text = label("", { size: 14, weight: "600", color: KangaColors.foreground, shadow: true });
            text.anchor.set(0, ANCHOR_CENTRE);
            this.content.addChild(glyph, text);
            this.stats.push({ glyph, text });
        }
        for (const cap of ["CS", "HP", "OD", "AR", "★"]) {
            const caption = label(cap, { size: 12, weight: "700", color: KangaColors.muted, shadow: true });
            caption.anchor.set(0, ANCHOR_CENTRE);
            const value = label("", { size: 12, weight: "700", shadow: true });
            value.anchor.set(1, ANCHOR_CENTRE);
            const g = new Graphics();
            this.barsLayer.addChild(g, caption, value);
            this.bars.push({ caption, value, g });
        }
        this.content.addChild(this.barsLayer);
        this.addChild(this.shape, this.content);
        this.eventMode = "none";
        this.resize(INITIAL_WIDTH, WEDGE_HEIGHT);
    }

    setBeatmap(set: LibrarySet | null, diff: DifficultySummary | null): void {
        const setChanged = set !== this.set;
        this.set = set;
        this.diff = diff;
        if (setChanged) {
            this.texture = null;
            const signal = this.backgroundRequest.start();
            if (set) {
                cachedBeatmapArt(this.game, set, "panel").then((tex) => {
                    if (signal.aborted || this.destroyed) return;
                    this.texture = tex;
                    this.drawShape();
                });
            }
            this.content.alpha = 0;
            this.content.x = CONTENT_SLIDE_DISTANCE;
            tween(this.content, { alpha: 1, x: 0 }, { duration: 400, ease: "OutQuint" });
        }
        this.refresh();
    }

    setMods(mods: ModSet): void {
        this.mods = mods;
        this.refresh();
    }

    protected override onResize(): void {
        this.refresh();
    }

    /**
     * Pinned to the top-left corner (under the toolbar): the top and left
     * edges run past the screen edge (EDGE_HIDE, LEFT_OVERHANG), so only
     * the free bottom-right corner is rounded. The card gradient covers
     * the beatmap art (or a plain card until it loads), with a 1 px border
     * along the visible edges.
     */
    private drawShape(): void {
        const width = this._w,
            height = this._h;
        const left = -LEFT_OVERHANG,
            top = -EDGE_HIDE;
        const graphics = this.shape.clear();
        const outline = (inset: number): Graphics =>
            graphics.roundShape(
                [
                    { x: left, y: top, radius: 0 },
                    { x: width - inset, y: top, radius: 0 },
                    { x: width - inset, y: height - inset, radius: Metrics.cornerRadius },
                    { x: left, y: height - inset, radius: 0 },
                ],
                0
            );
        const fullWidth = width - left,
            fullHeight = height - top;
        outline(0).fill(this.texture ? coverFill(this.texture, left, top, fullWidth, fullHeight) : KangaColors.card);
        outline(0).fill(wedgeCardGradient());
        outline(BORDER_WIDTH / 2).stroke({ width: BORDER_WIDTH, color: KangaColors.border });
    }

    /** Recompute the mod-adjusted rating when the beatmap or rating mods change. */
    private updateStars(set: LibrarySet, d: DifficultySummary): void {
        const relevant = ratingMods(this.mods);
        const key = relevant ? `${set.key}|${d.file}|${d.stars}|${modsKey(relevant)}` : "";
        if (key === this.starsKey) return;
        this.starsKey = key;
        this.shownStars = null;
        if (!relevant) return;
        void modAdjustedStars(this.game, set, d, this.mods).then((stars) => {
            if (this.starsKey !== key || this.destroyed) return;
            this.shownStars = stars;
            this.refresh();
        });
    }

    private get stars(): number | null {
        return this.shownStars ?? this.diff?.stars ?? null;
    }

    private refresh(): void {
        const set = this.set,
            difficulty = this.diff;
        if (set && difficulty) this.updateStars(set, difficulty);
        this.drawShape();
        this.content.visible = !!(set && difficulty);
        if (!set || !difficulty) return;
        const w = this._w,
            h = this._h;
        const textWidth = Math.max(MIN_TEXT_WIDTH, w * TEXT_COLUMN_FRACTION - TEXT_BARS_GAP);
        fitText(this.version, textWidth, difficulty.version);
        fitText(this.title, textWidth, set.title);
        fitText(this.artist, textWidth, set.artist);
        fitText(this.mapper, textWidth, strings().songSelect.mappedBy(set.creator));
        this.version.position.set(TEXT_LEFT, VERSION_TOP);
        this.title.position.set(LARGE_TEXT_LEFT, TITLE_TOP);
        this.artist.position.set(LARGE_TEXT_LEFT, ARTIST_TOP);
        this.mapper.position.set(TEXT_LEFT, MAPPER_TOP);

        const rate = playbackRate(this.mods);
        const values = [
            formatLength(difficulty.length / rate),
            formatBpm(difficulty.bpmMin, difficulty.bpmMax, difficulty.bpm, rate),
            String(difficulty.circles),
            String(difficulty.sliders),
        ];
        let x = TEXT_LEFT;
        const y = h - STATS_BOTTOM_OFFSET;
        this.stats.forEach((st, i) => {
            st.glyph.position.set(x + STAT_ICON_CENTRE_X, y);
            st.text.text = elementAt(values, i);
            st.text.position.set(x + STAT_TEXT_INDENT, y);
            x += STAT_TEXT_INDENT + st.text.width + STAT_GAP;
        });

        // Star pill at the top-right.
        const stars = this.stars;
        this.starText.text = `★ ${formatStars(stars)}`;
        this.starText.tint = starTextColor(stars);
        const pillW = this.starText.width + STAR_PILL_HORIZONTAL_PADDING;
        const px = w - pillW - STAR_PILL_RIGHT_MARGIN;
        this.starPill
            .clear()
            .roundRect(px, STAR_PILL_TOP, pillW, STAR_PILL_HEIGHT, STAR_PILL_HEIGHT / 2)
            .fill(starColor(stars));
        this.starText.position.set(px + pillW / 2, STAR_PILL_TOP + STAR_PILL_HEIGHT / 2);
        this.drawBars(difficulty, rate);
    }

    private drawBars(d: DifficultySummary, rate: number): void {
        const w = this._w;
        const adj = adjustDifficulty({ cs: d.cs, ar: d.ar, od: d.od, hp: d.hp }, this.mods);
        const rows: [number, number, number][] = [
            [d.cs, adj.cs, 10],
            [d.hp, adj.hp, 10],
            [d.od, effectiveOd(adj.od, rate), EFFECTIVE_RATING_MAX],
            [d.ar, effectiveAr(adj.ar, rate), EFFECTIVE_RATING_MAX],
            [d.stars ?? 0, this.stars ?? 0, 10],
        ];
        const left = Math.max(w * TEXT_COLUMN_FRACTION, w - BARS_MAX_WIDTH);
        const barX = left + BAR_CAPTION_WIDTH;
        const barW = Math.max(MIN_BAR_WIDTH, w - barX - BAR_VALUE_ROOM);
        const top = 56;
        rows.forEach(([base, eff, max], i) => {
            const bar = elementAt(this.bars, i);
            const y = top + i * 24;
            bar.caption.position.set(left, y);
            const isStars = i === STAR_BAR_INDEX;
            bar.value.text = isStars
                ? formatStars(this.stars)
                : eff.toFixed(Math.abs(eff - Math.round(eff)) < WHOLE_VALUE_TOLERANCE ? 0 : 1);
            bar.value.position.set(barX + barW + BAR_VALUE_OFFSET, y);
            const g = bar.g;
            /** A fully rounded bar shape `width` long, centred on this row. */
            const barShape = (width: number): Graphics =>
                g.roundRect(barX, y - BAR_THICKNESS / 2, width, BAR_THICKNESS, BAR_THICKNESS / 2);
            /** Fill width for a 0–1 share of the bar, never narrower than a round dot. */
            const fillWidth = (share: number): number => Math.max(MIN_BAR_FILL_WIDTH, barW * share);
            g.clear();
            barShape(barW).fill(KangaColors.background);
            const baseT = clamp01(base / max);
            const effT = clamp01(eff / max);
            const color = isStars ? starColor(this.stars) : KangaColors.foreground;
            if (Math.abs(eff - base) < UNCHANGED_TOLERANCE) {
                if (baseT > 0) barShape(fillWidth(baseT)).fill(color);
                bar.value.tint = KangaColors.foreground;
            } else if (eff > base) {
                barShape(fillWidth(effT)).fill(HARDER);
                if (baseT > 0) barShape(fillWidth(baseT)).fill(KangaColors.foreground);
                bar.value.tint = HARDER;
            } else {
                if (baseT > 0) barShape(fillWidth(baseT)).fill({ color: KangaColors.foreground, alpha: 0.35 });
                if (effT > 0) barShape(fillWidth(effT)).fill(EASIER);
                bar.value.tint = EASIER;
            }
        });
    }
}
