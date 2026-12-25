import { Container, Graphics, Rectangle } from "pixi.js";
import { cachedBeatmapArt } from "@/app/beatmapArt";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import type { LibrarySet } from "@/beatmap/Library";
import type { DifficultySummary } from "@/beatmap/types";
import { formatBytes, formatStars, formatTimeAgo } from "@/core/format";
import { LatestRequest } from "@/core/LatestRequest";
import { tween } from "@/core/Tweener";
import type { Action } from "@/input/bindings";
import { formattingLocales, strings } from "@/localisation";
import { coverFill, formatBpm, formatLength, shadeGradient } from "@/screens/select/visuals";
import { IconButton } from "@/ui/Button";
import { fitText, label } from "@/ui/text";
import { KangaColors, starColor } from "@/ui/theme";

const WIDTH = 460;
const COVER_H = 120;
const ROW_H = 22;
/** Opacity (0–1) of the backdrop dimming the screen behind the card. */
const BACKDROP_ALPHA = 0.5;
/** Cover fill shown until the beatmap art loads (or when there is none). */
const COVER_PLACEHOLDER_COLOR = KangaColors.card;
/** Darkening over the cover, top to bottom (0–1 alpha), so the title stays readable. */
const COVER_SHADE_TOP_ALPHA = 0.15;
const COVER_SHADE_BOTTOM_ALPHA = 0.85;
/** Title and artist text tops, measured up from the cover's bottom edge (px). */
const TITLE_BOTTOM_OFFSET = 56;
const ARTIST_BOTTOM_OFFSET = 28;
/** Close button: diameter, and its gap from the card's top and right edges (px). */
const CLOSE_BUTTON_SIZE = 30;
const CLOSE_BUTTON_MARGIN = 8;
/** Gap between the cover and the first metadata row (px). */
const METADATA_TOP_GAP = 14;
/** x offset of a metadata row's value from its key (px). */
const METADATA_VALUE_INDENT = 110;
/** Space above and below the line separating the metadata from the difficulty list (px). */
const SEPARATOR_GAP_ABOVE = 6;
const SEPARATOR_GAP_BELOW = 12;
/** Difficulty row: star-colour dot radius and its centre's drop from the row top (px). */
const DIFFICULTY_DOT_RADIUS = 6;
const DIFFICULTY_DOT_CENTRE_Y = 9;
/** Difficulty row: x indent of the name and stats text past the dot (px). */
const DIFFICULTY_TEXT_INDENT = 20;
/** Difficulty row: drop from the name line to the stats line (px). */
const DIFFICULTY_STATS_OFFSET = 20;
/** Difficulty row: height of one row, name and stats (px). */
const DIFFICULTY_ROW_HEIGHT = 44;
/** Stop listing difficulties once the next row would start below this y (px), keeping the card on screen. */
const DIFFICULTY_LIST_MAX_Y = 520;
/** Card corner radius and outline width (px). */
const CARD_RADIUS = 10;
const CARD_BORDER_WIDTH = 1;
/** Smallest scale the card shrinks to on small viewports, and the space kept around it (px). */
const MIN_CARD_SCALE = 0.5;
const VIEWPORT_MARGIN = 24;
/** Card scale, as a fraction of its fitted scale, at the start of the pop-in and the end of the pop-out. */
const POP_IN_START_SCALE = 0.92;
const POP_OUT_END_SCALE = 0.96;

/**
 * Beatmap info for sets without an online page (lazer's context menu
 * "Details" opens the beatmap set overlay, which needs an online id):
 * cover, metadata and the difficulty's (or every difficulty's) stats.
 */
export class BeatmapDetailsDialog extends Overlay {
    override readonly exclusive = false;
    private readonly card = new Container();
    private content = new Container();
    private cardH = 0;
    private readonly coverRequest = new LatestRequest();

    constructor(game: Game) {
        super(game);
        this.backdropAlpha = BACKDROP_ALPHA;
        this.card.eventMode = "static";
        this.addChild(this.card);
    }

    open(set: LibrarySet, diff: DifficultySummary | null): void {
        this.build(set, diff);
        this.show();
    }

    private build(set: LibrarySet, diff: DifficultySummary | null): void {
        this.content.destroy({ children: true });
        this.content = new Container();
        this.card.addChild(this.content);
        const c = this.content;
        const bg = new Graphics();
        const cover = new Graphics();
        c.addChild(bg, cover);
        const pad = 20;
        const inner = WIDTH - pad * 2;
        const drawCover = (fill: ReturnType<typeof coverFill> | number) => {
            cover.clear().roundRect(0, 0, WIDTH, COVER_H, CARD_RADIUS).fill(fill);
            cover
                .roundRect(0, 0, WIDTH, COVER_H, CARD_RADIUS)
                .fill(shadeGradient(COVER_SHADE_TOP_ALPHA, COVER_SHADE_BOTTOM_ALPHA, true));
        };
        drawCover(COVER_PLACEHOLDER_COLOR);
        const signal = this.coverRequest.start();
        void cachedBeatmapArt(this.game, set, "thumbnail").then((tex) => {
            if (tex && !signal.aborted && !cover.destroyed) drawCover(coverFill(tex, 0, 0, WIDTH, COVER_H));
        });
        const title = label("", { size: 22, weight: "700", color: KangaColors.foreground, shadow: true });
        const artist = label("", { size: 15, weight: "600", color: KangaColors.foreground, shadow: true });
        fitText(title, inner, set.title);
        fitText(artist, inner, set.artist);
        title.position.set(pad, COVER_H - TITLE_BOTTOM_OFFSET);
        artist.position.set(pad, COVER_H - ARTIST_BOTTOM_OFFSET);
        const close = new IconButton("close", { size: CLOSE_BUTTON_SIZE, circle: true });
        close.position.set(WIDTH - CLOSE_BUTTON_SIZE - CLOSE_BUTTON_MARGIN, CLOSE_BUTTON_MARGIN);
        close.onActivate = () => this.hide();
        c.addChild(title, artist, close);

        let y = COVER_H + METADATA_TOP_GAP;
        const row = (key: string, value: string, color: number = KangaColors.foreground) => {
            if (!value) return;
            const keyText = label(key, { size: 13, weight: "600", color: KangaColors.muted });
            const valueText = label("", { size: 13, weight: "600", color });
            fitText(valueText, inner - METADATA_VALUE_INDENT, value);
            keyText.position.set(pad, y);
            valueText.position.set(pad + METADATA_VALUE_INDENT, y);
            c.addChild(keyText, valueText);
            y += ROW_H;
        };
        const text = strings().songSelect.details;
        row(text.mappedBy, set.creator);
        row(text.source, set.source);
        if (set.tags) row(text.tags, set.tags);
        row(text.added, new Date(set.addedAt).toLocaleDateString(formattingLocales()));
        if (set.lastPlayedAt) {
            row(text.lastPlayed, formatTimeAgo(Date.now() - set.lastPlayedAt));
        }
        row(text.size, formatBytes(set.sizeBytes));
        if (set.hidden?.length) row(text.deleted, text.deletedCount(set.hidden.length), KangaColors.muted);
        y += SEPARATOR_GAP_ABOVE;
        const sep = new Graphics().rect(pad, y, inner, CARD_BORDER_WIDTH).fill(KangaColors.border);
        c.addChild(sep);
        y += SEPARATOR_GAP_BELOW;
        const diffs = diff ? [diff] : set.difficulties;
        for (const difficulty of diffs) {
            const color = starColor(difficulty.stars);
            const dot = new Graphics()
                .circle(pad + DIFFICULTY_DOT_RADIUS, y + DIFFICULTY_DOT_CENTRE_Y, DIFFICULTY_DOT_RADIUS)
                .fill(color);
            const name = label("", { size: 14, weight: "700", color: KangaColors.foreground });
            fitText(name, inner - 24, `${difficulty.version}  ★ ${formatStars(difficulty.stars)}`);
            name.position.set(pad + DIFFICULTY_TEXT_INDENT, y);
            const stats = label(
                text.stats({
                    length: formatLength(difficulty.length),
                    bpm: formatBpm(difficulty.bpmMin, difficulty.bpmMax, difficulty.bpm),
                    cs: difficulty.cs,
                    ar: difficulty.ar,
                    od: difficulty.od,
                    hp: difficulty.hp,
                    objects: difficulty.circles + difficulty.sliders + difficulty.spinners,
                }),
                { size: 12, weight: "500", color: KangaColors.muted }
            );
            fitText(stats, inner - DIFFICULTY_TEXT_INDENT, stats.text);
            stats.position.set(pad + DIFFICULTY_TEXT_INDENT, y + DIFFICULTY_STATS_OFFSET);
            c.addChild(dot, name, stats);
            y += DIFFICULTY_ROW_HEIGHT;
            if (y > DIFFICULTY_LIST_MAX_Y) break;
        }
        this.cardH = y + 10;
        const borderInset = CARD_BORDER_WIDTH / 2;
        bg.roundRect(0, 0, WIDTH, this.cardH, CARD_RADIUS).fill(KangaColors.background);
        // The outline goes over the cover, so it frames the whole card.
        const outline = new Graphics()
            .roundRect(
                borderInset,
                borderInset,
                WIDTH - CARD_BORDER_WIDTH,
                this.cardH - CARD_BORDER_WIDTH,
                CARD_RADIUS - borderInset
            )
            .stroke({ width: CARD_BORDER_WIDTH, color: KangaColors.border });
        c.addChild(outline);
        this.card.hitArea = new Rectangle(0, 0, WIDTH, this.cardH);
        this.card.pivot.set(WIDTH / 2, this.cardH / 2);
    }

    private baseScale = 1;

    protected layout(w: number, h: number): void {
        this.card.position.set(w / 2, h / 2);
        // Phones: shrink the card to fit.
        this.baseScale = Math.max(
            MIN_CARD_SCALE,
            Math.min(1, (w - VIEWPORT_MARGIN) / WIDTH, (h - VIEWPORT_MARGIN) / Math.max(1, this.cardH))
        );
        this.card.scale.set(this.baseScale);
    }

    protected popIn(): void {
        this.relayout();
        const s = this.baseScale;
        this.card.alpha = 0;
        this.card.scale.set(s * POP_IN_START_SCALE);
        tween(this.card, { alpha: 1, scale: s }, { duration: 400, ease: "OutQuint" });
    }

    protected async popOut(): Promise<void> {
        await tween(
            this.card,
            { alpha: 0, scale: this.baseScale * POP_OUT_END_SCALE },
            { duration: 200, ease: "OutQuint" }
        ).finished;
    }

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        if (super.onKey(e, action)) return true;
        return true;
    }
}
