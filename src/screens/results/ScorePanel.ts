import { type BitmapText, Container, Graphics, Sprite, type Text } from "pixi.js";
import type { Game, Selection } from "@/app/Game";
import { formatAccuracy, formatNumber, formatStars } from "@/core/format";
import { clamp01 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { extendedModInfo, sanitizeMods, sortedMods } from "@/gameplay/mods";
import type { ScoreResult } from "@/gameplay/ScoreResult";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { textureFromBlob, textureFromUrl } from "@/graphics/textures";
import { strings } from "@/localisation";
import { coverUrl } from "@/online/providers";
import { AccuracyCircle } from "@/screens/results/AccuracyCircle";
import { ModPill, PILL_CAPTION_NUDGE, PILL_HEIGHT } from "@/screens/results/ModPill";
import { easeOutPow, easeOutQuint, gaugeTarget } from "@/screens/results/resultsMath";
import type { SkinTexture } from "@/skin/LegacySkin";
import { DEFAULT_PLAYER_NAME } from "@/storage/profile";
import { Avatar } from "@/ui/Avatar";
import { Box, drawRoundedRect } from "@/ui/Box";
import { icon } from "@/ui/icons";
import { counterText, fitText, label } from "@/ui/text";
import { Colors, KangaColors, KangaStatusColors, Metrics, ResultsColors, starColor, starTextColor } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiSounds } from "@/ui/UIContext";

export const PANEL_W = 360;
export const PANEL_H = 700;
const HEADER_H = 128;
const RADIUS = Metrics.cornerRadius;
/** Width of the panel's outline, px; the header art stays inside it. */
const BORDER_WIDTH = 1;
const PAD = 20;
const CONTENT_W = PANEL_W - PAD * 2;
/** Vertical layout (design px). Badges reach 15px past the ring, so the
 * circle sits low enough that the SS badge clears the header. */
const CIRCLE_Y = 270;
const SCORE_Y = 426;
const PILLS_Y = 468;
const GRID_Y = 494;
const ROW_H = 54;
/** Rows in the statistics grid, and the gap (px) between its last row and the footer. */
const GRID_ROWS = 3;
const FOOTER_GAP = 8;
const FOOTER_Y = GRID_Y + ROW_H * GRID_ROWS + FOOTER_GAP;
/** Header text tops (design px from the panel's top). */
const TITLE_Y = 18;
const ARTIST_Y = 46;
const DIFFICULTY_ROW_Y = 72;
const MAPPER_Y = 98;
/** The accuracy circle's outer radius (px). */
const CIRCLE_RADIUS = 105;
/** The header's background colour; the art's bottom shade fades into it. */
const HEADER_BACKGROUND_COLOR = KangaColors.background;
/** Header art: decoded no larger than this (px), and faded in to THUMBNAIL_ALPHA over THUMBNAIL_FADE_DURATION (ms). */
const THUMBNAIL_MAX_SIZE = 640;
const THUMBNAIL_ALPHA = 0.9;
const THUMBNAIL_FADE_DURATION = 400;

/** Pill row (px): the FAILED pill's horizontal padding (both sides together), and the gaps after it and after each mod pill. */
const FAILED_PILL_PADDING = 20;
const FAILED_PILL_GAP = 8;
const MOD_PILL_GAP = 4;

/** Difficulty row (px): the star pill's height, the star icon's centre, the number's left edge, and the gap before the version name. */
const STAR_PILL_HEIGHT = 20;
const STAR_ICON_X = 13;
const STAR_NUMBER_X = 22;
const DIFFICULTY_ROW_GAP = 8;

/** Statistics cells (px): title top, value top, and the margin a value keeps inside its column. */
const CELL_TITLE_Y = 11;
const CELL_VALUE_Y = 26;
const CELL_VALUE_MARGIN = 8;
/** The PERFECT badge (px): height, and its gap after the cell title. */
const BADGE_HEIGHT = 12;
const BADGE_GAP = 6;

/**
 * Footer (px): text top, avatar size and top, the player name's indent from
 * the left padding (past the avatar), and its smallest gap before the date.
 */
const FOOTER_TEXT_Y = 11;
const AVATAR_SIZE = 22;
const AVATAR_Y = 7;
const PLAYER_NAME_INDENT = 28;
const PLAYER_DATE_GAP = 16;

/** Animation timeline (ms from entry). */
export const T_FILL_START = 450;
export const T_FILL_DURATION = 1500;
export const T_RANK = T_FILL_START + T_FILL_DURATION;
/** ms after the rank lands that the statistics start rolling, and that the timeline ends. */
const STATS_DELAY = 100;
const END_DELAY = 1700;
export const T_STATS = T_RANK + STATS_DELAY;
/** The rank bands sweep in before the gauge starts (lazer: 150ms, 800ms). */
const T_BANDS = 150;
const T_BANDS_DURATION = 800;
export const T_END = T_RANK + END_DELAY;
/** ms: the circle pops in (lazer: 200ms), the score fades in, and the statistics roll up. */
const CIRCLE_POP_DURATION = 200;
const SCORE_FADE_IN_DURATION = 150;
const STATS_ROLL_DURATION = 900;
/** Rows fade in staggered by ROW_STAGGER (ms), each over ROW_FADE_DURATION (ms). */
const ROW_STAGGER = 110;
const ROW_FADE_DURATION = 300;
/** The gauge fill's ease-out exponent. */
const FILL_EASE_EXPONENT = 7;
/** Score ticks stop once the fill passes this (0–1); their rate rises by up to SCORE_TICK_PITCH_RISE. */
const SCORE_TICK_END = 0.995;
const SCORE_TICK_PITCH_RISE = 0.5;

interface StatCell {
    root: Container;
    value: BitmapText;
    target: number;
    /** Scale that keeps the final value inside its column. */
    fit: number;
    /** Counts roll through whole numbers; accuracy/UR roll continuously. */
    integer: boolean;
    format: (v: number) => string;
    row: number;
}

/**
 * lazer's expanded ScorePanel: beatmap header, accuracy circle with the
 * rank, rolling total score, mods and the statistics grid. Built at a
 * fixed design size (PANEL_W × PANEL_H) and scaled by the screen.
 */
export class ScorePanel extends UIComponent {
    readonly circle: AccuracyCircle;
    private readonly background = new Box({
        color: KangaColors.card,
        radius: RADIUS,
        border: { width: BORDER_WIDTH, color: KangaColors.border },
    });
    private readonly header = new Container();
    private readonly headerMask = new Graphics();
    private readonly scoreText: BitmapText;
    private readonly cells: StatCell[] = [];
    private readonly rows: Container[] = [];
    private lastScoreShown = -1;
    private readonly rowBaseY: number[] = [];
    private readonly gauge: number;
    private readonly scoreWrap = new Container();
    /** Fired once when the rank lands (screen plays the sound). */
    onRankRevealed: (() => void) | null = null;

    /** `letter`: the skin's grade image (ranking-A…) in place of the drawn letter. */
    constructor(
        private readonly game: Game,
        private readonly result: ScoreResult,
        selection: Selection,
        letter: SkinTexture | null
    ) {
        super();
        const r = result;
        this.background.resize(PANEL_W, PANEL_H);
        // Exactly the header inside the outline: rounded top corners, square bottom (the art must not spill below).
        drawRoundedRect(
            this.headerMask,
            BORDER_WIDTH,
            BORDER_WIDTH,
            PANEL_W - BORDER_WIDTH * 2,
            HEADER_H - BORDER_WIDTH,
            RADIUS - BORDER_WIDTH,
            "top"
        ).fill(Colors.white);
        this.header.mask = this.headerMask;
        const headerBackground = new Graphics().rect(0, 0, PANEL_W, HEADER_H).fill(HEADER_BACKGROUND_COLOR);
        this.header.addChild(headerBackground);
        this.addChild(this.background, this.header, this.headerMask);
        this.loadThumbnail(selection);

        // --- beatmap metadata -------------------------------------------
        const title = label("", { size: 20, weight: "700", color: KangaColors.foreground, shadow: true });
        fitText(title, CONTENT_W, r.title);
        title.anchor.set(ANCHOR_CENTRE, 0);
        title.position.set(PANEL_W / 2, TITLE_Y);
        const artist = label("", { size: 14, weight: "600", color: KangaColors.foreground, shadow: true });
        fitText(artist, CONTENT_W, r.artist);
        artist.anchor.set(ANCHOR_CENTRE, 0);
        artist.position.set(PANEL_W / 2, ARTIST_Y);
        const diffRow = this.difficultyRow(r.stars ?? selection.diff.stars ?? null, r.version);
        diffRow.position.set(PANEL_W / 2 - diffRow.width / 2, DIFFICULTY_ROW_Y);
        const mapper = label("", { size: 12, weight: "500", color: KangaColors.muted });
        const text = strings().results;
        fitText(mapper, CONTENT_W, text.panel.mappedBy(r.creator || text.unknownMapper));
        mapper.anchor.set(ANCHOR_CENTRE, 0);
        mapper.position.set(PANEL_W / 2, MAPPER_Y);
        this.addChild(title, artist, diffRow, mapper);

        // --- accuracy circle ---------------------------------------------
        const skin = game.skin;
        this.circle = new AccuracyCircle(
            { particle: skin.tex("hexagonOutline"), glow: skin.tex("glow") },
            r.passed ? r.grade : "F",
            r.passed,
            CIRCLE_RADIUS,
            letter
        );
        this.circle.position.set(PANEL_W / 2, CIRCLE_Y);
        this.addChild(this.circle);
        this.gauge = gaugeTarget(r.accuracy, r.grade, r.passed);

        // --- score ------------------------------------------------------------
        this.scoreText = counterText(formatNumber(r.score), { size: 46, color: KangaColors.foreground, light: true });
        this.scoreText.anchor.set(ANCHOR_CENTRE);
        // Huge scores shrink to fit instead of running off the panel.
        const scoreFit = Math.min(1, CONTENT_W / Math.max(1, this.scoreText.width));
        this.scoreText.text = "0";
        this.scoreWrap.scale.set(scoreFit);
        this.scoreWrap.addChild(this.scoreText);
        this.addChild(this.scoreWrap);

        // --- status + mods (one centred row of pills) -------------------------
        const mods = sortedMods(sanitizeMods(r.mods));
        const pills = new Container();
        let px = 0;
        if (!r.passed) {
            const failedCaption = label(text.panel.failed, {
                size: 11,
                weight: "800",
                color: ResultsColors.badgeText,
                letterSpacing: 1.5,
            });
            failedCaption.anchor.set(ANCHOR_CENTRE);
            const width = Math.round(failedCaption.width + FAILED_PILL_PADDING);
            failedCaption.position.set(width / 2, PILL_HEIGHT / 2 + PILL_CAPTION_NUDGE);
            pills.addChild(
                new Graphics().roundRect(0, 0, width, PILL_HEIGHT, 10).fill(KangaStatusColors.danger),
                failedCaption
            );
            px = width + FAILED_PILL_GAP;
        }
        for (const m of mods) {
            const pill = new ModPill(m, extendedModInfo(m, r.modSettings));
            pill.x = px;
            pills.addChild(pill);
            px += pill.w + MOD_PILL_GAP;
        }
        const pillsW = Math.max(0, px - (mods.length ? MOD_PILL_GAP : FAILED_PILL_GAP));
        if (pillsW > 0) {
            const k = Math.min(1, CONTENT_W / pillsW);
            pills.scale.set(k);
            pills.position.set(Math.round(PANEL_W / 2 - (pillsW * k) / 2), PILLS_Y - 10 * k);
            this.addChild(pills);
        }
        // Without a pill row the score takes the middle of the free space.
        this.scoreWrap.position.set(PANEL_W / 2, pillsW > 0 ? SCORE_Y : (SCORE_Y + PILLS_Y) / 2);

        // --- statistics grid -------------------------------------------------
        const int = (v: number) => formatNumber(v);
        this.grid(
            [
                {
                    title: text.panel.accuracy,
                    value: r.accuracy,
                    format: formatAccuracy,
                    color: KangaColors.muted,
                    integer: false,
                },
                {
                    title: text.panel.maxCombo,
                    value: r.maxCombo,
                    format: (v) => `${formatNumber(v)}x`,
                    color: KangaColors.muted,
                    badge: r.perfect ? text.panel.perfect : null,
                },
                // lazer's third top statistic. kosu's estimate of the osu! formula; "-" when unknown.
                {
                    title: "PP",
                    value: r.pp ?? 0,
                    format: (v) => (r.pp == null ? "-" : formatNumber(Math.round(v))),
                    color: KangaColors.muted,
                },
            ],
            GRID_Y,
            0
        );
        this.grid(
            [
                { title: "GREAT", value: r.count300, format: int, color: Colors.great },
                { title: "OK", value: r.count100, format: int, color: Colors.ok },
                { title: "MEH", value: r.count50, format: int, color: Colors.meh },
                { title: "MISS", value: r.countMiss, format: int, color: Colors.miss },
            ],
            GRID_Y + ROW_H,
            1
        );
        const endsTotal = r.sliderEndsTotal;
        this.grid(
            [
                {
                    title: text.panel.sliderTicks,
                    value: r.sliderTicksHit,
                    format: (v) => `${int(v)}/${int(r.sliderTicksTotal)}`,
                    color: KangaColors.muted,
                },
                // lazer mechanics: its "Slider End" statistic (tails count toward accuracy there).
                ...(endsTotal !== undefined
                    ? [
                          {
                              title: text.panel.sliderEnds,
                              value: r.sliderEndsHit ?? 0,
                              format: (v: number) => `${int(v)}/${int(endsTotal)}`,
                              color: KangaColors.muted,
                          },
                      ]
                    : []),
                {
                    title: text.panel.unstableRate,
                    value: r.unstableRate,
                    format: (v) => v.toFixed(2),
                    color: KangaColors.muted,
                    integer: false,
                },
            ],
            GRID_Y + ROW_H * 2,
            2
        );

        // --- footer ----------------------------------------------------------
        const footer = new Container();
        const date = label(text.dateTime(r.date), { size: 12, weight: "500", color: KangaColors.muted });
        date.anchor.set(1, 0);
        date.position.set(PANEL_W - PAD, FOOTER_TEXT_Y);
        // Every local score is this device's player: their picture beside the stored name.
        const avatar = new Avatar(AVATAR_SIZE, game.profile.avatar, { radius: 5 });
        avatar.position.set(PAD, AVATAR_Y);
        const player = label("", { size: 12, weight: "600", color: KangaColors.muted });
        fitText(
            player,
            CONTENT_W - date.width - PLAYER_DATE_GAP - PLAYER_NAME_INDENT,
            text.panel.playedBy(r.player || DEFAULT_PLAYER_NAME)
        );
        player.position.set(PAD + PLAYER_NAME_INDENT, FOOTER_TEXT_Y);
        footer.addChild(
            new Graphics().rect(PAD, 0, CONTENT_W, BORDER_WIDTH).fill(KangaColors.border),
            avatar,
            player,
            date
        );
        footer.position.set(0, FOOTER_Y);
        this.addChild(footer);
        this.rows.push(footer);
        this.rowBaseY.push(FOOTER_Y);

        this.eventMode = "passive";
        this.resize(PANEL_W, PANEL_H);
    }

    private difficultyRow(stars: number | null, version: string): Container {
        const row = new Container();
        let x = 0;
        if (stars !== null && Number.isFinite(stars)) {
            const fg = starTextColor(stars);
            const star = icon("star", 10, fg);
            const num = label(formatStars(stars), { size: 12, weight: "800", color: fg });
            num.anchor.set(0, ANCHOR_CENTRE);
            const width = STAR_NUMBER_X + num.width + 10;
            const pill = new Graphics()
                .roundRect(0, -STAR_PILL_HEIGHT / 2, width, STAR_PILL_HEIGHT, STAR_PILL_HEIGHT / 2)
                .fill(starColor(stars));
            star.position.set(STAR_ICON_X, 0);
            num.position.set(STAR_NUMBER_X, 0);
            row.addChild(pill, star, num);
            x = width + DIFFICULTY_ROW_GAP;
        }
        const v = label("", { size: 14, weight: "700", color: KangaColors.foreground, shadow: true });
        fitText(v, CONTENT_W - x, version);
        v.anchor.set(0, ANCHOR_CENTRE);
        v.position.set(x, 0);
        row.addChild(v);
        row.pivot.set(0, -10);
        return row;
    }

    private grid(
        items: {
            title: string;
            value: number;
            format: (v: number) => string;
            color: number;
            badge?: string | null;
            integer?: boolean;
        }[],
        y: number,
        rowIndex: number
    ): void {
        const row = new Container();
        const colW = CONTENT_W / items.length;
        // Hairline separator at the top of each row.
        row.addChild(new Graphics().rect(PAD, 0, CONTENT_W, BORDER_WIDTH).fill(KangaColors.border));
        items.forEach((it, i) => {
            const cell = new Container();
            const title = label(it.title, { size: 10, weight: "800", color: it.color, letterSpacing: 1 });
            title.anchor.set(ANCHOR_CENTRE, 0);
            title.y = CELL_TITLE_Y;
            cell.addChild(title);
            if (it.badge) {
                // Inline after the title (it used to sit on the separator line).
                const b: Text = label(it.badge, {
                    size: 8,
                    weight: "800",
                    color: ResultsColors.badgeText,
                    letterSpacing: 0.5,
                });
                b.anchor.set(ANCHOR_CENTRE);
                const bw = Math.round(b.width + 10);
                const badge = new Container();
                badge.addChild(
                    new Graphics()
                        .roundRect(-bw / 2, -BADGE_HEIGHT / 2, bw, BADGE_HEIGHT, BADGE_HEIGHT / 2)
                        .fill(KangaStatusColors.warning),
                    b
                );
                const shift = (bw + BADGE_GAP) / 2;
                title.x = -shift;
                badge.position.set(title.x + title.width / 2 + BADGE_GAP + bw / 2, title.y + title.height / 2);
                cell.addChild(badge);
            }
            const value = counterText(it.format(it.value), { size: 19, color: KangaColors.foreground });
            const fit = Math.min(1, (colW - CELL_VALUE_MARGIN) / Math.max(1, value.width));
            value.text = it.format(0);
            value.anchor.set(ANCHOR_CENTRE, 0);
            value.scale.set(fit);
            value.y = CELL_VALUE_Y;
            cell.addChild(value);
            cell.position.set(PAD + colW * i + colW / 2, 0);
            row.addChild(cell);
            this.cells.push({
                root: cell,
                value,
                target: it.value,
                fit,
                integer: it.integer ?? true,
                format: it.format,
                row: rowIndex,
            });
        });
        row.position.set(0, y);
        this.rowBaseY.push(y);
        this.addChild(row);
        this.rows.push(row);
    }

    private async loadThumbnail(selection: Selection): Promise<void> {
        try {
            const blob = await this.game.library.getThumbnail(selection.set.key);
            if (this.destroyed) return;
            // No art in the archive: use the online cover, like song select does.
            const sid = selection.set.onlineSetId;
            const tex = blob
                ? await textureFromBlob(blob, THUMBNAIL_MAX_SIZE)
                : sid
                  ? await textureFromUrl(coverUrl(sid, "jpg"), undefined, THUMBNAIL_MAX_SIZE)
                  : null;
            if (!tex || this.destroyed) {
                tex?.destroy(true);
                return;
            }
            const sprite = new Sprite(tex);
            sprite.anchor.set(ANCHOR_CENTRE);
            const s = Math.max(PANEL_W / tex.width, HEADER_H / tex.height);
            sprite.scale.set(s);
            sprite.position.set(PANEL_W / 2, HEADER_H / 2);
            sprite.alpha = 0;
            const shade = new Sprite(this.game.skin.tex("fadeDown"));
            shade.tint = HEADER_BACKGROUND_COLOR;
            shade.width = PANEL_W;
            shade.height = HEADER_H;
            shade.scale.y *= -1;
            shade.y = HEADER_H;
            const dim = new Graphics().rect(0, 0, PANEL_W, HEADER_H).fill({ color: Colors.black, alpha: 0.35 });
            this.header.addChild(sprite, dim, shade);
            this.disposer.add(() => tex.destroy(true));
            const start = performance.now();
            const fade = () => {
                if (this.destroyed) return;
                sprite.alpha = Math.min(THUMBNAIL_ALPHA, (performance.now() - start) / THUMBNAIL_FADE_DURATION);
                if (sprite.alpha < THUMBNAIL_ALPHA) requestAnimationFrame(fade);
            };
            fade();
        } catch {
            /* thumbnail is decoration only */
        }
    }

    /** Drive every timed reveal from the screen's clock (ms). */
    applyTime(t: number): void {
        const r = this.result;
        // lazer: the circle pops in (200ms), the bands sweep, then the gauge fills.
        this.circle.scale.set(easeOutQuint(t / CIRCLE_POP_DURATION));
        this.circle.setBandsProgress(easeOutPow((t - T_BANDS) / T_BANDS_DURATION, 10));
        const kFill = easeOutPow((t - T_FILL_START) / T_FILL_DURATION, FILL_EASE_EXPONENT);
        this.circle.setProgress(this.gauge * kFill, t >= T_FILL_START);
        if (t >= T_RANK && !this.circle.revealed) {
            this.circle.revealRank();
            this.onRankRevealed?.();
        }
        // The total rolls up alongside the gauge (lazer starts both at 450ms).
        this.scoreWrap.alpha = clamp01((t - T_FILL_START) / SCORE_FADE_IN_DURATION);
        const shown = Math.round(r.score * kFill);
        // lazer's score tick: rapid ticks while the gauge fills, rising in pitch.
        if (kFill > 0 && kFill < SCORE_TICK_END && t < T_RANK)
            uiSounds()?.play("Results/score-tick", {
                rate: 1 + kFill * SCORE_TICK_PITCH_RISE,
                throttle: 45,
                volume: 0.6,
            });
        if (shown !== this.lastScoreShown) {
            this.lastScoreShown = shown;
            this.scoreText.text = formatNumber(shown);
        }
        const kStats = easeOutQuint((t - T_STATS) / STATS_ROLL_DURATION);
        for (const c of this.cells) {
            const v = c.target * kStats;
            // (Rounding by Number.isInteger(target) made 100% accuracy jump 0% → 100%.)
            const txt = c.format(c.integer ? Math.round(v) : v);
            if (c.value.text !== txt) c.value.text = txt;
        }
        // Rows fade in staggered, sliding up from 10px below their slot.
        this.rows.forEach((row, i) => {
            const a = clamp01((t - T_STATS - i * ROW_STAGGER) / ROW_FADE_DURATION);
            row.alpha = a;
            row.y = elementAt(this.rowBaseY, i) + (1 - easeOutQuint(a)) * 10;
        });
    }
}
