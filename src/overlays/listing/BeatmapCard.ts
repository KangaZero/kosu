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
import { formatCompactNumber } from "@/core/format";
import { tween, tweener } from "@/core/Tweener";
import { strings } from "@/localisation";
import type { OnlineDifficulty, OnlineSet } from "@/online/providers";
import { CoverPlaceholder } from "@/overlays/listing/CoverPlaceholder";
import { drawDifficultySpectrum, Statistic, StatusPill } from "@/overlays/listing/drawing";
import type { DownloadPhase, DownloadStatus, ListingController } from "@/overlays/listing/ListingController";
import { PreviewButton } from "@/overlays/listing/PreviewButton";
import { IconButton } from "@/ui/Button";
import { fillCover } from "@/ui/coverFill";
import { icon } from "@/ui/icons";
import { LoadingSpinner } from "@/ui/LoadingSpinner";
import { fitText, label } from "@/ui/text";
import { Colors, HOVERED_CARD_COLOR, KangaColors, KangaStatusColors, UiColors } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";
import { onTap } from "@/ui/UIContext";

export const CARD_H = 100;
const THUMB = 100;
const RADIUS = 10;
const BUTTONS_W = 30;
const PAD = 10;
const TEXT_X = THUMB + PAD;
/** Visible this long before covers/difficulties load (skips fast scroll-bys). */
const LOAD_DELAY = 120;

/** Status pill height and label size, px. */
const STATUS_PILL_HEIGHT = 18;
const STATUS_PILL_TEXT_SIZE = 10;

/** Radius of the spinner shown over the download button while busy, px. */
const DOWNLOAD_SPINNER_RADIUS = 7;
/** Vertical centre of the download button (the bottom half of the card), as a fraction of the card height. */
const DOWNLOAD_BUTTON_CENTRE_FRACTION = 0.75;

/** Thumbnail preview button: radius (px), glyph size (px) and disc alpha (0–1). */
const PREVIEW_BUTTON_RADIUS = 22;
const PREVIEW_ICON_SIZE = 18;
const PREVIEW_DISC_ALPHA = 0.35;
/** Alpha (0–1) of the black dim over the thumbnail while the preview button shows. */
const THUMB_DIM_ALPHA = 0.4;

/** "Has video" pill before the status pill: size (px), film glyph size (px) and gap to the status pill (px). */
const VIDEO_PILL_WIDTH = 24;
const VIDEO_PILL_HEIGHT = 18;
const VIDEO_ICON_SIZE = 9;
const VIDEO_PILL_GAP = 5;

/** Cover tint at rest and while hovered (dimmed so the text stays legible). */
const COVER_TINT_IDLE = UiColors.listingCoverIdle;
const COVER_TINT_HOVERED = UiColors.listingCoverHovered;
/** Hover transitions, ms: the cover tint, and the buttons / preview / thumbnail dim fades. */
const COVER_TINT_DURATION = 300;
const HOVER_FADE_DURATION = 200;
/** How long a cover that just arrived takes to fade in (and the placeholder to fade out), ms. */
const COVER_FADE_IN_DURATION = 400;
/** Width of the card's outline, px. */
const CARD_BORDER_WIDTH = 1;

/** Text rows over the cover: top of the title, artist and mapper lines, px from the card top. */
const TITLE_Y = 6;
const ARTIST_Y = 31;
const MAPPER_Y = 54;
/** Space kept between the title and the statistics, px. */
const TITLE_STATS_GAP = 8;
/** Space between "mapped by" and the mapper's name, px. */
const MAPPED_BY_GAP = 4;
/** Vertical centre of the statistics row, px from the card top. */
const STATS_CENTRE_Y = 15;

/** Distance from the card's bottom edge up to the centre of the status / spectrum row, px. */
const BOTTOM_ROW_INSET = 17;
/** Space between the status pill and the difficulty spectrum, px. */
const SPECTRUM_GAP = 8;

/** Download progress bar: height (px) and distance of its top from the card's bottom edge (px). */
const PROGRESS_BAR_HEIGHT = 3;
const PROGRESS_BAR_BOTTOM_INSET = 5;
/** Indeterminate progress pulse: mid alpha, swing either side (0–1), and ms per radian of the sine. */
const PULSE_ALPHA_MID = 0.45;
const PULSE_ALPHA_SWING = 0.35;
const PULSE_MS_PER_RADIAN = 180;

export interface CardContext {
    game: Game;
    controller: ListingController;
    onOpen(set: OnlineSet): void;
}

/** The download button's tooltip: go to a local set, wait on a busy one, else download. */
function downloadTooltip(phase: DownloadPhase, busy: boolean): string {
    const actions = strings().listing.actions;
    if (phase === "local") return actions.goToBeatmap;
    return busy ? actions.downloading : actions.download;
}

const fades = new Map<number, FillGradient>();
const COVER_FADE_START_ALPHA = 0.35;
const COVER_FADE_END_ALPHA = 0.92;
/** Cover fades into the card colour toward the right (lazer's content background). */
function fadeGradient(color: number): FillGradient {
    let g = fades.get(color);
    if (!g) {
        g = new FillGradient({
            type: "linear",
            start: { x: 0, y: 0 },
            end: { x: 1, y: 0 },
            colorStops: [
                { offset: 0, color: cssRgba(color, COVER_FADE_START_ALPHA) },
                { offset: 1, color: cssRgba(color, COVER_FADE_END_ALPHA) },
            ],
            textureSpace: "local",
        });
        fades.set(color, g);
    }
    return g;
}

/**
 * lazer's BeatmapCardNormal: cover thumbnail with a preview button, title
 * / artist / mapper over the dimmed cover, statistics top-right, status
 * pill and difficulty spectrum at the bottom. Hovering slides the content
 * aside to reveal favourite and download buttons; a progress bar runs
 * along the bottom while downloading. Cards are pooled: `bind` swaps the
 * set shown and every visual is redrawn only when something changes.
 */
export class BeatmapCard extends UIComponent {
    set: OnlineSet | null = null;
    index = -1;
    private readonly base = new Graphics();
    private readonly contentBg = new Graphics();
    private readonly coverG = new Graphics();
    private readonly fade = new Graphics();
    private readonly thumb = new Graphics();
    private readonly coverPlaceholder = new CoverPlaceholder(THUMB, CARD_H);
    private readonly thumbDim = new Graphics();
    /** The card's outline, above the cover and thumbnail. */
    private readonly outline = new Graphics();
    private readonly previewButton: PreviewButton;
    private readonly title: Text;
    private readonly artist: Text;
    private readonly mappedBy: Text;
    private readonly mapper: Text;
    private readonly favStat = new Statistic("heart");
    private readonly playStat = new Statistic("play");
    private readonly statusPill = new StatusPill(STATUS_PILL_HEIGHT, STATUS_PILL_TEXT_SIZE);
    private readonly videoPill = new Container();
    private readonly spectrumBox = new Container();
    private readonly spectrum = new Graphics();
    private readonly spectrumCount: Text;
    private readonly progressBar = new Graphics();
    private readonly buttons = new Container();
    private readonly favButton: IconButton;
    private readonly dlButton: IconButton;
    private readonly dlSpinner = new LoadingSpinner(DOWNLOAD_SPINNER_RADIUS, 2);
    private coverTex: Texture | null = null;
    private diffs: OnlineDifficulty[] | null = null;
    private expand = 0;
    private readonly expandProxy = { e: 0 };
    private isHovered = false;
    private lastStatsWidth = 0;
    private age = 0;
    private loading: AbortController | null = null;
    private loadsStarted = false;
    private dl: DownloadStatus = { phase: "none", progress: 0 };
    private previewing = false;
    private pulse = 0;

    constructor(private readonly ctx: CardContext) {
        super();
        this.previewButton = new PreviewButton(PREVIEW_BUTTON_RADIUS, PREVIEW_ICON_SIZE, PREVIEW_DISC_ALPHA);
        this.previewButton.alpha = 0;
        this.previewButton.onActivate = () => this.set && ctx.controller.togglePreview(this.set);
        this.title = label("", { size: 19, weight: "700", color: KangaColors.foreground });
        this.artist = label("", { size: 15, weight: "600", color: KangaColors.foreground });
        this.mappedBy = label(strings().listing.set.mappedBy, { size: 13, weight: "500", color: KangaColors.muted });
        this.mapper = label("", { size: 13, weight: "700", color: KangaColors.foreground });
        this.spectrumCount = label("", { size: 12, weight: "700", color: KangaColors.foreground });
        this.spectrumBox.addChild(this.spectrum, this.spectrumCount);
        const film = new Graphics()
            .roundRect(0, 0, VIDEO_PILL_WIDTH, VIDEO_PILL_HEIGHT, VIDEO_PILL_HEIGHT / 2)
            .fill({ color: Colors.black, alpha: 0.5 });
        const filmIcon = icon("film", VIDEO_ICON_SIZE, KangaColors.foreground);
        filmIcon.position.set(VIDEO_PILL_WIDTH / 2, VIDEO_PILL_HEIGHT / 2);
        this.videoPill.addChild(film, filmIcon);

        this.favButton = new IconButton("heart", { size: BUTTONS_W, iconSize: 12 });
        this.dlButton = new IconButton("download", { size: BUTTONS_W, iconSize: 12 });
        this.favButton.onActivate = () => this.set && ctx.controller.toggleFavourite(this.set.sid);
        this.dlButton.onActivate = () => this.onDownloadButton();
        for (const b of [this.favButton, this.dlButton])
            b.on("pointertap", (e: FederatedPointerEvent) => e.stopPropagation());
        this.dlSpinner.visible = false;
        this.buttons.addChild(this.favButton, this.dlButton, this.dlSpinner);
        this.buttons.alpha = 0;

        this.thumbDim.alpha = 0;
        this.addChild(
            this.base,
            this.buttons,
            this.contentBg,
            this.coverG,
            this.fade,
            this.thumb,
            this.coverPlaceholder,
            this.thumbDim,
            this.outline,
            this.previewButton,
            this.title,
            this.artist,
            this.mappedBy,
            this.mapper,
            this.favStat,
            this.playStat,
            this.videoPill,
            this.statusPill,
            this.spectrumBox,
            this.progressBar
        );
        this.coverG.tint = COVER_TINT_IDLE;
        // Drawn white and tinted, so the hover mix never re-tessellates.
        this.contentBg.tint = KangaColors.card;
        this.eventMode = "static";
        this.cursor = "pointer";
        this.hitArea = new Rectangle(0, 0, 0, CARD_H);
        this.on("pointerenter", () => this.setHover(true));
        this.on("pointerleave", () => this.setHover(false));
        onTap(this, () => {
            if (!this.set) return;
            ctx.game.uiSounds.click();
            ctx.onOpen(this.set);
        });
        this.visible = false;
    }

    // ------------------------------------------------------------------
    // Binding
    // ------------------------------------------------------------------

    bind(set: OnlineSet, index: number, fresh: boolean): void {
        this.index = index;
        if (this.set === set) return;
        this.release();
        this.set = set;
        this.visible = true;
        this.age = 0;
        this.loadsStarted = false;
        this.coverTex = this.ctx.game.covers.peek(this.ctx.controller.cover(set.sid)) ?? null;
        this.coverPlaceholder.reset(set.sid);
        this.coverPlaceholder.visible = this.coverTex === null;
        this.diffs = this.ctx.controller.difficulties(set);
        this.statusPill.setStatus(set.approved);
        this.videoPill.visible = set.video || this.ctx.game.knownVideos.has(set.sid);
        this.playStat.set(formatCompactNumber(set.playCount));
        this.playStat.visible = set.playCount > 0;
        this.favStat.visible = set.favouriteCount !== undefined;
        this.drawThumb();
        this.drawContent();
        this.layoutText(set);
        this.drawSpectrum();
        this.refreshState();
        if (fresh) {
            this.alpha = 0;
            tween(this, { alpha: 1 }, { duration: 300, ease: "OutQuint" });
        } else {
            tween(this, { alpha: 1 }, { duration: 0 });
        }
    }

    /** Return to the pool. */
    unbind(): void {
        this.release();
        this.set = null;
        this.index = -1;
        this.visible = false;
        if (this.isHovered) this.setHover(false, true);
    }

    private release(): void {
        this.loading?.abort();
        this.loading = null;
    }

    private startLoads(): void {
        const set = this.set;
        if (!set) return;
        this.loadsStarted = true;
        const ac = new AbortController();
        this.loading = ac;
        if (!this.coverTex) {
            void this.ctx.game.covers.get(this.ctx.controller.cover(set.sid)).then((cover) => {
                if (this.set !== set || this.destroyed) return;
                if (!cover) {
                    this.coverPlaceholder.showMissing();
                    return;
                }
                this.coverTex = cover;
                this.drawThumb();
                this.drawContent();
                this.thumb.alpha = this.coverG.alpha = 0;
                tween(this.thumb, { alpha: 1 }, { duration: COVER_FADE_IN_DURATION });
                tween(this.coverG, { alpha: 1 }, { duration: COVER_FADE_IN_DURATION });
                tween(this.coverPlaceholder, { alpha: 0 }, { duration: COVER_FADE_IN_DURATION }).finished.then(() => {
                    // Rebound to another set meanwhile: that set owns the placeholder now.
                    if (this.set === set) this.coverPlaceholder.visible = false;
                });
            });
        }
        if (!this.diffs) {
            this.ctx.controller
                .loadDifficulties(set, ac.signal)
                .then((d) => {
                    if (this.set !== set || this.destroyed) return;
                    this.diffs = d;
                    this.drawSpectrum();
                })
                .catch(() => {
                    /* aborted or offline: keep the bare glyph */
                });
        }
    }

    // ------------------------------------------------------------------
    // State (favourite / preview / download)
    // ------------------------------------------------------------------

    refreshState(): void {
        const set = this.set;
        if (!set) return;
        const controller = this.ctx.controller;
        const actions = strings().listing.actions;
        const favourite = controller.isFavourite(set.sid);
        this.favButton.active = favourite;
        this.favButton.tooltip = favourite ? actions.unfavourite : actions.favourite;
        const favCount = (set.favouriteCount ?? 0) + (favourite ? 1 : 0);
        this.favStat.set(
            formatCompactNumber(favCount),
            "heart",
            favourite ? KangaColors.strokeTo : KangaColors.foreground
        );

        const preview = controller.previewState(set.sid);
        this.previewButton.setState(preview);
        this.previewing = preview !== "idle";
        this.syncPreviewVisibility();

        const status = controller.status(set.sid);
        const changedPhase = status.phase !== this.dl.phase;
        this.dl = status;
        if (changedPhase) {
            const busy = status.phase === "queued" || status.phase === "downloading" || status.phase === "importing";
            this.dlButton.glyph.visible = !busy;
            this.dlSpinner.visible = busy;
            this.dlButton.setIcon(status.phase === "local" ? "anglesRight" : "download");
            this.dlButton.tooltip = downloadTooltip(status.phase, busy);
        }
        const sw = this.statsWidth();
        if (sw !== this.lastStatsWidth) {
            this.lastStatsWidth = sw;
            this.layoutText(set);
        }
        this.layoutStats();
        this.drawProgress();
    }

    private onDownloadButton(): void {
        const set = this.set;
        if (!set) return;
        if (this.dl.phase === "local") void this.ctx.controller.open(set);
        else if (this.dl.phase === "none") void this.ctx.controller.download(set);
    }

    // ------------------------------------------------------------------
    // Frame
    // ------------------------------------------------------------------

    tick(dt: number): void {
        if (!this.set) return;
        this.age += dt;
        if (!this.loadsStarted && this.age > LOAD_DELAY) this.startLoads();
        this.coverPlaceholder.update(this.age);
        if (this.previewing)
            this.previewButton.tick(dt, this.ctx.controller.previewProgress(), this.ctx.controller.previewDuration());
        if (
            this.dl.phase === "importing" ||
            this.dl.phase === "queued" ||
            (this.dl.phase === "downloading" && !Number.isFinite(this.dl.progress))
        ) {
            this.pulse += dt;
            this.drawProgress();
        }
    }

    // ------------------------------------------------------------------
    // Layout / drawing
    // ------------------------------------------------------------------

    protected override onResize(w: number, h: number): void {
        (this.hitArea as Rectangle).width = w;
        this.base.clear().roundRect(0, 0, w, h, RADIUS).fill(KangaColors.card);
        this.outline
            .clear()
            .roundRect(
                CARD_BORDER_WIDTH / 2,
                CARD_BORDER_WIDTH / 2,
                w - CARD_BORDER_WIDTH,
                h - CARD_BORDER_WIDTH,
                RADIUS - CARD_BORDER_WIDTH / 2
            )
            .stroke({ width: CARD_BORDER_WIDTH, color: KangaColors.border });
        this.buttons.position.set(w - BUTTONS_W, 0);
        this.favButton.resize(BUTTONS_W, h / 2);
        this.dlButton.resize(BUTTONS_W, h / 2);
        this.dlButton.y = h / 2;
        this.dlSpinner.position.set(
            BUTTONS_W / 2 - DOWNLOAD_SPINNER_RADIUS,
            h * DOWNLOAD_BUTTON_CENTRE_FRACTION - DOWNLOAD_SPINNER_RADIUS
        );
        this.drawContent();
        if (this.set) this.layoutText(this.set);
    }

    private get contentWidth(): number {
        return this._w - BUTTONS_W * this.expand;
    }

    private drawThumb(): void {
        const g = this.thumb.clear();
        g.roundRect(0, 0, THUMB, CARD_H, RADIUS).fill(KangaColors.background);
        if (this.coverTex) fillCover(g, this.coverTex, 0, 0, THUMB, CARD_H, RADIUS);
        this.thumbDim.clear().roundRect(0, 0, THUMB, CARD_H, RADIUS).fill(Colors.black);
        this.previewButton.position.set(THUMB / 2 - PREVIEW_BUTTON_RADIUS, CARD_H / 2 - PREVIEW_BUTTON_RADIUS);
    }

    private drawContent(): void {
        const w = this.contentWidth,
            h = CARD_H;
        if (w <= 0) return;
        this.contentBg.clear().roundRect(0, 0, w, h, RADIUS).fill(Colors.white);
        this.coverG.clear();
        if (this.coverTex) fillCover(this.coverG, this.coverTex, 0, 0, w, h, RADIUS);
        this.fade.clear().roundRect(0, 0, w, h, RADIUS).fill(fadeGradient(KangaColors.card));
        this.layoutStats();
        this.drawProgress();
    }

    private layoutText(set: OnlineSet): void {
        const textW = this._w - TEXT_X - PAD - BUTTONS_W;
        const text = strings().listing.set;
        fitText(
            this.title,
            textW - this.statsWidth() - TITLE_STATS_GAP,
            set.title || set.titleUnicode || text.unknownTitle
        );
        fitText(this.artist, textW, text.byArtist(set.artist || set.artistUnicode || text.unknownArtist));
        this.title.position.set(TEXT_X, TITLE_Y);
        this.artist.position.set(TEXT_X, ARTIST_Y);
        this.mappedBy.position.set(TEXT_X, MAPPER_Y);
        fitText(this.mapper, textW - this.mappedBy.width - MAPPED_BY_GAP, set.creator || text.unknownMapper);
        this.mapper.position.set(TEXT_X + this.mappedBy.width + MAPPED_BY_GAP, MAPPER_Y);
        let x = TEXT_X;
        const bottomRowCentreY = CARD_H - BOTTOM_ROW_INSET;
        if (this.videoPill.visible) {
            this.videoPill.position.set(x, bottomRowCentreY - VIDEO_PILL_HEIGHT / 2);
            x += VIDEO_PILL_WIDTH + VIDEO_PILL_GAP;
        }
        this.statusPill.position.set(x, bottomRowCentreY - STATUS_PILL_HEIGHT / 2);
        this.spectrumBox.x = x + this.statusPill.pillWidth + SPECTRUM_GAP;
    }

    private drawSpectrum(): void {
        this.spectrum.clear();
        drawDifficultySpectrum(this.spectrum, this.spectrumCount, 0, CARD_H - BOTTOM_ROW_INSET, this.diffs);
    }

    private statsWidth(): number {
        let w = 0;
        if (this.favStat.visible) w += this.favStat.statWidth + 10;
        if (this.playStat.visible) w += this.playStat.statWidth + 10;
        return w;
    }

    private layoutStats(): void {
        let x = this.contentWidth - PAD;
        for (const s of [this.playStat, this.favStat]) {
            if (!s.visible) continue;
            x -= s.statWidth;
            s.position.set(x, STATS_CENTRE_Y);
            x -= 10;
        }
    }

    private drawProgress(): void {
        const g = this.progressBar.clear();
        const p = this.dl;
        if (p.phase !== "downloading" && p.phase !== "importing" && p.phase !== "queued") return;
        const x = TEXT_X,
            w = this.contentWidth - TEXT_X - PAD,
            y = CARD_H - PROGRESS_BAR_BOTTOM_INSET,
            h = PROGRESS_BAR_HEIGHT;
        g.roundRect(x, y, w, h, h / 2).fill(KangaColors.border);
        if (p.phase === "downloading" && Number.isFinite(p.progress)) {
            g.roundRect(x, y, Math.max(h, w * p.progress), h, h / 2).fill(KangaColors.strokeFrom);
        } else {
            // Queued / importing / unknown size: pulse the whole bar.
            const pulseAlpha = PULSE_ALPHA_MID + PULSE_ALPHA_SWING * Math.sin(this.pulse / PULSE_MS_PER_RADIAN);
            g.roundRect(x, y, w, h, h / 2).fill({
                color: p.phase === "importing" ? KangaStatusColors.warning : KangaColors.strokeFrom,
                alpha: pulseAlpha,
            });
        }
    }

    // ------------------------------------------------------------------
    // Hover
    // ------------------------------------------------------------------

    private setHover(on: boolean, instant = false): void {
        if (on === this.isHovered) return;
        this.isHovered = on;
        if (on) this.ctx.game.uiSounds.hover();
        const proxy = this.expandProxy;
        if (instant) {
            tweener.kill(proxy);
            proxy.e = this.expand = on ? 1 : 0;
            this.drawContent();
        } else {
            tween(
                proxy,
                { e: on ? 1 : 0 },
                {
                    owner: this,
                    duration: 400,
                    ease: "OutQuint",
                    onUpdate: () => {
                        this.expand = proxy.e;
                        this.drawContent();
                    },
                }
            );
        }
        tween(this.buttons, { alpha: on ? 1 : 0 }, { duration: instant ? 0 : HOVER_FADE_DURATION });
        this.buttons.eventMode = on ? "passive" : "none";
        tweenTint(this.contentBg, on ? HOVERED_CARD_COLOR : KangaColors.card, instant ? 0 : HOVER_FADE_DURATION);
        tweenTint(this.coverG, on ? COVER_TINT_HOVERED : COVER_TINT_IDLE, instant ? 0 : COVER_TINT_DURATION);
        this.syncPreviewVisibility(instant);
    }

    private syncPreviewVisibility(instant = false): void {
        const show = this.isHovered || this.previewing;
        tween(this.previewButton, { alpha: show ? 1 : 0 }, { duration: instant ? 0 : HOVER_FADE_DURATION });
        tween(this.thumbDim, { alpha: show ? THUMB_DIM_ALPHA : 0 }, { duration: instant ? 0 : HOVER_FADE_DURATION });
        this.coverPlaceholder.setDimmed(show, instant);
        this.previewButton.eventMode = show ? "static" : "none";
    }
}
