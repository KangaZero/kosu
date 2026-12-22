import { Container, type FederatedPointerEvent, Graphics, Sprite, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import type { ProfileManager } from "@/app/Profile";
import type { LibrarySet } from "@/beatmap/Library";
import type { DifficultySummary } from "@/beatmap/types";
import { lerpColor } from "@/core/color";
import { formatAccuracy, formatAge, formatNumber, formatPerformance } from "@/core/format";
import { LatestRequest } from "@/core/LatestRequest";
import { clamp } from "@/core/math";
import { tween } from "@/core/Tweener";
import { sanitizeMods } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { ModIconRow } from "@/overlays/mods/ModIcon";
import { smallGradeTexture } from "@/screens/select/carousel/RankBadge";
import type { LegacySkin } from "@/skin/LegacySkin";
import { beatmapKeyOf, type ScoreRecord } from "@/storage/ScoreStore";
import { Avatar } from "@/ui/Avatar";
import { Box } from "@/ui/Box";
import { ContextMenu, MENU_SPACER, type MenuEntry } from "@/ui/ContextMenu";
import { icon } from "@/ui/icons";
import { LoadingSpinner } from "@/ui/LoadingSpinner";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { fitText, label } from "@/ui/text";
import { Colors, gradeColor, gradeLabel, KangaColors, KangaMetrics, SelectColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const ROW_HEIGHT = 58;
const ROW_SPACING = 5;
const TAB_HEIGHT = 34;
const MAX_ROWS = 50;
/** lazer cascades scores in: each row slides in from the left, a little after the one above. */
const CASCADE_OFFSET_X = 20;
const CASCADE_DURATION_MS = 400;
const CASCADE_STAGGER_MS = 40;
/** Rows past this one start together. */
const CASCADE_STAGGERED_ROWS = 10;

/** Score row: card corner radius and outline width (px); hovered with a replay to watch, the card mixes toward the brand. */
const ROW_CORNER_RADIUS = 6;
const ROW_BORDER_WIDTH = 1;
const ROW_HOVER_COLOR = lerpColor(KangaColors.card, KangaColors.strokeMid, KangaMetrics.hoverAccent);
/** Score row: width of the rank column left of the card (px). */
const RANK_COLUMN_WIDTH = 36;
/** Score row: grade pill's left offset inside the strip, and its size (px); the pill is fully rounded. */
const GRADE_BADGE_LEFT = 10;
const GRADE_BADGE_WIDTH = 46;
const GRADE_BADGE_HEIGHT = 24;
/** Score row: x of the grade's centre inside the strip (the pill's middle) (px). */
const GRADE_BADGE_CENTRE_X = GRADE_BADGE_LEFT + GRADE_BADGE_WIDTH / 2;
/** Score row: tallest a skin's small grade image is drawn; it also fits the pill's width (px). */
const GRADE_IMAGE_MAX_HEIGHT = 34;
/** Score row: grade letter tint on coloured pills (silver and failed pills use dark grey). */
const GRADE_TEXT_TINT = SelectColors.gradeTextOnPill;
/** Score row: avatar size and its left offset inside the strip (px). */
const AVATAR_SIZE = 40;
const AVATAR_LEFT = 66;
/** Score row: player name top, and the narrowest the name is squeezed to (px). */
const PLAYER_NAME_TOP = 8;
const MIN_PLAYER_NAME_WIDTH = 40;
/** Score row: replay icon size and its gap after the player name (px). */
const REPLAY_ICON_SIZE = 12;
const REPLAY_ICON_GAP = 6;
/** Score row: stats line top (px). */
const STATS_TOP = 33;
/** Score row: right padding of the score, mods and date, and the score's top (px). */
const RIGHT_PADDING = 12;
const SCORE_TOP = 6;
/** Score row: mod icon height, and the distances of the mods' and the date's tops up from the row bottom (px). */
const MOD_ICON_HEIGHT = 17;
const MODS_BOTTOM_OFFSET = 24;
const DATE_BOTTOM_OFFSET = 22;
/** Score row: the date hides when it would come closer than this to the stats (px). */
const DATE_MIN_GAP = 8;
/** Space kept free right of the score rows (px). */
const ROW_RIGHT_GUTTER = 8;
/** "Local Ranking" tab: caption top, and its accent underline's height and width beyond the caption (px). */
const TAB_CAPTION_TOP = 6;
const TAB_UNDERLINE_HEIGHT = 3;
const TAB_UNDERLINE_EXTRA_WIDTH = 4;
/** Score count text: inset from the right edge, and top (px). */
const COUNT_RIGHT_INSET = 4;
const COUNT_TOP = 8;
/** Height of the line under the whole tab strip (px). */
const TAB_LINE_HEIGHT = 2;
/** Gap between the tab strip and the score list (px). */
const TAB_LIST_GAP = 8;
/** Empty state: trophy icon size and opacity (0–1), and the title and body text tops below the icon (px). */
const TROPHY_ICON_SIZE = 30;
const TROPHY_ICON_ALPHA = 0.35;
const EMPTY_TITLE_TOP = 28;
const EMPTY_BODY_TOP = 54;
/** Empty state top: this far above the list's middle, clamped between the limits below the list top (px). */
const EMPTY_STATE_RISE = 50;
const EMPTY_STATE_MIN_TOP = 10;
const EMPTY_STATE_MAX_TOP = 70;
/** Loading spinner radius, and its gap below the list top (px). */
const SPINNER_RADIUS = 14;
const SPINNER_TOP_GAP = 20;

/** The leaderboard key a saved score would use for this difficulty. */
export function scoreKeyFor(set: LibrarySet, diff: DifficultySummary): string {
    return beatmapKeyOf({
        beatmapId: diff.beatmapId,
        title: set.title,
        version: diff.version,
        setId: set.onlineSetId ?? 0,
    });
}

/** Separates the facts on a score row's stats line. */
const STATS_SEPARATOR = "  ·  ";

/** A score row's stats line: accuracy, max combo, then pp (when it was saved) or "failed". */
export function scoreStatsLine(record: ScoreRecord): string {
    const facts = [formatAccuracy(record.accuracy), `${formatNumber(record.maxCombo)}x`];
    if (!record.passed) facts.push("failed");
    else if (record.pp !== undefined) facts.push(formatPerformance(record.pp));
    return facts.join(STATS_SEPARATOR);
}
/**
 * lazer's LeaderboardScore, local flavour: position, grade badge, the
 * player's avatar, name and stats on a bordered card, total score and
 * mods on the right.
 */
class ScoreRow extends UIComponent {
    private readonly card = new Box({
        color: KangaColors.card,
        radius: ROW_CORNER_RADIUS,
        border: { width: ROW_BORDER_WIDTH, color: KangaColors.border },
    });
    private readonly badge = new Graphics();
    private readonly position_: Text;
    private readonly grade: Text;
    /** An imported skin's ranking-*-small image, in place of the badge. */
    private readonly gradeImage = new Sprite();
    private readonly player: Text;
    private readonly stats: Text;
    private readonly date: Text;
    private readonly score: Text;
    private readonly mods = new ModIconRow(MOD_ICON_HEIGHT, 2);
    private readonly replayGlyph: Text;
    private readonly avatar: Avatar;
    private record: ScoreRecord | null = null;
    /** Stops following the previous score's user's picture (rows are reused). */
    private unbindAvatar: (() => void) | null = null;
    /** Right-click / long-press on the row: (record, global x, y). */
    onMenu: ((r: ScoreRecord, x: number, y: number) => void) | null = null;

    constructor(
        private readonly users: Pick<ProfileManager, "avatarOf" | "playerNameOf">,
        private readonly skin: () => LegacySkin | null
    ) {
        super();
        // Each score shows its own user's picture, bound per assign (rows are reused).
        this.avatar = new Avatar(AVATAR_SIZE, null, { radius: 6 });
        this.disposer.add(() => this.unbindAvatar?.());
        this.position_ = label("", { size: 17, weight: "700", color: KangaColors.muted });
        this.position_.anchor.set(ANCHOR_CENTRE);
        this.grade = label("", { size: 15, weight: "800", italic: true, color: Colors.white });
        this.grade.anchor.set(ANCHOR_CENTRE);
        this.player = label("", { size: 17, weight: "700", color: KangaColors.foreground });
        this.stats = label("", { size: 13, weight: "600", color: KangaColors.muted });
        this.date = label("", { size: 12, weight: "600", color: KangaColors.muted });
        this.date.anchor.set(1, 0);
        this.score = label("", { size: 22, weight: "600", color: KangaColors.foreground });
        this.score.anchor.set(1, 0);
        this.replayGlyph = icon("circlePlay", REPLAY_ICON_SIZE, KangaColors.muted);
        this.replayGlyph.anchor.set(0, ANCHOR_CENTRE);
        this.gradeImage.anchor.set(ANCHOR_CENTRE);
        this.addChild(
            this.card,
            this.position_,
            this.badge,
            this.grade,
            this.gradeImage,
            this.avatar,
            this.player,
            this.replayGlyph,
            this.stats,
            this.date,
            this.score,
            this.mods
        );
        // lazer's LeaderboardScore: click to view the score (here: watch its replay), right-click for its menu.
        this.makeInteractive();
        this.on("rightclick", (e: FederatedPointerEvent) => {
            if (this.record) this.onMenu?.(this.record, e.global.x, e.global.y);
        });
    }

    get scoreRecord(): ScoreRecord | null {
        return this.record;
    }

    protected override onHoverChange(): void {
        this.relayout();
    }

    assign(record: ScoreRecord, rank: number): void {
        this.record = record;
        this.position_.text = String(rank);
        this.grade.text = gradeLabel(record.grade);
        this.player.text = this.users.playerNameOf(record);
        this.unbindAvatar?.();
        this.unbindAvatar = this.users.avatarOf(record.userId).bind((texture) => this.avatar.setTexture(texture), true);
        this.score.text = formatNumber(record.score);
        this.stats.text = scoreStatsLine(record);
        this.date.text = record.date ? formatAge(Date.now() - record.date) : "";
        this.mods.setMods(record.mods, record.modSettings);
        this.replayGlyph.visible = !!record.hasReplay;
        this.relayout();
    }

    protected override onResize(width: number, height: number): void {
        const record = this.record;
        if (!record) return;
        const boxX = RANK_COLUMN_WIDTH;
        this.card.position.set(boxX, 0);
        this.card.resize(width - boxX, height);
        this.card.color = this.hovered && record.hasReplay ? ROW_HOVER_COLOR : KangaColors.card;
        this.position_.position.set(boxX / 2, height / 2);
        // Grade: a pill in the grade colour (lazer's DrawableRank), or the skin's small grade image.
        const skinned = smallGradeTexture(this.skin(), record.grade);
        this.gradeImage.visible = !!skinned;
        this.badge.visible = this.grade.visible = !skinned;
        if (skinned) {
            const k = Math.min(
                GRADE_IMAGE_MAX_HEIGHT / skinned.texture.height,
                GRADE_BADGE_WIDTH / skinned.texture.width
            );
            this.gradeImage.texture = skinned.texture;
            this.gradeImage.scale.set(k);
            this.gradeImage.position.set(boxX + GRADE_BADGE_CENTRE_X, height / 2);
        }
        const gradeFill = gradeColor(record.grade);
        this.badge
            .clear()
            .roundRect(
                boxX + GRADE_BADGE_LEFT,
                height / 2 - GRADE_BADGE_HEIGHT / 2,
                GRADE_BADGE_WIDTH,
                GRADE_BADGE_HEIGHT,
                GRADE_BADGE_HEIGHT / 2
            )
            .fill(gradeFill);
        this.grade.tint = record.grade.endsWith("H") || record.grade === "F" ? Colors.gray2 : GRADE_TEXT_TINT;
        this.grade.position.set(boxX + GRADE_BADGE_CENTRE_X, height / 2);
        this.avatar.position.set(boxX + AVATAR_LEFT, (height - this.avatar.h) / 2);
        const textX = boxX + AVATAR_LEFT + this.avatar.w + 10;
        this.score.position.set(width - RIGHT_PADDING, SCORE_TOP);
        this.mods.position.set(width - RIGHT_PADDING - this.mods.rowWidth, height - MODS_BOTTOM_OFFSET);
        const rightW = Math.max(this.score.width, this.mods.rowWidth) + 24;
        const glyphW = record.hasReplay ? REPLAY_ICON_GAP + REPLAY_ICON_SIZE : 0;
        fitText(
            this.player,
            Math.max(MIN_PLAYER_NAME_WIDTH, width - textX - rightW - glyphW),
            this.users.playerNameOf(record)
        );
        this.player.position.set(textX, PLAYER_NAME_TOP);
        this.replayGlyph.position.set(
            textX + this.player.width + REPLAY_ICON_GAP,
            PLAYER_NAME_TOP + this.player.height / 2
        );
        this.stats.position.set(textX, STATS_TOP);
        this.date.position.set(
            width - RIGHT_PADDING - this.mods.rowWidth - (this.mods.rowWidth ? 10 : 0),
            height - DATE_BOTTOM_OFFSET
        );
        this.date.visible = this.date.x - this.date.width > this.stats.x + this.stats.width + DATE_MIN_GAP;
    }
}

/**
 * Local leaderboard under the info wedge (lazer's BeatmapLeaderboard with
 * the "Local" scope): best score first, an empty state when nobody has
 * played the difficulty yet.
 */
export class LocalLeaderboard extends UIComponent {
    private readonly tabBg = new Graphics();
    private readonly tab: Text;
    private readonly countText: Text;
    private readonly scroll = new ScrollContainer();
    private readonly rows: ScoreRow[] = [];
    private readonly empty = new Container();
    private readonly emptyTitle: Text;
    private readonly emptyBody: Text;
    private readonly spinner = new LoadingSpinner(SPINNER_RADIUS);
    private key: string | null = null;
    private readonly scoresRequest = new LatestRequest();
    private records: ScoreRecord[] = [];
    /** Watch a score's replay (song select checks it's still current). */
    onWatchReplay: ((r: ScoreRecord) => void) | null = null;
    /** Download a score's replay as .osr. */
    onExport: ((r: ScoreRecord) => void) | null = null;
    /** Delete one score (song select confirms first). */
    onDelete: ((r: ScoreRecord) => void) | null = null;

    constructor(private readonly game: Game) {
        super();
        this.tab = label("Local Ranking", { size: 15, weight: "700", color: KangaColors.foreground, shadow: true });
        this.countText = label("", { size: 13, weight: "600", color: KangaColors.muted, shadow: true });
        this.countText.anchor.set(1, 0);
        const glyph = icon("trophy", TROPHY_ICON_SIZE, KangaColors.foreground);
        glyph.alpha = TROPHY_ICON_ALPHA;
        this.emptyTitle = label("No scores yet", {
            size: 18,
            weight: "700",
            color: KangaColors.foreground,
            shadow: true,
        });
        this.emptyBody = label("Play this difficulty to set the first score!", {
            size: 13,
            weight: "600",
            color: KangaColors.muted,
            shadow: true,
        });
        for (const t of [this.emptyTitle, this.emptyBody]) t.anchor.set(ANCHOR_CENTRE, 0);
        glyph.position.set(0, 0);
        this.emptyTitle.position.set(0, EMPTY_TITLE_TOP);
        this.emptyBody.position.set(0, EMPTY_BODY_TOP);
        this.empty.addChild(glyph, this.emptyTitle, this.emptyBody);
        this.empty.visible = false;
        this.spinner.visible = false;
        this.addChild(this.tabBg, this.tab, this.countText, this.scroll, this.empty, this.spinner);
        this.eventMode = "passive";
        this.disposer.add(
            game.scores.changed.add((rec) => {
                if (rec.beatmapKey === this.key) this.refresh();
            })
        );
        this.disposer.add(game.scores.removed.add(() => this.refresh()));
        // A rename (or a removed user) changes the names rows show.
        this.disposer.add(game.profile.users.bind(() => this.refresh()));
        // Grades follow the selected skin's ranking-*-small images.
        const regrade = () => {
            for (const row of this.rows) if (row.visible) row.relayout();
        };
        this.disposer.add(game.skins.current.bind(regrade));
        this.disposer.add(game.settings.skinInMenus.bind(regrade));
    }

    /** The imported skin whose small grade images rows use (null = kosu's badges). */
    private gradeSkin(): LegacySkin | null {
        return this.game.settings.skinInMenus.value ? this.game.skins.current.value : null;
    }

    /** Show scores for a difficulty (null clears). */
    setBeatmap(set: LibrarySet | null, diff: DifficultySummary | null): void {
        const key = set && diff ? scoreKeyFor(set, diff) : null;
        if (key === this.key) return;
        this.key = key;
        this.refresh();
    }

    /** Reload the current difficulty's scores (after gameplay, deletions). */
    refresh(): void {
        const signal = this.scoresRequest.start();
        const key = this.key;
        if (!key) {
            this.show([]);
            return;
        }
        this.spinner.visible = true;
        this.game.scores
            .forBeatmap(key)
            .then((list) => {
                if (signal.aborted || this.destroyed) return;
                this.spinner.visible = false;
                this.show(list);
            })
            .catch(() => {
                if (!signal.aborted && !this.destroyed) this.show([]);
            });
    }

    /** Scores currently listed (e.g. to clear them). */
    get scores(): readonly ScoreRecord[] {
        return this.records;
    }

    private show(list: ScoreRecord[]): void {
        this.spinner.visible = false;
        this.records = list;
        const shown = list.slice(0, MAX_ROWS);
        while (this.rows.length < shown.length) {
            const row = new ScoreRow(this.game.profile, () => this.gradeSkin());
            row.onActivate = () => {
                const r = row.scoreRecord;
                if (r?.hasReplay) this.onWatchReplay?.(r);
            };
            row.onMenu = (r, x, y) => ContextMenu.open(this.menuFor(r), x, y);
            this.rows.push(row);
            this.scroll.content.addChild(row);
        }
        this.rows.forEach((row, index) => {
            const score = shown[index];
            row.visible = score !== undefined;
            if (score) row.assign(score, index + 1);
        });
        this.countText.text = list.length ? `${list.length} score${list.length === 1 ? "" : "s"}` : "";
        this.empty.visible = !!this.key && list.length === 0;
        this.scroll.scrollTo(0, false);
        this.layoutRows();
        // lazer cascades scores in; a short staggered fade reads the same.
        this.rows.slice(0, shown.length).forEach((row, index) => {
            row.alpha = 0;
            row.x = -CASCADE_OFFSET_X;
            tween(
                row,
                { alpha: 1, x: 0 },
                {
                    duration: CASCADE_DURATION_MS,
                    delay: Math.min(index, CASCADE_STAGGERED_ROWS) * CASCADE_STAGGER_MS,
                    ease: "OutQuint",
                }
            );
        });
        if (this.empty.visible) {
            this.empty.alpha = 0;
            tween(this.empty, { alpha: 1 }, { duration: 300 });
        }
    }

    /** lazer's LeaderboardScore.ContextMenuItems. */
    private menuFor(r: ScoreRecord): MenuEntry[] {
        const entries: MenuEntry[] = [];
        if (r.hasReplay)
            entries.push({ text: "Watch replay", type: "highlighted", action: () => this.onWatchReplay?.(r) });
        if (r.mods.length)
            entries.push({
                text: "Use these mods",
                action: () => (this.game.mods.value = sanitizeMods(r.mods, r.modSettings)),
            });
        if (r.hasReplay) entries.push({ text: "Export replay (.osr)", action: () => this.onExport?.(r) });
        if (r.id !== undefined) {
            if (entries.length) entries.push(MENU_SPACER);
            entries.push({ text: "Delete", type: "destructive", action: () => this.onDelete?.(r) });
        }
        return entries;
    }

    private layoutRows(): void {
        const w = this._w;
        let y = 0;
        for (const row of this.rows) {
            if (!row.visible) continue;
            row.resize(w - ROW_RIGHT_GUTTER, ROW_HEIGHT);
            row.y = y;
            y += ROW_HEIGHT + ROW_SPACING;
        }
        this.scroll.contentHeight = Math.max(0, y - ROW_SPACING);
    }

    protected override onResize(w: number, h: number): void {
        this.tabBg
            .clear()
            .rect(0, TAB_HEIGHT - TAB_LINE_HEIGHT, w, TAB_LINE_HEIGHT)
            .fill(KangaColors.border)
            .rect(
                0,
                TAB_HEIGHT - TAB_UNDERLINE_HEIGHT,
                this.tab.width + TAB_UNDERLINE_EXTRA_WIDTH,
                TAB_UNDERLINE_HEIGHT
            )
            .fill(KangaColors.strokeFrom);
        this.tab.position.set(2, TAB_CAPTION_TOP);
        this.countText.position.set(w - COUNT_RIGHT_INSET, COUNT_TOP);
        const top = TAB_HEIGHT + TAB_LIST_GAP;
        this.scroll.position.set(0, top);
        this.scroll.resize(w, Math.max(0, h - top));
        this.empty.position.set(
            w / 2,
            top + clamp((h - top) / 2 - EMPTY_STATE_RISE, EMPTY_STATE_MIN_TOP, EMPTY_STATE_MAX_TOP)
        );
        this.spinner.position.set(w / 2 - SPINNER_RADIUS, top + SPINNER_TOP_GAP);
        this.layoutRows();
    }
}
