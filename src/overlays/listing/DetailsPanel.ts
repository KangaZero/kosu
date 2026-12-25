import {
    Container,
    type FederatedPointerEvent,
    FillGradient,
    Graphics,
    Rectangle,
    type Text,
    type Texture,
} from "pixi.js";
import type { Game } from "@/app/Game";
import { cssRgba } from "@/core/color";
import { formatCompactNumber, formatTime } from "@/core/format";
import { tween } from "@/core/Tweener";
import { MILLISECONDS_PER_SECOND, PERCENT_PER_UNIT } from "@/core/units";
import { strings } from "@/localisation";
import type { OnlineDifficulty, OnlineSet } from "@/online/providers";
import { StarPill, Statistic, StatusPill } from "@/overlays/listing/drawing";
import type { DownloadStatus, ListingController } from "@/overlays/listing/ListingController";
import { PreviewButton } from "@/overlays/listing/PreviewButton";
import { drawRoundedRect } from "@/ui/Box";
import { Button, IconButton } from "@/ui/Button";
import { fillCover } from "@/ui/coverFill";
import { LoadingSpinner } from "@/ui/LoadingSpinner";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { fitText, label } from "@/ui/text";
import { Colors, HOVERED_CARD_COLOR, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const MAX_W = 760;
const HEADER_H = 190;
const ACTIONS_H = 66;
const ROW_H = 44;
const RADIUS = 10;

/** Difficulty row: star pill height (px) and the width reserved for it before the name (px). */
const STAR_PILL_HEIGHT = 20;
const STAR_COLUMN_WIDTH = 78;
/** Difficulty row background: inset from the row's top and bottom (px) and corner radius (px). */
const ROW_BACKGROUND_INSET = 2;
const ROW_BACKGROUND_RADIUS = 6;
/** Width of the details card's outline, px. */
const CARD_BORDER_WIDTH = 1;
/** Difficulty row text: right padding, gap between length/BPM and the attributes, gap after the name, and the name's minimum width, px. */
const ROW_RIGHT_PADDING = 12;
const ROW_ATTRIBUTES_GAP = 18;
const ROW_NAME_GAP = 12;
const ROW_NAME_MIN_WIDTH = 40;
/** Spinner after a difficulty's name while it opens: radius and gap from the name, px. */
const ROW_SPINNER_RADIUS = 8;
const ROW_SPINNER_GAP = 8;

/** Header status pill height and label size, px. */
const STATUS_PILL_HEIGHT = 20;
const STATUS_PILL_TEXT_SIZE = 11;
/** Font size of the header statistics, px, and the gap between them, px. */
const STATISTIC_SIZE = 13;
const STATISTIC_GAP = 16;
/** Header rows, as the distance from the header's bottom edge up to each row, px. */
const STATUS_PILL_ABOVE_HEADER_BOTTOM = 100;
const TITLE_ABOVE_HEADER_BOTTOM = 76;
const ARTIST_ABOVE_HEADER_BOTTOM = 44;
const MAPPED_BY_ABOVE_HEADER_BOTTOM = 22;
const STATS_ABOVE_HEADER_BOTTOM = 14;
/** Widest the "mapped by" line may get, as a fraction of the card width. */
const MAPPED_BY_MAX_WIDTH_FRACTION = 0.55;
/** Size of the round close button in the header corner, px. */
const CLOSE_BUTTON_SIZE = 32;

/** Action row: size of the round preview / favourite buttons and width of the download / play button, px. */
const ACTION_BUTTON_SIZE = 42;
const DOWNLOAD_BUTTON_WIDTH = 190;
/** Action row: x of the favourite and download / play buttons past the left padding, and the gap before the summary, px. */
const FAVOURITE_BUTTON_OFFSET = 52;
const DOWNLOAD_BUTTON_OFFSET = 106;
const SUMMARY_GAP = 20;
/** Preview button glyph size (px) and disc alpha (0–1). */
const PREVIEW_ICON_SIZE = 15;
const PREVIEW_DISC_ALPHA = 0.4;

/** Difficulty list area, px below the action row: caption top, list top, and the "can't load" message top. */
const CAPTION_TOP = 4;
const LIST_TOP = 26;
const LIST_MESSAGE_TOP = 34;
/** The list reaches this far past the padding on both sides, px. */
const LIST_BLEED = 10;
/** Blank space under the last difficulty, px. */
const LIST_BOTTOM_PADDING = 8;
/** List spinner: radius and stroke width (px), and its top below the list top (px). */
const LIST_SPINNER_RADIUS = 14;
const LIST_SPINNER_THICKNESS = 3;
const LIST_SPINNER_TOP = 20;
/** Rows the list makes room for while the difficulties load. */
const PLACEHOLDER_ROW_COUNT = 3;

/** Card sizing, px: total screen margin kept around the card horizontally and vertically, and the room reserved for the list's caption and padding when capping its height. */
const CARD_HORIZONTAL_MARGIN = 40;
const CARD_VERTICAL_MARGIN = 80;
const LIST_CHROME_RESERVE = 40;
/** Card height, px: space for the caption above the list and padding below it. */
const LIST_CAPTION_SPACE = 30;
const CARD_BOTTOM_PADDING = 12;
/** Card scale the open animation grows from. */
const OPEN_START_SCALE = 0.95;

/** Opacity of the black shade over the header cover, top and bottom. */
const HEADER_SHADE_TOP_ALPHA = 0.1;
const HEADER_SHADE_BOTTOM_ALPHA = 0.85;

let headerShade: FillGradient | null = null;
function shadeGradient(): FillGradient {
    headerShade ??= new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
            { offset: 0, color: cssRgba(Colors.black, HEADER_SHADE_TOP_ALPHA) },
            { offset: 1, color: cssRgba(Colors.black, HEADER_SHADE_BOTTOM_ALPHA) },
        ],
        textureSpace: "local",
    });
    return headerShade;
}

const fmt = (v: number | undefined): string => (v === undefined ? "-" : String(Math.round(v * 10) / 10));

/** The download button's caption for a set's download phase. */
function downloadCaption(status: DownloadStatus): string {
    const actions = strings().listing.actions;
    switch (status.phase) {
        case "queued":
            return actions.queued;
        case "downloading":
            return Number.isFinite(status.progress)
                ? actions.downloadingPercent(Math.floor(status.progress * PERCENT_PER_UNIT))
                : actions.downloading;
        case "importing":
            return actions.importing;
        default:
            return actions.download;
    }
}

/** One difficulty: star pill, name, length/BPM and CS/AR/OD/HP. Click to play. */
class DifficultyRow extends UIComponent {
    private readonly bg = new Graphics();
    private readonly star = new StarPill(STAR_PILL_HEIGHT);
    private readonly versionText: Text;
    private readonly info: Text;
    private readonly attrs: Text;
    private readonly spinner = new LoadingSpinner(ROW_SPINNER_RADIUS, 2);

    constructor(readonly diff: OnlineDifficulty) {
        super();
        this.bg.alpha = 0;
        this.star.setStars(diff.stars);
        this.versionText = label(diff.version, { size: 14, weight: "700", color: KangaColors.foreground });
        this.info = label(`${formatTime(diff.length * MILLISECONDS_PER_SECOND)}  ·  ${Math.round(diff.bpm)} bpm`, {
            size: 12,
            weight: "600",
            color: KangaColors.muted,
        });
        this.attrs = label(`CS ${fmt(diff.cs)}   AR ${fmt(diff.ar)}   OD ${fmt(diff.od)}   HP ${fmt(diff.hp)}`, {
            size: 12,
            weight: "600",
            color: KangaColors.muted,
        });
        this.spinner.visible = false;
        this.addChild(this.bg, this.star, this.versionText, this.info, this.attrs, this.spinner);
        this.makeInteractive();
        this.cursor = "pointer";
        this.tooltip = strings().listing.actions.playDifficulty;
    }

    set pending(v: boolean) {
        this.spinner.visible = v;
    }

    protected override onResize(w: number, h: number): void {
        this.bg
            .clear()
            .roundRect(0, ROW_BACKGROUND_INSET, w, h - ROW_BACKGROUND_INSET * 2, ROW_BACKGROUND_RADIUS)
            .fill(HOVERED_CARD_COLOR);
        this.star.position.set(10, (h - STAR_PILL_HEIGHT) / 2);
        const nameX = 10 + STAR_COLUMN_WIDTH;
        this.attrs.position.set(w - ROW_RIGHT_PADDING - this.attrs.width, (h - this.attrs.height) / 2);
        this.info.position.set(this.attrs.x - ROW_ATTRIBUTES_GAP - this.info.width, (h - this.info.height) / 2);
        fitText(this.versionText, Math.max(ROW_NAME_MIN_WIDTH, this.info.x - nameX - ROW_NAME_GAP), this.diff.version);
        this.versionText.position.set(nameX, (h - this.versionText.height) / 2);
        this.spinner.position.set(nameX + this.versionText.width + ROW_SPINNER_GAP, h / 2 - ROW_SPINNER_RADIUS);
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(this.bg, { alpha: hovered ? 1 : 0 }, { duration: 150 });
    }
}

/**
 * Popover for one set (a pocket version of lazer's BeatmapSetOverlay):
 * cover header with title / artist / mapper / status and statistics, a
 * preview + favourite + download (or play) action row, then every
 * osu!standard difficulty — clicking one downloads the set if needed and
 * opens it in song select.
 */
export class DetailsPanel extends UIComponent {
    private readonly backdrop = new Graphics();
    private readonly card = new Container();
    private readonly cardBg = new Graphics();
    /** The card's outline, above the header cover so it frames that too. */
    private readonly cardOutline = new Graphics();
    private readonly cover = new Graphics();
    private readonly closeButton: IconButton;
    private readonly title: Text;
    private readonly artist: Text;
    private readonly mappedBy: Text;
    private readonly statusPill = new StatusPill(STATUS_PILL_HEIGHT, STATUS_PILL_TEXT_SIZE);
    private readonly favStat = new Statistic("heart", STATISTIC_SIZE);
    private readonly playStat = new Statistic("play", STATISTIC_SIZE);
    private readonly previewButton: PreviewButton;
    private readonly favButton: IconButton;
    private readonly downloadButton: Button;
    private readonly playButton: Button;
    private readonly summary: Text;
    private readonly listCaption: Text;
    private readonly list = new ScrollContainer();
    private readonly listSpinner = new LoadingSpinner(LIST_SPINNER_RADIUS, LIST_SPINNER_THICKNESS);
    private readonly listMessage: Text;
    private rows: DifficultyRow[] = [];
    private set: OnlineSet | null = null;
    private diffs: OnlineDifficulty[] | null = null;
    private coverTex: Texture | null = null;
    private loading: AbortController | null = null;
    private cardW = MAX_W;
    private lastCaption = "";
    /** Untruncated summary line (fitText shortens the Text itself). */
    private summaryText = "";
    private open_ = false;
    onClosed: (() => void) | null = null;

    constructor(
        private readonly game: Game,
        private readonly controller: ListingController
    ) {
        super();
        this.backdrop.eventMode = "static";
        this.backdrop.on("pointertap", () => this.close());
        this.title = label("", { size: 26, weight: "700", color: KangaColors.foreground, shadow: true });
        this.artist = label("", { size: 17, weight: "600", color: KangaColors.foreground, shadow: true });
        this.mappedBy = label("", { size: 13, weight: "600", color: KangaColors.muted, shadow: true });
        this.closeButton = new IconButton("close", { size: CLOSE_BUTTON_SIZE, iconSize: 14, circle: true });
        this.closeButton.onActivate = () => this.close();
        this.previewButton = new PreviewButton(ACTION_BUTTON_SIZE / 2, PREVIEW_ICON_SIZE, PREVIEW_DISC_ALPHA);
        this.previewButton.onActivate = () => this.set && controller.togglePreview(this.set);
        this.favButton = new IconButton("heart", { size: ACTION_BUTTON_SIZE, iconSize: 17, circle: true });
        this.favButton.onActivate = () => this.set && controller.toggleFavourite(this.set.sid);
        this.downloadButton = new Button(strings().listing.actions.download, {
            color: KangaColors.strokeFrom,
            width: DOWNLOAD_BUTTON_WIDTH,
            height: 40,
            fontSize: 15,
            driftTexture: game.skin.tex("hexagonOutline"),
        });
        this.downloadButton.onActivate = () => this.set && void controller.download(this.set);
        this.playButton = new Button(strings().listing.actions.play, {
            color: "brand",
            width: DOWNLOAD_BUTTON_WIDTH,
            height: 40,
            fontSize: 15,
            icon: "play",
            driftTexture: game.skin.tex("hexagonOutline"),
        });
        this.playButton.onActivate = () => this.set && void controller.open(this.set);
        this.summary = label("", { size: 13, weight: "600", color: KangaColors.muted });
        this.listCaption = label(strings().listing.details.difficulties, {
            size: 12,
            weight: "800",
            color: KangaColors.strokeFrom,
            letterSpacing: 1,
        });
        this.listMessage = label("", { size: 13, weight: "600", color: KangaColors.muted });
        this.list.padBottom = LIST_BOTTOM_PADDING;
        this.listMessage.eventMode = "static";
        this.listMessage.cursor = "pointer";
        this.listMessage.on("pointertap", (e: FederatedPointerEvent) => {
            e.stopPropagation();
            if (this.set && !this.diffs) this.loadDiffs(this.set);
        });

        this.card.addChild(
            this.cardBg,
            this.cover,
            this.cardOutline,
            this.title,
            this.artist,
            this.mappedBy,
            this.statusPill,
            this.favStat,
            this.playStat,
            this.closeButton,
            this.previewButton,
            this.favButton,
            this.downloadButton,
            this.playButton,
            this.summary,
            this.listCaption,
            this.list,
            this.listSpinner,
            this.listMessage
        );
        this.card.eventMode = "static";
        this.addChild(this.backdrop, this.card);
        this.visible = false;
        this.eventMode = "none";
        this.disposer.add(
            controller.changed.add((sid) => {
                if (this.set && (sid === null || sid === this.set.sid)) this.refreshState();
            })
        );
    }

    get isOpen(): boolean {
        return this.open_;
    }

    show(set: OnlineSet): void {
        this.loading?.abort();
        this.set = set;
        this.open_ = true;
        this.visible = true;
        this.eventMode = "passive";
        this.coverTex = this.game.covers.peek(this.controller.cover(set.sid)) ?? null;
        if (!this.coverTex) {
            void this.game.covers.get(this.controller.cover(set.sid)).then((tex) => {
                if (this.set !== set || !tex) return;
                this.coverTex = tex;
                this.drawCover();
            });
        }
        this.statusPill.setStatus(set.approved);
        this.playStat.set(formatCompactNumber(set.playCount));
        this.playStat.visible = set.playCount > 0;
        this.favStat.visible = set.favouriteCount !== undefined;
        this.setDiffs(this.controller.difficulties(set));
        if (!this.diffs) this.loadDiffs(set);
        this.refreshState();
        this.relayout();
        this.backdrop.alpha = 0;
        tween(this.backdrop, { alpha: 1 }, { duration: 250 });
        this.card.alpha = 0;
        this.card.scale.set(OPEN_START_SCALE);
        tween(this.card, { alpha: 1, scale: 1 }, { duration: 400, ease: "OutQuint" });
    }

    close(silent = false): void {
        if (!this.open_) return;
        this.open_ = false;
        this.loading?.abort();
        this.loading = null;
        this.eventMode = "none";
        if (!silent) this.game.uiSounds.back();
        tween(this.backdrop, { alpha: 0 }, { duration: 200 });
        tween(this.card, { alpha: 0, scale: 0.97 }, { duration: 200, ease: "OutQuint" }).finished.then(() => {
            if (!this.open_) this.visible = false;
        });
        this.onClosed?.();
    }

    private loadDiffs(set: OnlineSet): void {
        const ac = new AbortController();
        this.loading = ac;
        this.listMessage.visible = false;
        this.listSpinner.visible = true;
        this.controller
            .loadDifficulties(set, ac.signal)
            .then((d) => {
                if (this.set !== set || ac.signal.aborted) return;
                this.setDiffs(d);
                this.relayout();
            })
            .catch(() => {
                if (this.set !== set || ac.signal.aborted) return;
                this.listSpinner.visible = false;
                this.listMessage.text = strings().listing.details.loadDifficultiesFailed;
                this.listMessage.visible = true;
            });
    }

    private setDiffs(diffs: OnlineDifficulty[] | null): void {
        this.diffs = diffs;
        for (const r of this.rows) r.destroy();
        this.rows = [];
        this.listSpinner.visible = !diffs;
        this.listMessage.visible = !!diffs && !diffs.length;
        const details = strings().listing.details;
        if (diffs && !diffs.length) this.listMessage.text = details.noStandardDifficulties;
        for (const d of diffs ?? []) {
            const row = new DifficultyRow(d);
            row.onActivate = () => this.set && void this.controller.open(this.set, d);
            this.list.content.addChild(row);
            this.rows.push(row);
        }
        const set = this.set;
        if (!set) return;
        const lengths = (diffs ?? []).map((d) => d.length);
        const bpm = set.bpm ?? diffs?.at(-1)?.bpm;
        const parts: string[] = [];
        if (lengths.length) parts.push(details.length(formatTime(Math.max(...lengths) * MILLISECONDS_PER_SECOND)));
        if (bpm) parts.push(`${Math.round(bpm)} bpm`);
        if (diffs) parts.push(details.difficultyCount(diffs.length));
        if (set.source) parts.push(set.source);
        this.summaryText = parts.join("  ·  ");
        this.summary.text = this.summaryText;
    }

    /** Favourite / preview / download state. */
    private refreshState(): void {
        const set = this.set;
        if (!set) return;
        const actions = strings().listing.actions;
        const favourite = this.controller.isFavourite(set.sid);
        this.favButton.active = favourite;
        this.favButton.tooltip = favourite ? actions.unfavourite : actions.favourite;
        this.favStat.set(
            formatCompactNumber((set.favouriteCount ?? 0) + (favourite ? 1 : 0)),
            "heart",
            favourite ? KangaColors.strokeTo : KangaColors.foreground
        );
        this.previewButton.setState(this.controller.previewState(set.sid));
        const status = this.controller.status(set.sid);
        const local = status.phase === "local";
        this.playButton.visible = local;
        this.downloadButton.visible = !local;
        const caption = downloadCaption(status);
        if (caption !== this.lastCaption) {
            this.lastCaption = caption;
            this.downloadButton.caption = caption;
        }
        this.downloadButton.enabled = status.phase === "none";
        const pending = this.controller.pendingOpen;
        for (const r of this.rows) r.pending = !!pending && pending.sid === set.sid && pending.bid === r.diff.bid;
        this.layoutStats();
    }

    tick(dt: number): void {
        if (!this.open_) return;
        if (this.previewButton.previewState !== "idle")
            this.previewButton.tick(dt, this.controller.previewProgress(), this.controller.previewDuration());
    }

    // ------------------------------------------------------------------
    // Layout
    // ------------------------------------------------------------------

    protected override onResize(w: number, h: number): void {
        this.backdrop.clear().rect(0, 0, w, h).fill({ color: Colors.black, alpha: 0.6 });
        const set = this.set;
        if (!set) return;
        const cardWidth = Math.min(MAX_W, w - CARD_HORIZONTAL_MARGIN);
        this.cardW = cardWidth;
        const listH = Math.max(
            ROW_H * 2,
            Math.min(
                (this.diffs?.length ?? PLACEHOLDER_ROW_COUNT) * ROW_H,
                h - CARD_VERTICAL_MARGIN - HEADER_H - ACTIONS_H - LIST_CHROME_RESERVE
            )
        );
        const ch = HEADER_H + ACTIONS_H + LIST_CAPTION_SPACE + listH + CARD_BOTTOM_PADDING;
        this.card.pivot.set(cardWidth / 2, ch / 2);
        this.card.position.set(w / 2, h / 2);
        this.card.hitArea = new Rectangle(0, 0, cardWidth, ch);
        this.cardBg.clear().roundRect(0, 0, cardWidth, ch, RADIUS).fill(KangaColors.card);
        this.cardOutline
            .clear()
            .roundRect(
                CARD_BORDER_WIDTH / 2,
                CARD_BORDER_WIDTH / 2,
                cardWidth - CARD_BORDER_WIDTH,
                ch - CARD_BORDER_WIDTH,
                RADIUS - CARD_BORDER_WIDTH / 2
            )
            .stroke({ width: CARD_BORDER_WIDTH, color: KangaColors.border });
        this.drawCover();

        const pad = 24;
        this.closeButton.position.set(cardWidth - CLOSE_BUTTON_SIZE - 10, 10);
        this.statusPill.position.set(pad, HEADER_H - STATUS_PILL_ABOVE_HEADER_BOTTOM);
        const text = strings().listing.set;
        fitText(this.title, cardWidth - pad * 2, set.title || set.titleUnicode || text.unknownTitle);
        this.title.position.set(pad, HEADER_H - TITLE_ABOVE_HEADER_BOTTOM);
        fitText(this.artist, cardWidth - pad * 2, set.artist || set.artistUnicode || text.unknownArtist);
        this.artist.position.set(pad, HEADER_H - ARTIST_ABOVE_HEADER_BOTTOM);
        fitText(
            this.mappedBy,
            cardWidth * MAPPED_BY_MAX_WIDTH_FRACTION,
            text.mappedByName(set.creator || text.unknownMapper)
        );
        this.mappedBy.position.set(pad, HEADER_H - MAPPED_BY_ABOVE_HEADER_BOTTOM);
        this.layoutStats();

        const ay = HEADER_H + (ACTIONS_H - ACTION_BUTTON_SIZE) / 2;
        this.previewButton.position.set(pad, ay);
        this.favButton.position.set(pad + FAVOURITE_BUTTON_OFFSET, ay);
        this.downloadButton.position.set(pad + DOWNLOAD_BUTTON_OFFSET, ay + 1);
        this.playButton.position.set(pad + DOWNLOAD_BUTTON_OFFSET, ay + 1);
        const summaryX = pad + DOWNLOAD_BUTTON_OFFSET + DOWNLOAD_BUTTON_WIDTH + SUMMARY_GAP;
        fitText(this.summary, cardWidth - summaryX - pad, this.summaryText);
        this.summary.position.set(summaryX, HEADER_H + (ACTIONS_H - this.summary.height) / 2);

        const ly = HEADER_H + ACTIONS_H;
        this.listCaption.position.set(pad, ly + CAPTION_TOP);
        this.list.position.set(pad - LIST_BLEED, ly + LIST_TOP);
        this.list.resize(cardWidth - pad * 2 + LIST_BLEED * 2, listH);
        let y = 0;
        for (const r of this.rows) {
            r.resize(cardWidth - pad * 2 + 10, ROW_H);
            r.position.set(0, y);
            y += ROW_H;
        }
        this.list.contentHeight = y;
        this.listSpinner.position.set(cardWidth / 2 - LIST_SPINNER_RADIUS, ly + LIST_TOP + LIST_SPINNER_TOP);
        this.listMessage.position.set(pad, ly + LIST_MESSAGE_TOP);
    }

    private drawCover(): void {
        const g = this.cover.clear();
        const w = this.cardW;
        drawRoundedRect(g, 0, 0, w, HEADER_H, RADIUS, "top").fill(KangaColors.background);
        if (this.coverTex)
            fillCover(g, this.coverTex, 0, 0, w, HEADER_H, RADIUS, { corners: "top", color: Colors.grayB });
        drawRoundedRect(g, 0, 0, w, HEADER_H, RADIUS, "top").fill(shadeGradient());
    }

    private layoutStats(): void {
        let x = this.cardW - 24;
        for (const s of [this.playStat, this.favStat]) {
            if (!s.visible) continue;
            x -= s.statWidth;
            s.position.set(x, HEADER_H - STATS_ABOVE_HEADER_BOTTOM);
            x -= STATISTIC_GAP;
        }
    }
}
