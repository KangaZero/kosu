import { type BitmapText, Container, type FederatedPointerEvent, Graphics, Rectangle } from "pixi.js";
import { Bindable, BindableNumber } from "@/core/Bindable";
import { formatTime } from "@/core/format";
import { clamp, damp } from "@/core/math";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import {
    formatReplaySpeed,
    REPLAY_SPEED_DEFAULT,
    REPLAY_SPEED_MAX,
    REPLAY_SPEED_MIN,
    REPLAY_SPEED_STEP,
    seekFraction,
    seekTimeAt,
} from "@/gameplay/replay/playbackSpeed";
import { strings } from "@/localisation";
import {
    SettingsToolboxGroup,
    stackedHeight,
    stackGroups,
    TOOLBOX_CONTENT_WIDTH,
    TOOLBOX_HEADER_HEIGHT,
    TOOLBOX_WIDTH,
} from "@/screens/play/SettingsToolboxGroup";
import type { GameSettings, HudVisibility } from "@/settings/Settings";
import { SETTING_SLIDERS } from "@/settings/settingSliders";
import { IconButton } from "@/ui/Button";
import { Checkbox } from "@/ui/Checkbox";
import { icon } from "@/ui/icons";
import { Slider } from "@/ui/Slider";
import { counterText } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiContext } from "@/ui/UIContext";

/** The open panel's gap from the screen's right edge (px). */
const PANEL_EDGE_MARGIN = 20;
/** The panel slides in when the pointer reaches this close to the right edge... */
const REVEAL_EDGE = 24;
/** ...and stays while the pointer is over it (or this close to it). */
const KEEP_MARGIN = 40;
const TAB_W = 26;
const TAB_H = 64;
/** The seek bar's height and its top within the transport block (px). */
const SEEK_BAR_HEIGHT = 18;
const SEEK_BAR_TOP = 16;
/** Progress changes smaller than this (0–1) skip the seek bar's redraw. */
const SEEK_REDRAW_THRESHOLD = 1e-4;
/** The seek bar's track thickness and playhead nub radius, hovered (or dragged) and at rest (px). */
const TRACK_HOVER_THICKNESS = 6;
const TRACK_THICKNESS = 4;
const NUB_HOVER_RADIUS = 7;
const NUB_RADIUS = 5;
/** The edge tab: icon size, extra width hanging off the screen edge, corner radius (px). */
const TAB_ICON_SIZE = 13;
const TAB_OVERHANG = 8;
const TAB_CORNER_RADIUS = 6;
/** The edge tab's outline width (px), drawn inside its edge. */
const TAB_BORDER_WIDTH = 1;
/** The edge tab's opacity (0–1) hovered and at rest. */
const TAB_HOVER_ALPHA = 0.95;
const TAB_ALPHA = 0.8;
/** Transport block: its height, the buttons' top, the gap between them, and the button sizes (px). */
const TRANSPORT_HEIGHT = 92;
const TRANSPORT_BUTTONS_TOP = 40;
const TRANSPORT_BUTTON_GAP = 16;
const PLAY_BUTTON_SIZE = 44;
const SEEK_BUTTON_SIZE = 36;
/** The close button's size and its gap from the panel's right edge (px). */
const CLOSE_BUTTON_SIZE = 24;
const CLOSE_BUTTON_RIGHT_MARGIN = 4;
/** The panel's top stays at least this far below the screen top and its bottom this far above the bottom (px). */
const PANEL_MIN_TOP = 90;
const PANEL_BOTTOM_MARGIN = 140;
/** The tab's top, this far below the panel's (px). */
const TAB_TOP_OFFSET = 8;
/** The panel draws while revealed past this (0–1); the tab draws until the panel is revealed this far. */
const MIN_VISIBLE_REVEAL = 0.01;
const TAB_HIDDEN_REVEAL = 0.99;
/** The pointer only keeps the panel open once it is revealed past this (0–1). */
const KEEP_OPEN_REVEAL = 0.5;
/** Reveal half-lives (ms): sliding in, and sliding out. */
const SHOW_HALF_LIFE = 50;
const HIDE_HALF_LIFE = 90;
/** The reveal snaps to its target once this close (0–1). */
const REVEAL_SNAP = 0.002;

/** What the panel shows each frame. */
export interface ReplayPlaybackState {
    time: number;
    /** The seekable range (song time). */
    start: number;
    end: number;
    paused: boolean;
    pointer: { x: number; y: number };
}

/**
 * lazer's song progress seek bar, in the playback group: the played part
 * filled, a nub at the playhead; click or drag to seek (the preview
 * follows the drag, the seek happens on release).
 */
class ReplaySeekBar extends UIComponent {
    private readonly g = new Graphics();
    private progress = 0;
    private dragging = false;
    onSeek: ((fraction: number) => void) | null = null;
    /** The fraction being dragged to (null when not dragging). */
    preview: number | null = null;

    constructor() {
        super();
        this.addChild(this.g);
        this.makeInteractive({ sounds: false });
        this.cursor = "pointer";
        this.on("pointerdown", this.onDown, this);
        this.resize(TOOLBOX_CONTENT_WIDTH, SEEK_BAR_HEIGHT);
    }

    set value(next: number) {
        if (this.dragging) return;
        const v = clamp(Number.isFinite(next) ? next : 0, 0, 1);
        if (Math.abs(v - this.progress) < SEEK_REDRAW_THRESHOLD) return;
        this.progress = v;
        this.draw();
    }

    protected override onResize(): void {
        this.draw();
    }

    protected override onHoverChange(): void {
        this.draw();
    }

    private draw(): void {
        const w = this._w,
            h = this._h;
        const t = this.hovered || this.dragging ? TRACK_HOVER_THICKNESS : TRACK_THICKNESS;
        const y = h / 2;
        const x = this.progress * w;
        this.g
            .clear()
            .roundRect(0, y - t / 2, w, t, t / 2)
            .fill(KangaColors.border)
            .roundRect(0, y - t / 2, Math.max(t, x), t, t / 2)
            .fill(KangaColors.strokeFrom)
            .circle(x, y, this.hovered || this.dragging ? NUB_HOVER_RADIUS : NUB_RADIUS)
            .fill(KangaColors.foreground);
    }

    private fractionAt(e: FederatedPointerEvent): number {
        return clamp(this.toLocal(e.global).x / Math.max(1, this._w), 0, 1);
    }

    private onDown(e: FederatedPointerEvent): void {
        if (e.button > 0) return;
        this.dragging = true;
        const move = (ev: FederatedPointerEvent) => {
            this.preview = this.fractionAt(ev);
            this.progress = this.preview;
            this.draw();
        };
        move(e);
        this.on("globalpointermove", move);
        const up = () => {
            this.off("globalpointermove", move);
            this.off("pointerup", up);
            this.off("pointerupoutside", up);
            const f = this.preview;
            this.dragging = false;
            this.preview = null;
            this.draw();
            if (f !== null) this.onSeek?.(f);
        };
        this.on("pointerup", up);
        this.on("pointerupoutside", up);
    }

    get isDragging(): boolean {
        return this.dragging;
    }
}

/** The tab on the right edge that opens the panel while it is hidden. */
class SettingsTab extends UIComponent {
    private readonly bg = new Graphics();
    private readonly glyph = icon("sliders", TAB_ICON_SIZE, KangaColors.foreground);

    constructor() {
        super();
        this.addChild(this.bg, this.glyph);
        this.makeInteractive({ sounds: "button" });
        this.resize(TAB_W + TAB_OVERHANG, TAB_H);
    }

    protected override onResize(w: number, h: number): void {
        this.bg
            .clear()
            .roundRect(0, 0, w, h, TAB_CORNER_RADIUS)
            .fill({ color: KangaColors.background, alpha: this.hovered ? TAB_HOVER_ALPHA : TAB_ALPHA })
            .stroke({ width: TAB_BORDER_WIDTH, color: KangaColors.border, alignment: 1 });
        this.glyph.position.set(TAB_W / 2 + 1, h / 2);
    }

    protected override onHoverChange(): void {
        this.relayout();
    }
}

/**
 * lazer's ReplayPlayer settings (PlayerSettingsOverlay with its Playback
 * group): a column of panels on the right edge with the seek bar, pause /
 * seek buttons and the playback speed, plus quick visibility toggles. It
 * slides in when the pointer reaches the right edge and stays while the
 * pointer is over it, or stays open when pinned (the tab, its close button
 * or the toggle key).
 */
export class ReplaySettingsOverlay extends UIComponent {
    /** The viewer's playback speed (lazer: 0.25x–2x, tempo only). */
    readonly speed = new BindableNumber(REPLAY_SPEED_DEFAULT, REPLAY_SPEED_MIN, REPLAY_SPEED_MAX, REPLAY_SPEED_STEP);
    /** Kept open regardless of the pointer. */
    readonly pinned = new Bindable(false);
    onTogglePause: (() => void) | null = null;
    onSeek: ((time: number) => void) | null = null;
    onSeekBy: ((delta: number) => void) | null = null;

    private readonly panel = new Container();
    private readonly groups: readonly SettingsToolboxGroup[];
    private readonly seekBar = new ReplaySeekBar();
    private readonly timeText: BitmapText;
    private readonly lengthText: BitmapText;
    private readonly back = new IconButton("anglesLeft", { size: SEEK_BUTTON_SIZE, circle: true });
    private readonly playPause = new IconButton("pause", { size: PLAY_BUTTON_SIZE, circle: true, iconSize: 20 });
    private readonly forward = new IconButton("anglesRight", { size: SEEK_BUTTON_SIZE, circle: true });
    private readonly closeButton = new IconButton("close", { size: CLOSE_BUTTON_SIZE, circle: true, iconSize: 12 });
    private readonly transport = new UIComponent();
    private readonly speedSlider: Slider;
    private readonly sliders: Slider[] = [];
    private readonly tab = new SettingsTab();
    private readonly hudShown = new Bindable(true);
    private reveal = 0;
    private panelH = 0;
    private range = { start: 0, end: 1 };
    private shownPaused: boolean | null = null;

    constructor(settings: GameSettings, seekStep: number, toggleHint: string) {
        super();
        this.timeText = counterText("0:00", { size: 12 });
        this.lengthText = counterText("0:00", { size: 12, color: KangaColors.muted });
        this.lengthText.anchor.set(1, 0);
        this.seekBar.onSeek = (f) => this.onSeek?.(seekTimeAt(f, this.range.start, this.range.end));
        const text = strings().player.replay;
        const seconds = Math.round(seekStep / MILLISECONDS_PER_SECOND);
        this.back.tooltip = text.seekBack(seconds);
        this.forward.tooltip = text.seekForward(seconds);
        this.playPause.tooltip = text.pauseResume;
        this.back.onActivate = () => this.onSeekBy?.(-seekStep);
        this.forward.onActivate = () => this.onSeekBy?.(seekStep);
        this.playPause.onActivate = () => this.onTogglePause?.();
        this.transport.addChild(this.back, this.playPause, this.forward, this.timeText, this.lengthText, this.seekBar);
        this.transport.resize(TOOLBOX_CONTENT_WIDTH, TRANSPORT_HEIGHT);
        this.layoutTransport();
        this.speedSlider = this.slider(text.playbackSpeed, this.speed, formatReplaySpeed);
        // "Show HUD" maps onto lazer's HUD visibility mode (off = Never).
        const hud = settings.hudVisibility;
        this.disposer.add(hud.bind((v) => (this.hudShown.value = v !== "never"), true));
        this.disposer.add(
            this.hudShown.bind((on) => {
                if (on !== (hud.value !== "never")) hud.value = (on ? "always" : "never") satisfies HudVisibility;
            })
        );
        const playbackGroup = new SettingsToolboxGroup(text.playback, [this.transport, this.speedSlider]);
        this.groups = [
            playbackGroup,
            new SettingsToolboxGroup(text.visibility, [
                new Checkbox(text.showHud, this.hudShown),
                new Checkbox(text.showLeaderboard, settings.gameplayLeaderboard),
                new Checkbox(text.cursorTrail, settings.cursorTrail),
                this.slider(
                    SETTING_SLIDERS.backgroundDim.caption(),
                    settings.backgroundDim,
                    SETTING_SLIDERS.backgroundDim.format
                ),
            ]),
        ];
        this.panel.addChild(...this.groups);
        this.closeButton.tooltip = text.hide(toggleHint);
        this.closeButton.onActivate = () => (this.pinned.value = false);
        // Inside the Playback group, so hovering it keeps the group's background lit.
        playbackGroup.addChild(this.closeButton);
        this.layoutPanel();

        // The tab on the right edge opens (pins) the panel.
        this.tab.tooltip = text.open(toggleHint);
        this.tab.onActivate = () => (this.pinned.value = true);

        this.addChild(this.tab, this.panel);
        this.eventMode = "passive";
        this.disposer.add(this.pinned.bind(() => (this.closeButton.visible = this.pinned.value), true));
    }

    private slider(caption: string, b: BindableNumber, format: (v: number) => string): Slider {
        const sl = new Slider(caption, b, { format });
        this.sliders.push(sl);
        return sl;
    }

    private layoutTransport(): void {
        const w = this.transport.w;
        this.timeText.position.set(0, 0);
        this.lengthText.position.set(w, 0);
        this.seekBar.resize(w, SEEK_BAR_HEIGHT);
        this.seekBar.position.set(0, SEEK_BAR_TOP);
        const playRadius = PLAY_BUTTON_SIZE / 2;
        const seekRadius = SEEK_BUTTON_SIZE / 2;
        const centreY = TRANSPORT_BUTTONS_TOP + playRadius;
        this.playPause.position.set(w / 2 - playRadius, centreY - playRadius);
        this.back.position.set(w / 2 - playRadius - TRANSPORT_BUTTON_GAP - SEEK_BUTTON_SIZE, centreY - seekRadius);
        this.forward.position.set(w / 2 + playRadius + TRANSPORT_BUTTON_GAP, centreY - seekRadius);
    }

    private layoutPanel(): void {
        stackGroups(this.groups, TOOLBOX_WIDTH);
        this.panelH = stackedHeight(this.groups);
        // In the Playback group's title band.
        this.closeButton.position.set(
            TOOLBOX_WIDTH - CLOSE_BUTTON_SIZE - CLOSE_BUTTON_RIGHT_MARGIN,
            (TOOLBOX_HEADER_HEIGHT - CLOSE_BUTTON_SIZE) / 2
        );
        this.panel.hitArea = new Rectangle(0, 0, TOOLBOX_WIDTH, this.panelH);
        this.panel.eventMode = "static";
    }

    /** Toggle the pinned state (the key binding). */
    toggle(): void {
        this.pinned.value = !this.pinned.value;
    }

    /** The panel is (at least partly) on screen. */
    get open(): boolean {
        return this.reveal > MIN_VISIBLE_REVEAL;
    }

    /** Something in the panel is being dragged (keep it shown). */
    private get busy(): boolean {
        return this.seekBar.isDragging || this.sliders.some((s) => s.pressed);
    }

    protected override onResize(): void {
        this.place();
    }

    private place(): void {
        const w = this._w,
            h = this._h;
        const top = clamp(
            h / 2 - this.panelH / 2,
            PANEL_MIN_TOP,
            Math.max(PANEL_MIN_TOP, h - this.panelH - PANEL_BOTTOM_MARGIN)
        );
        this.panel.position.set(w - (TOOLBOX_WIDTH + PANEL_EDGE_MARGIN) * this.reveal, top);
        this.panel.alpha = this.reveal;
        this.panel.visible = this.reveal > MIN_VISIBLE_REVEAL;
        this.tab.position.set(w - (TAB_W + 2) * (1 - this.reveal), top + TAB_TOP_OFFSET);
        this.tab.alpha = 1 - this.reveal;
        this.tab.visible = this.reveal < TAB_HIDDEN_REVEAL;
    }

    update(dt: number, s: ReplayPlaybackState): void {
        const p = s.pointer;
        const atEdge = p.x >= this._w - REVEAL_EDGE && p.x <= this._w + 1;
        const overPanel =
            this.reveal > KEEP_OPEN_REVEAL &&
            p.x >= this.panel.x - KEEP_MARGIN &&
            p.y >= this.panel.y - KEEP_MARGIN &&
            p.y <= this.panel.y + this.panelH + KEEP_MARGIN;
        const want = this.pinned.value || atEdge || overPanel || this.busy;
        const target = want ? 1 : 0;
        // Out quickly, back a little slower (lazer's 300 ms OutQuint-ish slide).
        this.reveal = damp(this.reveal, target, want ? SHOW_HALF_LIFE : HIDE_HALF_LIFE, dt);
        if (Math.abs(this.reveal - target) < REVEAL_SNAP) this.reveal = target;
        this.place();
        if (!this.panel.visible) return;
        this.range = { start: s.start, end: s.end };
        const preview = this.seekBar.preview;
        const time = preview !== null ? seekTimeAt(preview, s.start, s.end) : s.time;
        this.seekBar.value = seekFraction(s.time, s.start, s.end);
        this.timeText.text = formatTime(Math.max(0, time));
        this.lengthText.text = formatTime(Math.max(0, s.end));
        if (s.paused !== this.shownPaused) {
            this.shownPaused = s.paused;
            this.playPause.setIcon(s.paused ? "play" : "pause");
            this.playPause.tooltip = s.paused ? strings().player.replay.resume : strings().player.replay.pause;
        }
    }

    override destroy(): void {
        uiContext().tooltips.hide(this.tab);
        super.destroy({ children: true });
    }
}
