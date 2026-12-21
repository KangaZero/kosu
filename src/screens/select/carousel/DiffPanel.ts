import { FillGradient, Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import type { DifficultySummary } from "@/beatmap/types";
import { cssRgba, lerpColor, scaleColor } from "@/core/color";
import { formatStars } from "@/core/format";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { RANK_BADGE_W, RankBadge } from "@/screens/select/carousel/RankBadge";
import { SELECTION_STEPS } from "@/screens/select/carousel/SetPanel";
import type { FilterEntry } from "@/screens/select/filter";
import { scoreKeyFor } from "@/screens/select/Leaderboard";
import { drawStarRow } from "@/screens/select/visuals";
import type { LegacySkin } from "@/skin/LegacySkin";
import type { Grade } from "@/storage/ScoreStore";
import { Triangles } from "@/ui/Triangles";
import { fitText, label } from "@/ui/text";
import { Colors, SelectColors, starColor, starTextColor } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

export const DIFF_HEIGHT = 56;
const RADIUS = 8;
/** Panel width (px) until the carousel's first resize. */
const INITIAL_WIDTH = 460;
/** Difficulty icon: centre x, soft core radius, star-colour ring radius and centre dot radius (px). */
const ICON_CENTRE_X = 28;
const ICON_CORE_RADIUS = 14;
const ICON_RING_RADIUS = 12;
const ICON_DOT_RADIUS = 4;
/** Left edge of the text column (version, mapper, grade badge, star pill), px. */
const TEXT_LEFT = 54;
/** Horizontal gap between neighbouring items on a line (version → mapper, badge → pill → star row), px. */
const INLINE_GAP = 8;
/** Top of the version name, px. */
const VERSION_TOP = 8;
/** Panel width not available to the version name, px. */
const VERSION_RESERVED_WIDTH = 220;
/** Top of the mapper name, px. */
const MAPPER_TOP = 11;
/** Panel width kept clear right of the mapper name, and the narrowest the mapper name gets, px. */
const MAPPER_RESERVED_WIDTH = 120;
const MAPPER_MIN_WIDTH = 20;
/** Top of the best local grade badge, px. */
const RANK_TOP = 31;
/** Star rating pill: top, height and the width it adds around its text (both sides together), px. */
const PILL_TOP = 32;
const PILL_HEIGHT = 16;
const PILL_HORIZONTAL_PADDING = 14;
/** Vertical centre of the star pill, which the star row shares, px. */
const PILL_CENTRE_Y = PILL_TOP + PILL_HEIGHT / 2;
/** Star pill (and its text) alpha while the mod-adjusted rating is still computing, 0–1. */
const PENDING_PILL_ALPHA = 0.55;
/** Star row: outer radius of a fully lit star, px. */
const STAR_SIZE = 5;
/** Unselected background colour; selected, the star colour scaled to this brightness (0–1). */
const IDLE_BACKGROUND = SelectColors.difficultyIdle;
const SELECTED_BACKGROUND_SHADE = 0.6;
/** Background alpha when unselected, and how much full selection adds to it, 0–1. */
const BACKGROUND_IDLE_ALPHA = 0.78;
const BACKGROUND_SELECTED_ALPHA_GAIN = 0.17;
/** How much of the star-colour wash's alpha full selection takes away, 0–1. */
const WASH_SELECTED_FADE = 0.5;
/** Border width full selection adds to the 1 px idle border, px. */
const BORDER_SELECTED_WIDTH_GAIN = 1.5;
/** Selection progress (0–1) past which the border turns white. */
const BORDER_WHITE_THRESHOLD = 0.5;
/** Border alpha when unselected (0–1); it rises to fully opaque at full selection. */
const BORDER_IDLE_ALPHA = 0.25;
/** Selection progress (0–1) above which the triangles show. */
const TRIANGLES_VISIBLE_THRESHOLD = 0.05;
/** Triangle colours: the star colour scaled to these brightnesses, 0–1. */
const TRIANGLE_LIGHT_SHADE = 0.65;
const TRIANGLE_DARK_SHADE = 0.4;
/** White hover wash alpha while hovered, 0–1. */
const HOVER_WASH_ALPHA = 0.07;

/** Opacity of the star-colour wash at its left edge and 60 % across (it fades to clear on the right). */
const WASH_START_ALPHA = 0.55;
const WASH_MIDDLE_ALPHA = 0.12;

/** White → clear, tinted with the star colour per panel (one shared texture). */
let washGradient: FillGradient | null = null;
function starWash(): FillGradient {
    washGradient ??= new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 1, y: 0 },
        colorStops: [
            { offset: 0, color: cssRgba(Colors.white, WASH_START_ALPHA) },
            { offset: 0.6, color: cssRgba(Colors.white, WASH_MIDDLE_ALPHA) },
            { offset: 1, color: cssRgba(Colors.white, 0) },
        ],
        textureSpace: "local",
    });
    return washGradient;
}

/**
 * lazer's DrawableCarouselBeatmap: difficulty icon in the star colour,
 * version + mapper, the best local grade (TopLocalRank), star rating pill
 * and a ten-star counter. The rating follows the selected mods (computed
 * lazily by the carousel). The selected difficulty lights up with
 * triangles in its star colour.
 */
export class DiffPanel extends UIComponent {
    entry: FilterEntry | null = null;
    diff: DifficultySummary | null = null;
    private readonly bg = new Graphics();
    /** Star-colour wash from the left, so panels read as their difficulty, not as dark bars. */
    private readonly wash = new Graphics();
    private readonly border = new Graphics();
    private readonly hoverWash = new Graphics();
    private readonly decor = new Graphics();
    private readonly version: Text;
    private readonly mapper: Text;
    private readonly starText: Text;
    private readonly rank = new RankBadge();
    private triangles: Triangles | null = null;
    /** Local scores key (beatmapKeyOf) of the assigned difficulty. */
    scoreKey = "";
    /** Shown rating: mod-adjusted when known, else the base one. */
    private stars: number | null = null;
    private starsPending = false;
    private grade: Grade | null = null;
    /** The skin whose small grade images the badge uses (null = kosu's badge). */
    private gradeSkin: LegacySkin | null = null;
    selectProgress = 0;
    private drawnSelect = -1;
    onClickPanel: ((entry: FilterEntry, diff: DifficultySummary) => void) | null = null;

    constructor(private readonly game: Game) {
        super();
        this.version = label("", { size: 16, weight: "700" });
        this.mapper = label("", { size: 12, weight: "500", color: Colors.grayB });
        // White + tint: label styles are shared, so never mutate style.fill.
        this.starText = label("", { size: 12, weight: "800", color: Colors.white });
        this.starText.anchor.set(ANCHOR_CENTRE);
        this.hoverWash.alpha = 0;
        this.addChild(
            this.bg,
            this.wash,
            this.hoverWash,
            this.decor,
            this.border,
            this.version,
            this.mapper,
            this.starText,
            this.rank
        );
        // osu!stable skins: menuclick when hovering beatmaps (instead of click-short).
        this.makeInteractive({ skinSounds: { hover: ["menuclick"] } });
        this.resize(INITIAL_WIDTH, DIFF_HEIGHT);
    }

    assign(entry: FilterEntry, diff: DifficultySummary): void {
        if (this.entry === entry && this.diff === diff) return;
        if (this.diff !== diff || this.entry?.set !== entry.set) this.scoreKey = scoreKeyFor(entry.set, diff);
        this.entry = entry;
        this.diff = diff;
        this.stars = diff.stars;
        this.starsPending = false;
        this.drawnSelect = -1;
        this.redraw();
    }

    /**
     * Per frame from the carousel: the rating to show (mods) and the best
     * local grade. Redraws only when either changed.
     */
    sync(stars: number | null, pending: boolean, grade: Grade | null): void {
        const g = this.game;
        const skin = g.settings.skinInMenus.value ? g.skins.current.value : null;
        if (stars === this.stars && pending === this.starsPending && grade === this.grade && skin === this.gradeSkin)
            return;
        this.gradeSkin = skin;
        const recolour = starColor(stars) !== starColor(this.stars);
        this.stars = stars;
        this.starsPending = pending;
        this.grade = grade;
        if (recolour) this.drawnSelect = -1;
        this.redraw();
    }

    release(): void {
        this.hovered = false;
        this.hoverWash.alpha = 0;
        this.entry = null;
        this.diff = null;
        this.grade = null;
        this.rank.setGrade(null);
        if (this.triangles) this.triangles.visible = false;
    }

    protected override onResize(): void {
        this.hoverWash.clear().roundRect(0, 0, this._w, this._h, RADIUS).fill(Colors.white);
        this.drawnSelect = -1;
        this.redraw();
    }

    private redraw(): void {
        const d = this.diff;
        if (!d || !this.decor) return;
        const stars = this.stars;
        const color = starColor(stars);
        const h = this._h;
        const g = this.decor;
        g.clear();
        // Difficulty icon: ring in the star colour around a soft core.
        g.circle(ICON_CENTRE_X, h / 2, ICON_CORE_RADIUS).fill({ color: Colors.black, alpha: 0.35 });
        g.circle(ICON_CENTRE_X, h / 2, ICON_RING_RADIUS).stroke({ width: 4, color });
        g.circle(ICON_CENTRE_X, h / 2, ICON_DOT_RADIUS).fill(color);
        fitText(this.version, this._w - VERSION_RESERVED_WIDTH, d.version);
        this.version.position.set(TEXT_LEFT, VERSION_TOP);
        fitText(
            this.mapper,
            Math.max(MAPPER_MIN_WIDTH, this._w - MAPPER_RESERVED_WIDTH - this.version.width - TEXT_LEFT),
            `mapped by ${this.entry?.set.creator ?? ""}`
        );
        this.mapper.position.set(TEXT_LEFT + this.version.width + INLINE_GAP, MAPPER_TOP);
        // Best local grade, then the star pill + ten-star row on the second line.
        this.rank.setGrade(this.grade, this.gradeSkin);
        this.rank.position.set(TEXT_LEFT, RANK_TOP);
        const pillX = this.grade ? TEXT_LEFT + RANK_BADGE_W + INLINE_GAP : TEXT_LEFT;
        this.starText.text = `★ ${formatStars(stars)}`;
        this.starText.tint = starTextColor(stars);
        const pillW = this.starText.width + PILL_HORIZONTAL_PADDING;
        // Still computing the mod-adjusted rating: the base one, dimmed.
        const pillAlpha = this.starsPending ? PENDING_PILL_ALPHA : 1;
        g.roundRect(pillX, PILL_TOP, pillW, PILL_HEIGHT, PILL_HEIGHT / 2).fill({ color, alpha: pillAlpha });
        this.starText.alpha = pillAlpha;
        this.starText.position.set(pillX + pillW / 2, PILL_CENTRE_Y);
        drawStarRow(g, pillX + pillW + INLINE_GAP, PILL_CENTRE_Y, stars, STAR_SIZE, Colors.white);
        this.drawSelection();
    }

    drawSelection(): void {
        const d = this.diff;
        if (!d) return;
        const p = Math.round(this.selectProgress * SELECTION_STEPS) / SELECTION_STEPS;
        if (p === this.drawnSelect) return;
        this.drawnSelect = p;
        const w = this._w,
            h = this._h;
        const color = starColor(this.stars);
        this.bg
            .clear()
            .roundRect(0, 0, w, h, RADIUS)
            .fill(lerpColor(IDLE_BACKGROUND, scaleColor(color, SELECTED_BACKGROUND_SHADE), p));
        this.bg.alpha = BACKGROUND_IDLE_ALPHA + BACKGROUND_SELECTED_ALPHA_GAIN * p;
        this.wash.clear().roundRect(0, 0, w, h, RADIUS).fill(starWash());
        this.wash.tint = color;
        this.wash.alpha = 1 - WASH_SELECTED_FADE * p;
        this.border
            .clear()
            .roundRect(1, 1, w - 2, h - 2, RADIUS)
            .stroke({
                width: 1 + BORDER_SELECTED_WIDTH_GAIN * p,
                color: p > BORDER_WHITE_THRESHOLD ? Colors.white : color,
                alpha: BORDER_IDLE_ALPHA + (1 - BORDER_IDLE_ALPHA) * p,
            });
        if (p > TRIANGLES_VISIBLE_THRESHOLD) {
            if (!this.triangles) {
                this.triangles = new Triangles(this.game.skin.tex("triangle"), {
                    colorLight: scaleColor(color, TRIANGLE_LIGHT_SHADE),
                    colorDark: scaleColor(color, TRIANGLE_DARK_SHADE),
                    maskRadius: RADIUS,
                    density: 1.2,
                    velocity: 0.5,
                    scale: 0.8,
                });
                this.addChildAt(this.triangles, 1);
            }
            this.triangles.setColors(scaleColor(color, TRIANGLE_LIGHT_SHADE), scaleColor(color, TRIANGLE_DARK_SHADE));
            this.triangles.resize(w, h);
            this.triangles.visible = true;
            this.triangles.alpha = p;
        } else if (this.triangles) {
            this.triangles.visible = false;
        }
    }

    protected override onHoverChange(hovered: boolean): void {
        this.hoverWash.alpha = hovered ? HOVER_WASH_ALPHA : 0;
    }

    protected override onClick(): void {
        if (this.entry && this.diff) this.onClickPanel?.(this.entry, this.diff);
    }
}
