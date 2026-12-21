import { Graphics, type Text, type Texture } from "pixi.js";
import { cachedBeatmapArt } from "@/app/beatmapArt";
import type { Game } from "@/app/Game";
import { LatestRequest } from "@/core/LatestRequest";
import { elementAt } from "@/core/typeHelpers";
import type { FilterEntry } from "@/screens/select/filter";
import { coverFill, shadeGradient } from "@/screens/select/visuals";
import { fitText, label } from "@/ui/text";
import { Colors, SelectColors, starColor } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

export const SET_HEIGHT = 80;
const RADIUS = 10;
export const MAX_DOTS = 18;
/**
 * Selection progress is redrawn in this many steps (set and difficulty
 * panels), so the border/glow only redraw when the change is visible.
 */
export const SELECTION_STEPS = 20;
/** Panel width (px) until the carousel's first resize. */
const INITIAL_WIDTH = 500;
/** Title, artist and mapper: panel width kept clear of them, and the widest they get, px. */
const TEXT_RESERVED_WIDTH = 40;
const TEXT_MAX_WIDTH = 520;
/** Left edge of the title and artist, px. */
const TEXT_LEFT = 18;
/** Tops of the title, artist and mapper lines, px. */
const TITLE_TOP = 7;
const ARTIST_TOP = 31;
const MAPPER_TOP = 34;
/** Gap between the artist and the mapper name, px. */
const MAPPER_GAP = 8;
/** The mapper name hides when it would end closer than this to the panel's right edge, px. */
const MAPPER_RIGHT_MARGIN = 30;
/** Panel colour until the thumbnail loads (or when there is none). */
const PLACEHOLDER_BACKGROUND = SelectColors.setPanelPlaceholder;
/** Thumbnail shading: black alpha at the left and right edges, 0–1. */
const SHADE_LEFT_ALPHA = 0.6;
const SHADE_RIGHT_ALPHA = 0.12;
/** Difficulty dots: centre line above the panel bottom, first dot's centre x, centre spacing and radius, px. */
const DOT_ROW_BOTTOM_INSET = 15;
const DOT_ROW_LEFT = 26;
const DOT_SPACING = 18;
const DOT_RADIUS = 6.5;
/** "VIDEO" badge text: left edge past the next dot slot's centre, and top above the dot row's centre line, px. */
const BADGE_OFFSET_X = 8;
const BADGE_RISE = 6;
/** "VIDEO" badge pill: padding each side of the text and height, px. */
const BADGE_HORIZONTAL_PADDING = 5;
const BADGE_PILL_HEIGHT = 14;
/** Border alpha when unselected, and how much full selection adds to it, 0–1. */
const BORDER_IDLE_ALPHA = 0.18;
const BORDER_SELECTED_ALPHA_GAIN = 0.82;
/** Selection glow: rings drawn outside the border, and the spacing between them, px. */
const GLOW_RINGS = 3;
const GLOW_RING_SPACING = 3;
/** Innermost glow ring alpha at full selection (0–1); ring i gets 1/i of it. */
const GLOW_ALPHA = 0.18;
/** White hover wash alpha while hovered, 0–1. */
const HOVER_WASH_ALPHA = 0.08;

/**
 * lazer's DrawableCarouselBeatmapSet: thumbnail panel with title, artist,
 * mapper and one dot per difficulty in its star colour. Instances are
 * pooled by the carousel and re-pointed at different sets while scrolling.
 */
export class SetPanel extends UIComponent {
    entry: FilterEntry | null = null;
    private readonly bg = new Graphics();
    private readonly glow = new Graphics();
    private readonly border = new Graphics();
    private readonly hoverWash = new Graphics();
    private readonly dots = new Graphics();
    private readonly title: Text;
    private readonly artist: Text;
    private readonly mapper: Text;
    private readonly badge: Text;
    private texture: Texture | null = null;
    private readonly thumbnailRequest = new LatestRequest();
    /** Animated by the carousel: 0 = idle, 1 = selected. */
    selectProgress = 0;
    private drawnSelect = -1;
    /** Animated in update: horizontal offset applied by the carousel. */
    xOffset = 0;
    onClickPanel: ((entry: FilterEntry) => void) | null = null;
    /** Ratings for the dots, filled by the carousel each frame (mod-adjusted when known). */
    readonly dotStars: (number | null)[] = [];
    private readonly drawnDots: (number | null)[] = [];

    constructor(private readonly game: Game) {
        super();
        this.title = label("", { size: 21, weight: "700", shadow: true });
        this.artist = label("", { size: 15, weight: "600", shadow: true });
        this.mapper = label("", { size: 12, weight: "500", color: Colors.grayC, shadow: true });
        this.badge = label("VIDEO", { size: 10, weight: "800", color: Colors.black });
        this.hoverWash.alpha = 0;
        this.addChild(
            this.glow,
            this.bg,
            this.hoverWash,
            this.border,
            this.title,
            this.artist,
            this.mapper,
            this.dots,
            this.badge
        );
        // osu!stable skins: menuclick when hovering beatmaps (instead of click-short).
        this.makeInteractive({ skinSounds: { hover: ["menuclick"] } });
        this.resize(INITIAL_WIDTH, SET_HEIGHT);
    }

    assign(entry: FilterEntry): void {
        if (this.entry === entry) return;
        // Re-filtering creates new entries for the same set: keep the art.
        const sameSet = this.entry?.set === entry.set;
        this.entry = entry;
        if (!sameSet) {
            const set = entry.set;
            this.texture = null;
            const signal = this.thumbnailRequest.start();
            cachedBeatmapArt(this.game, set, "thumbnail").then((tex) => {
                if (signal.aborted || this.destroyed) return;
                this.texture = tex;
                this.drawBg();
            });
            this.badge.visible = set.hasVideo;
            this.layoutTexts();
            this.drawBg();
        }
        this.dotStars.length = 0;
        this.drawDots();
    }

    /** Redraw the dots if `dotStars` changed since they were drawn. */
    commitDots(): void {
        const a = this.dotStars,
            b = this.drawnDots;
        let same = a.length === b.length;
        for (let i = 0; same && i < a.length; i++) same = a[i] === b[i];
        if (!same) this.drawDots();
    }

    release(): void {
        // Pooled panels get re-pointed; don't carry a stale hover over.
        this.hovered = false;
        this.hoverWash.alpha = 0;
        this.entry = null;
        this.thumbnailRequest.cancel();
        this.texture = null;
    }

    protected override onResize(): void {
        this.drawBg();
        this.layoutTexts();
        this.drawDots();
        this.hoverWash.clear().roundRect(0, 0, this._w, this._h, RADIUS).fill(Colors.white);
    }

    private layoutTexts(): void {
        const e = this.entry;
        if (!e || !this.title) return;
        const maxW = Math.min(this._w - TEXT_RESERVED_WIDTH, TEXT_MAX_WIDTH);
        fitText(this.title, maxW, e.set.title);
        fitText(this.artist, maxW, e.set.artist);
        fitText(this.mapper, maxW, `mapped by ${e.set.creator}`);
        this.title.position.set(TEXT_LEFT, TITLE_TOP);
        this.artist.position.set(TEXT_LEFT, ARTIST_TOP);
        this.mapper.position.set(TEXT_LEFT + this.artist.width + MAPPER_GAP, MAPPER_TOP);
        if (this.mapper.x + this.mapper.width > this._w - MAPPER_RIGHT_MARGIN) this.mapper.visible = false;
        else this.mapper.visible = true;
    }

    private drawBg(): void {
        const w = this._w,
            h = this._h;
        const g = this.bg;
        g.clear();
        if (this.texture) g.roundRect(0, 0, w, h, RADIUS).fill(coverFill(this.texture, 0, 0, w, h));
        else g.roundRect(0, 0, w, h, RADIUS).fill(PLACEHOLDER_BACKGROUND);
        // Light shading (lazer: 0.5 → 0.2): the art shows, text keeps its shadow.
        g.roundRect(0, 0, w, h, RADIUS).fill(shadeGradient(SHADE_LEFT_ALPHA, SHADE_RIGHT_ALPHA));
        this.drawnSelect = -1;
        this.drawSelection();
    }

    private drawDots(): void {
        const e = this.entry;
        if (!e || !this.dots) return;
        const g = this.dots;
        g.clear();
        const n = Math.min(MAX_DOTS, e.diffs.length);
        const y = this._h - DOT_ROW_BOTTOM_INSET;
        this.drawnDots.length = 0;
        for (let i = 0; i < n; i++) {
            const stars = i < this.dotStars.length ? elementAt(this.dotStars, i) : elementAt(e.diffs, i).stars;
            this.drawnDots.push(stars);
            const c = starColor(stars);
            const x = DOT_ROW_LEFT + i * DOT_SPACING;
            g.circle(x, y, DOT_RADIUS).fill(c);
            g.circle(x, y, DOT_RADIUS).stroke({ width: 1.5, color: Colors.white, alpha: 0.85 });
        }
        if (e.diffs.length > MAX_DOTS) g.circle(DOT_ROW_LEFT + n * DOT_SPACING, y, 2).fill(Colors.white);
        this.badge.position.set(DOT_ROW_LEFT + Math.min(n, MAX_DOTS) * DOT_SPACING + BADGE_OFFSET_X, y - BADGE_RISE);
        if (this.badge.visible) {
            // Badge pill behind the "VIDEO" text.
            g.roundRect(
                this.badge.x - BADGE_HORIZONTAL_PADDING,
                this.badge.y - 1,
                this.badge.width + 2 * BADGE_HORIZONTAL_PADDING,
                BADGE_PILL_HEIGHT,
                BADGE_PILL_HEIGHT / 2
            ).fill(Colors.yellow);
        }
    }

    /** Border/glow reflect selectProgress; redrawn only when it changes visibly. */
    drawSelection(): void {
        const p = Math.round(this.selectProgress * SELECTION_STEPS) / SELECTION_STEPS;
        if (p === this.drawnSelect) return;
        this.drawnSelect = p;
        const w = this._w,
            h = this._h;
        this.border
            .clear()
            .roundRect(1, 1, w - 2, h - 2, RADIUS)
            .stroke({
                width: 1 + 2 * p,
                color: p > 0 ? Colors.yellow : Colors.white,
                alpha: BORDER_IDLE_ALPHA + BORDER_SELECTED_ALPHA_GAIN * p,
            });
        this.glow.clear();
        if (p > 0) {
            for (let i = 1; i <= GLOW_RINGS; i++) {
                const ringOffset = i * GLOW_RING_SPACING;
                this.glow
                    .roundRect(-ringOffset, -ringOffset, w + 2 * ringOffset, h + 2 * ringOffset, RADIUS + ringOffset)
                    .stroke({ width: 3, color: Colors.yellow, alpha: (GLOW_ALPHA / i) * p });
            }
        }
    }

    protected override onHoverChange(hovered: boolean): void {
        this.hoverWash.alpha = hovered ? HOVER_WASH_ALPHA : 0;
    }

    protected override onClick(): void {
        if (this.entry) this.onClickPanel?.(this.entry);
    }
}
