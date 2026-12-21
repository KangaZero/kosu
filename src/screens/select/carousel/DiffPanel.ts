import { BlurFilter, Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import type { DifficultySummary } from "@/beatmap/types";
import { lerpColor } from "@/core/color";
import { formatStars } from "@/core/format";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { RANK_BADGE_W, RankBadge } from "@/screens/select/carousel/RankBadge";
import { SELECTION_STEPS } from "@/screens/select/carousel/SetPanel";
import type { FilterEntry } from "@/screens/select/filter";
import { scoreKeyFor } from "@/screens/select/Leaderboard";
import { drawStarRow } from "@/screens/select/visuals";
import type { LegacySkin } from "@/skin/LegacySkin";
import type { Grade } from "@/storage/ScoreStore";
import { Box } from "@/ui/Box";
import { brandGradient } from "@/ui/brandGradient";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, KangaMetrics, starColor, starTextColor } from "@/ui/theme";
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
/** Width of the idle outline (px); the selection ring is 2 px of the brand gradient. */
const BORDER_WIDTH = 1;
const SELECTION_RING_WIDTH = 2;
/** Opacity of the brand-midpoint glow around the fully selected panel, 0–1. */
const SELECTION_GLOW_ALPHA = 0.6;
/** Difficulty icon: opacity of the dark core behind the star-colour ring, 0–1. */
const ICON_CORE_ALPHA = 0.6;
/** Card colour while hovered: mixed toward the brand midpoint. */
const HOVERED_CARD_COLOR = lerpColor(KangaColors.card, KangaColors.strokeMid, KangaMetrics.hoverAccent);

/**
 * lazer's DrawableCarouselBeatmap as a kosu card: difficulty icon in the
 * star colour, version + mapper, the best local grade (TopLocalRank), star
 * rating pill and a ten-star counter on a bordered card. The rating
 * follows the selected mods (computed lazily by the carousel). The
 * selected difficulty gets a 2 px brand-gradient ring and a soft glow.
 */
export class DiffPanel extends UIComponent {
    entry: FilterEntry | null = null;
    diff: DifficultySummary | null = null;
    private readonly card = new Box({
        color: KangaColors.card,
        radius: RADIUS,
        border: { width: BORDER_WIDTH, color: KangaColors.border },
    });
    /** Brand-gradient ring of the selected panel, faded in with the selection. */
    private readonly ring = new Graphics();
    /** Blurred glow behind the selected panel; created on first selection (only one panel is selected at a time). */
    private glow: Graphics | null = null;
    private readonly decor = new Graphics();
    private readonly version: Text;
    private readonly mapper: Text;
    private readonly starText: Text;
    private readonly rank = new RankBadge();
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
        this.version = label("", { size: 16, weight: "700", color: KangaColors.foreground });
        this.mapper = label("", { size: 12, weight: "500", color: KangaColors.muted });
        // White + tint: label styles are shared, so never mutate style.fill.
        this.starText = label("", { size: 12, weight: "800", color: Colors.white });
        this.starText.anchor.set(ANCHOR_CENTRE);
        this.ring.alpha = 0;
        this.addChild(this.card, this.decor, this.ring, this.version, this.mapper, this.starText, this.rank);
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
        this.card.color = KangaColors.card;
        this.entry = null;
        this.diff = null;
        this.grade = null;
        this.rank.setGrade(null);
    }

    protected override onResize(width: number, height: number): void {
        this.card.resize(width, height);
        const inset = SELECTION_RING_WIDTH / 2;
        this.ring
            .clear()
            .roundRect(inset, inset, width - SELECTION_RING_WIDTH, height - SELECTION_RING_WIDTH, RADIUS - inset)
            .stroke({ width: SELECTION_RING_WIDTH, fill: brandGradient("horizontal") });
        this.glow?.clear().roundRect(0, 0, width, height, RADIUS).fill(KangaColors.strokeMid);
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
        g.circle(ICON_CENTRE_X, h / 2, ICON_CORE_RADIUS).fill({
            color: KangaColors.background,
            alpha: ICON_CORE_ALPHA,
        });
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
        drawStarRow(g, pillX + pillW + INLINE_GAP, PILL_CENTRE_Y, stars, STAR_SIZE, KangaColors.foreground);
        this.drawSelection();
    }

    /** The ring and glow fade with selectProgress; updated only when it changes visibly. */
    drawSelection(): void {
        if (!this.diff) return;
        const progress = Math.round(this.selectProgress * SELECTION_STEPS) / SELECTION_STEPS;
        if (progress === this.drawnSelect) return;
        this.drawnSelect = progress;
        this.ring.alpha = progress;
        if (progress > 0) {
            const glow = this.glow ?? this.createGlow();
            glow.visible = true;
            glow.alpha = SELECTION_GLOW_ALPHA * progress;
        } else if (this.glow) {
            this.glow.visible = false;
        }
    }

    private createGlow(): Graphics {
        const glow = new Graphics().roundRect(0, 0, this._w, this._h, RADIUS).fill(KangaColors.strokeMid);
        glow.filters = [new BlurFilter({ strength: KangaMetrics.selectionGlow })];
        this.addChildAt(glow, 0);
        this.glow = glow;
        return glow;
    }

    protected override onHoverChange(hovered: boolean): void {
        this.card.color = hovered ? HOVERED_CARD_COLOR : KangaColors.card;
    }

    protected override onClick(): void {
        if (this.entry && this.diff) this.onClickPanel?.(this.entry, this.diff);
    }
}
