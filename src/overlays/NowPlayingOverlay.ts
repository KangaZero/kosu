import {
    type BitmapText,
    Container,
    type FederatedPointerEvent,
    FillGradient,
    Graphics,
    Rectangle,
    type Text,
    type Texture,
} from "pixi.js";
import { type ArtKey, artKey, cachedBeatmapArt, onlineArt } from "@/app/beatmapArt";
import type { Game } from "@/app/Game";
import type { NowPlaying } from "@/app/MusicController";
import { Overlay } from "@/app/Overlay";
import { cssRgba } from "@/core/color";
import { formatTime } from "@/core/format";
import { LatestRequest } from "@/core/LatestRequest";
import { clamp } from "@/core/math";
import { tween } from "@/core/Tweener";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { IconButton } from "@/ui/Button";
import { brandGradient } from "@/ui/brandGradient";
import { fillCover } from "@/ui/coverFill";
import { onPointerDownOutside } from "@/ui/outsideClick";
import { counterText, fitText, label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const WIDTH = 400;
const HEIGHT = 130;
const MARGIN = 10;
const RADIUS = 5;
/** Width of the panel's outline, px. */
const PANEL_BORDER_WIDTH = 1;
/** Alpha the background starts from when a new cover arrives, before fading to opaque, 0–1. */
const BACKGROUND_FADE_START_ALPHA = 0.4;
/** Soft drop shadow: layer count, how far each layer grows past the last on every side, and its downward shift, px. */
const SHADOW_LAYERS = 4;
const SHADOW_LAYER_SPREAD = 3;
const SHADOW_DROP = 3;
/** Horizontal room kept free around the centred title and artist, px. */
const TEXT_HORIZONTAL_MARGIN = 30;
/** Title's bottom edge and the artist's top edge, from the panel top, px. */
const TITLE_BOTTOM = 44;
const ARTIST_TOP = 48;
/** Gap between the play button and the previous / next buttons, px. */
const TRANSPORT_BUTTON_GAP = 6;
/** Elapsed / total time labels: inset from the panel's sides, and their top's distance from the panel bottom, px. */
const TIME_LABEL_INSET = 10;
const TIME_LABEL_BOTTOM_OFFSET = 26;
/** Panel scale the pop-in grows from and the pop-out shrinks to. */
const COLLAPSED_SCALE = 0.9;
/** Seek bar: hit area height, and the bar's thickness at rest and while hovered, px. */
const SEEK_BAR_HIT_HEIGHT = 14;
const SEEK_BAR_THICKNESS = 5;
const SEEK_BAR_HOVER_THICKNESS = 10;
/** Skip a seek bar redraw when the fill would move less than this, px. */
const SEEK_BAR_MIN_REDRAW_DISTANCE = 0.25;

/** Opacity of the black shade over the background art, top and bottom. */
const SHADE_TOP_ALPHA = 0.25;
const SHADE_BOTTOM_ALPHA = 0.75;

let shade: FillGradient | null = null;
/** Bottom-weighted darkening so the controls stay readable on any cover. */
function shadeGradient(): FillGradient {
    shade ??= new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
            { offset: 0, color: cssRgba(Colors.black, SHADE_TOP_ALPHA) },
            { offset: 1, color: cssRgba(Colors.black, SHADE_BOTTOM_ALPHA) },
        ],
        textureSpace: "local",
    });
    return shade;
}

/**
 * lazer's HoverableProgressBar: a thin bar along the panel's bottom that
 * thickens on hover; click or drag to seek (when the track allows it).
 */
class SeekBar extends UIComponent {
    private readonly g = new Graphics();
    private progress = 0;
    private thickness = SEEK_BAR_THICKNESS;
    private readonly thicknessProxy = { t: SEEK_BAR_THICKNESS };
    private dragging = false;
    seekable = false;
    onSeek: ((fraction: number) => void) | null = null;

    constructor() {
        super();
        this.addChild(this.g);
        this.makeInteractive({ sounds: false });
        this.on("pointerdown", this.onDown, this);
        this.resize(WIDTH, SEEK_BAR_HIT_HEIGHT);
    }

    set value(next: number) {
        if (this.dragging) return;
        const v = clamp(Number.isFinite(next) ? next : 0, 0, 1);
        if (Math.abs(v - this.progress) * this._w < SEEK_BAR_MIN_REDRAW_DISTANCE) return;
        this.progress = v;
        this.draw();
    }

    protected override onResize(): void {
        this.draw();
    }

    private draw(): void {
        const w = this._w,
            t = this.thickness,
            y = this._h - t;
        this.g.clear().rect(0, y, w, t).fill(KangaColors.border);
        if (this.progress > 0) this.g.rect(0, y, w * this.progress, t).fill(brandGradient("horizontal"));
    }

    private fractionAt(e: FederatedPointerEvent): number {
        return clamp(this.toLocal(e.global).x / this._w, 0, 1);
    }

    private onDown(e: FederatedPointerEvent): void {
        if (!this.seekable || e.button > 0) return;
        this.dragging = true;
        this.progress = this.fractionAt(e);
        this.draw();
        const move = (ev: FederatedPointerEvent) => {
            this.progress = this.fractionAt(ev);
            this.draw();
        };
        const up = () => {
            this.off("globalpointermove", move);
            this.off("pointerup", up);
            this.off("pointerupoutside", up);
            this.dragging = false;
            this.onSeek?.(this.progress);
        };
        this.on("globalpointermove", move);
        this.on("pointerup", up);
        this.on("pointerupoutside", up);
    }

    protected override onHoverChange(hovered: boolean): void {
        this.cursor = this.seekable ? "pointer" : "default";
        const proxy = this.thicknessProxy;
        tween(
            proxy,
            { t: hovered ? SEEK_BAR_HOVER_THICKNESS : SEEK_BAR_THICKNESS },
            {
                owner: this,
                duration: 200,
                onUpdate: () => {
                    this.thickness = proxy.t;
                    this.draw();
                },
            }
        );
    }
}

/**
 * osu!lazer's now playing overlay (music controller): a small player
 * under the toolbar's music button showing the current song over its
 * background, with previous / play-pause / next and a seekable progress
 * bar. Non-modal; F6 or the toolbar toggles it, Esc or a click elsewhere
 * closes it.
 */
export class NowPlayingOverlay extends Overlay {
    override readonly exclusive = false;
    protected override readonly modal = false;
    private readonly panel = new Container();
    private readonly shadow = new Graphics();
    private readonly bg = new Graphics();
    private readonly outline = new Graphics();
    private readonly title: Text;
    private readonly artist: Text;
    private readonly prev: IconButton;
    private readonly play: IconButton;
    private readonly next: IconButton;
    private readonly elapsed: BitmapText;
    private readonly total: BitmapText;
    private readonly bar = new SeekBar();
    private texture: Texture | null = null;
    /** Decoded by us (library backgrounds) and so ours to destroy. */
    private backgroundKey: ArtKey | null = null;
    private readonly backgroundRequest = new LatestRequest();
    private shownPlaying: boolean | null = null;
    private lastElapsed = -1;
    private lastTotal = -1;
    private outsideOff: (() => void) | null = null;

    constructor(game: Game) {
        super(game);
        this.title = label("", {
            size: 24,
            weight: "600",
            italic: true,
            color: KangaColors.foreground,
            shadow: true,
        });
        this.title.anchor.set(ANCHOR_CENTRE, 1);
        this.artist = label("", { size: 14, weight: "700", italic: true, color: KangaColors.muted, shadow: true });
        this.artist.anchor.set(ANCHOR_CENTRE, 0);
        this.prev = new IconButton("prev", { size: 36, iconSize: 16, circle: true });
        this.play = new IconButton("play", { size: 46, iconSize: 22, circle: true });
        this.next = new IconButton("next", { size: 36, iconSize: 16, circle: true });
        const text = strings().app.nowPlaying;
        this.prev.tooltip = text.previous;
        this.next.tooltip = text.next;
        this.elapsed = counterText("0:00", { size: 11, color: KangaColors.muted });
        this.total = counterText("0:00", { size: 11, color: KangaColors.muted });
        this.total.anchor.set(1, 0);
        this.panel.addChild(
            this.shadow,
            this.bg,
            this.outline,
            this.title,
            this.artist,
            this.prev,
            this.play,
            this.next,
            this.elapsed,
            this.total,
            this.bar
        );
        this.panel.eventMode = "static";
        this.panel.hitArea = new Rectangle(0, 0, WIDTH, HEIGHT);
        this.panel.pivot.set(WIDTH / 2, HEIGHT / 2);
        this.addChild(this.panel);
        this.layoutPanel();

        const music = game.music;
        this.prev.onActivate = () => void music.prev();
        this.next.onActivate = () => void music.next();
        this.play.onActivate = () => {
            if (music.current.value) music.togglePause();
            else void music.next();
        };
        this.bar.onSeek = (f) => {
            const d = music.duration;
            if (Number.isFinite(d) && d > 0) music.seek(f * d);
        };
        this.disposer.add(music.current.bind((n) => this.onTrack(n), true));

        this.state.bind((open) => {
            this.outsideOff?.();
            this.outsideOff = null;
            if (!open) return;
            this.loadBackground(music.current.value);
            this.outsideOff = onPointerDownOutside(
                game.app.canvas,
                () => [this.panel, game.toolbar.musicButton],
                () => this.hide()
            );
        });
    }

    private onTrack(nowPlaying: NowPlaying | null): void {
        const text = strings().app.nowPlaying;
        fitText(this.title, WIDTH - TEXT_HORIZONTAL_MARGIN, nowPlaying ? nowPlaying.title : text.nothingToPlay);
        fitText(this.artist, WIDTH - TEXT_HORIZONTAL_MARGIN, nowPlaying ? nowPlaying.artist : text.nothingToPlayHint);
        this.lastTotal = this.lastElapsed = -1;
        if (this.isOpen) this.loadBackground(nowPlaying);
    }

    private loadBackground(nowPlaying: NowPlaying | null): void {
        const source = !nowPlaying ? null : nowPlaying.kind === "library" ? nowPlaying.set : onlineArt(nowPlaying.sid);
        const key = source ? artKey(source) : null;
        if (key === this.backgroundKey) return;
        this.backgroundKey = key;
        const signal = this.backgroundRequest.start();
        if (!source) {
            this.setTexture(null);
            return;
        }
        // The shared cached texture: the info wedge shows the same one.
        cachedBeatmapArt(this.game, source, "panel").then(
            (texture) => {
                if (!signal.aborted && !this.destroyed) this.setTexture(texture);
            },
            () => {
                if (!signal.aborted && !this.destroyed) this.setTexture(null);
            }
        );
    }

    private setTexture(texture: Texture | null): void {
        this.texture = texture;
        this.drawBackground();
        this.bg.alpha = BACKGROUND_FADE_START_ALPHA;
        tween(this.bg, { alpha: 1 }, { duration: 400 });
    }

    private drawBackground(): void {
        const g = this.bg.clear();
        g.roundRect(0, 0, WIDTH, HEIGHT, RADIUS).fill(KangaColors.card);
        if (this.texture) fillCover(g, this.texture, 0, 0, WIDTH, HEIGHT, RADIUS, { color: Colors.gray9 });
        g.roundRect(0, 0, WIDTH, HEIGHT, RADIUS).fill(shadeGradient());
    }

    private layoutPanel(): void {
        const s = this.shadow.clear();
        for (let i = 1; i <= SHADOW_LAYERS; i++)
            s.roundRect(
                -i * SHADOW_LAYER_SPREAD,
                -i * SHADOW_LAYER_SPREAD + SHADOW_DROP,
                WIDTH + i * SHADOW_LAYER_SPREAD * 2,
                HEIGHT + i * SHADOW_LAYER_SPREAD * 2,
                RADIUS + i * SHADOW_LAYER_SPREAD
            ).fill({
                color: Colors.black,
                alpha: 0.06,
            });
        this.drawBackground();
        this.outline
            .clear()
            .roundRect(
                PANEL_BORDER_WIDTH / 2,
                PANEL_BORDER_WIDTH / 2,
                WIDTH - PANEL_BORDER_WIDTH,
                HEIGHT - PANEL_BORDER_WIDTH,
                RADIUS - PANEL_BORDER_WIDTH / 2
            )
            .stroke({ width: PANEL_BORDER_WIDTH, color: KangaColors.border });
        this.title.position.set(WIDTH / 2, TITLE_BOTTOM);
        this.artist.position.set(WIDTH / 2, ARTIST_TOP);
        const cy = 92;
        this.play.position.set(WIDTH / 2 - this.play.w / 2, cy - this.play.h / 2);
        this.prev.position.set(this.play.x - TRANSPORT_BUTTON_GAP - this.prev.w, cy - this.prev.h / 2);
        this.next.position.set(this.play.x + this.play.w + TRANSPORT_BUTTON_GAP, cy - this.next.h / 2);
        this.elapsed.position.set(TIME_LABEL_INSET, HEIGHT - TIME_LABEL_BOTTOM_OFFSET);
        this.total.position.set(WIDTH - TIME_LABEL_INSET, HEIGHT - TIME_LABEL_BOTTOM_OFFSET);
        this.bar.position.set(0, HEIGHT - this.bar.h);
    }

    override update(_dt: number): void {
        const music = this.game.music;
        const playing = music.isPlaying;
        if (playing !== this.shownPlaying) {
            this.shownPlaying = playing;
            this.play.setIcon(playing ? "pause" : "play");
            this.play.tooltip = playing ? "pause" : "play";
        }
        const library = this.game.music.current.value?.kind === "library";
        const pos = music.position,
            dur = music.duration;
        const known = Number.isFinite(dur) && dur > 0;
        this.bar.seekable = library && music.seekable && known;
        this.bar.value = known ? pos / dur : 0;
        const elapsedSeconds = Math.floor((known ? pos : 0) / MILLISECONDS_PER_SECOND),
            totalSeconds = known ? Math.floor(dur / MILLISECONDS_PER_SECOND) : 0;
        if (elapsedSeconds !== this.lastElapsed) {
            this.lastElapsed = elapsedSeconds;
            this.elapsed.text = formatTime(elapsedSeconds * MILLISECONDS_PER_SECOND);
        }
        if (totalSeconds !== this.lastTotal) {
            this.lastTotal = totalSeconds;
            this.total.text = formatTime(totalSeconds * MILLISECONDS_PER_SECOND);
        }
    }

    protected popIn(): void {
        this.relayout();
        this.alpha = 0;
        this.panel.scale.set(COLLAPSED_SCALE);
        tween(this, { alpha: 1 }, { duration: 400, ease: "OutQuint" });
        tween(this.panel, { scale: 1 }, { duration: 800, ease: "OutElastic" });
    }

    protected async popOut(): Promise<void> {
        tween(this.panel, { scale: COLLAPSED_SCALE }, { duration: 400, ease: "OutQuint" });
        await tween(this, { alpha: 0 }, { duration: 300, ease: "OutQuint" }).finished;
    }

    protected layout(w: number, _h: number): void {
        const top = this.game.toolbarOffset;
        const x = Math.max(MARGIN, w - WIDTH - MARGIN);
        this.panel.position.set(x + WIDTH / 2, top + MARGIN + HEIGHT / 2);
    }
}
