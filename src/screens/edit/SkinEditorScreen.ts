import { Container, type FederatedPointerEvent, Graphics, Sprite, type Text, type Texture } from "pixi.js";
import { Screen } from "@/app/Screen";
import { parseOsu } from "@/beatmap/parser";
import { buildPlayableBeatmap, PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH, playableOptions } from "@/beatmap/processing";
import type { PlayableBeatmap } from "@/beatmap/types";
import { Bindable, BindableNumber } from "@/core/Bindable";
import { lerpColor } from "@/core/color";
import { Debounced } from "@/core/Debounced";
import { formatMultiplier } from "@/core/format";
import { clamp } from "@/core/math";
import { HUDOverlay } from "@/gameplay/hud/HUDOverlay";
import {
    ANCHORS,
    type Anchor,
    type Area,
    anchorFactor,
    anchorLabel,
    componentInfo,
    elementBounds,
    elementCorners,
    HUD_COMPONENT_TYPES,
    type HudElementLayout,
    type HudLayout,
    MAX_SCALE,
    MIN_SCALE,
    movedBy,
    newElement,
    normaliseDegrees,
    type Point,
    parseLayout,
    quadContains,
    type Rect,
    scaledAbout,
    serialiseLayout,
    snapBox,
    withAnchor,
    withClosestAnchor,
    withOrigin,
} from "@/gameplay/hud/layout/HudLayout";
import { hudLayouts } from "@/gameplay/hud/layout/HudLayoutStore";
import { LayoutHistory, type LayoutSnapshot, snapshotKey } from "@/gameplay/hud/layout/LayoutHistory";
import type { LeaderboardSource } from "@/gameplay/hud/leaderboard";
import { NO_MODS, playbackRate, sortedMods } from "@/gameplay/mods";
import { playfieldFrame } from "@/gameplay/playfieldFrame";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { textureFromBlob } from "@/graphics/textures";
import { type Action, actionLabel } from "@/input/bindings";
import { strings } from "@/localisation";
import { PREVIEW_LEAD_IN_MS, PreviewSimulation } from "@/screens/edit/previewSimulation";
import { Box } from "@/ui/Box";
import { Button, IconButton } from "@/ui/Button";
import { brandGradient } from "@/ui/brandGradient";
import { Checkbox } from "@/ui/Checkbox";
import { Dropdown } from "@/ui/Dropdown";
import { type IconName, icon } from "@/ui/icons";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { Slider } from "@/ui/Slider";
import { fitText, label } from "@/ui/text";
import {
    Colors,
    HOVERED_CARD_COLOR,
    KangaColors,
    KangaMetrics,
    KangaStatusColors,
    Metrics,
    UiColors,
} from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const TOP = 56;
/** Corner radius of the faint playfield outline, in osu! pixels. */
const PLAYFIELD_OUTLINE_RADIUS = 6;
const LEFT_W = 260;
const RIGHT_W = 290;
const PAD = 14;
const HINT_H = 24;
const ROW_H = 30;
/** Screen pixels within which a dragged component snaps to the edges / centre. */
const SNAP_PX = 8;
const HANDLE = 9;
/** Property edits (sliders, nudges) become one undo step after this long without changes. */
const COMMIT_DELAY = 400;
const HISTORY_LIMIT = 100;
/** Background dim (0–1) while the editor is open… */
const EDITOR_BACKGROUND_DIM = 0.85;
/** …and how long the dim takes to fade in and back out (ms). */
const DIM_FADE_DURATION = 300;
/** Smallest scale the preview shrinks to on a cramped screen. */
const MIN_PREVIEW_SCALE = 0.1;
/** Gap between the bottom of the preview and the hint text under it (px). */
const HINT_GAP = 6;

/** Top bar: the title's and the subtitle's top (px). */
const TITLE_TOP = 8;
const SUBTITLE_TOP = 32;
/** Height of the top bar's buttons (px); the undo/redo icon buttons are this size square. */
const TOOLBAR_BUTTON_SIZE = 34;
/** Glyph size of the undo/redo icon buttons (px). */
const TOOLBAR_ICON_SIZE = 14;
/** Gap between the top bar's buttons (px). */
const TOOLBAR_BUTTON_GAP = 8;
/** Widths of the top bar's text buttons (px). */
const TOOLBAR_BUTTON_WIDTHS = { close: 80, save: 90, revert: 90, reset: 140 };
/** Opacity (0–1) of the undo/redo buttons while there is nothing to undo/redo. */
const DISABLED_ALPHA = 0.4;
/** Text inset from the panel padding (px): the top bar's title and subtitle, the list's headings and empty note. */
const TEXT_INSET = 4;

/** List rows: width before the panel sizes them, leading icon size and centre x, caption x after an icon (px). */
const ROW_DEFAULT_WIDTH = 200;
const ROW_ICON_SIZE = 11;
const ROW_ICON_CENTRE_X = 14;
const ROW_TEXT_X_AFTER_ICON = 28;
/** Space right of a row's buttons, and between its caption and its buttons (px). */
const ROW_RIGHT_PADDING = 4;
const CAPTION_BUTTON_GAP = 4;
/** How far (0–1) a selected row's card mixes toward the brand accent. */
const SELECTED_ROW_ACCENT = 0.22;
/** List row card at rest and selected (the selected one also gets the gradient rail); hovered is the theme's HOVERED_CARD_COLOR. */
const ROW_COLOUR = KangaColors.card;
const SELECTED_ROW_COLOUR = lerpColor(KangaColors.card, KangaColors.strokeMid, SELECTED_ROW_ACCENT);
/** Width of the border lines: the panels' edges facing the preview, and the undo/redo buttons' outline (px). */
const BORDER_WIDTH = 1;
/** Components list: a heading's top and the height it takes, the "no components" note's top and height (px). */
const LIST_HEADING_TOP = 6;
const LIST_HEADING_HEIGHT = 28;
const EMPTY_NOTE_TOP = 4;
const EMPTY_NOTE_HEIGHT = 28;

/** Settings panel: the help text's top, then the heights of the heading, component name and captions (px). */
const HELP_TEXT_TOP = 26;
const PROPS_HEADING_HEIGHT = 22;
const COMPONENT_NAME_HEIGHT = 26;
const CAPTION_HEIGHT = 20;
/** Gap between stacked settings, and between the two order buttons side by side (px). */
const PROPS_GAP = 8;
/** Heights of the settings controls (px). */
const DROPDOWN_HEIGHT = 34;
const SLIDER_HEIGHT = 48;
const CHECKBOX_HEIGHT = 32;
const ORDER_BUTTON_HEIGHT = 32;
const REMOVE_BUTTON_HEIGHT = 34;
/** The X and Y settings' range either side of the anchor (layout units), and their step. */
const POSITION_LIMIT = 1500;
const POSITION_STEP = 0.5;
/** The Scale setting's maximum (corner drags can go past it, up to MAX_SCALE) and its step. */
const SCALE_SETTING_MAX = 5;
const SCALE_STEP = 0.01;
/** Corner drags round the scale to hundredths: rounding steps per 1×. */
const SCALE_ROUNDING = 100;
/** The Rotation setting's range either side of upright (degrees). */
const ROTATION_LIMIT = 180;

/** Screen pixels a press must travel before it starts a drag. */
const DRAG_THRESHOLD_PX = 3;
/** Box corner indices, clockwise from the top left (the order elementCorners returns them in). */
const TOP_LEFT_CORNER = 0;
const TOP_RIGHT_CORNER = 1;
const BOTTOM_RIGHT_CORNER = 2;
const BOTTOM_LEFT_CORNER = 3;
const CORNER_COUNT = 4;
/** Selection overlay: radii of the origin dot and the anchor ring (screen px). */
const ORIGIN_DOT_RADIUS = 3.5;
const ANCHOR_RING_RADIUS = 5;

/** Anything that reports changes, whatever its value type (settings of several types in one list). */
interface ChangeSource {
    readonly changed: { add(listener: () => void): () => void };
}

/** Where the preview's HUD area sits and how big one layout unit is. */
interface EditorGeometry {
    area: Area;
    areaX: number;
    unit: number;
}
/** Snap guides, the selection outline, the anchor ring and its line to the origin. */
const GUIDE_COLOUR = KangaColors.strokeTo;
/** The selection's corner handles and the origin dot. */
const HANDLE_COLOUR = KangaColors.strokeFrom;

/** The editor's shortcuts, by key name (key names stay in code, see `onKeyDown`). */
const EDITOR_KEYS = {
    noSnap: "Shift",
    remove: "Del",
    undo: "Ctrl+Z",
    redo: "Ctrl+Y",
    save: "Ctrl+S",
    back: "Esc",
} as const;

/** Leaderboard rows for the preview (lazer's skin editor shows sample data too), named in the active language. */
function sampleScores(): LeaderboardSource[] {
    const samplePlayer = strings().skinEditor.samplePlayer;
    return [
        { player: samplePlayer("A"), score: 2_430_000, accuracy: 0.9871, maxCombo: 812, date: 0 },
        { player: samplePlayer("B"), score: 1_870_000, accuracy: 0.9652, maxCombo: 604, date: 0 },
        { player: samplePlayer("C"), score: 940_000, accuracy: 0.941, maxCombo: 377, date: 0 },
    ];
}

/** The stand-in beatmap: how many objects, the first one's time (ms), one per beat of this length (ms). */
const SAMPLE_OBJECT_COUNT = 150;
const SAMPLE_FIRST_OBJECT_TIME = 2000;
const SAMPLE_BEAT_LENGTH = 400;
/** Its objects step round an ellipse about the playfield centre: radii (osu! px) and step (radians). */
const SAMPLE_PATH_RADIUS_X = 150;
const SAMPLE_PATH_RADIUS_Y = 110;
const SAMPLE_ANGLE_STEP = 0.7;
/** The last of every this many objects is a slider… */
const SAMPLE_SLIDER_INTERVAL = 8;
/** …this long (osu! px), ending no further right than this x (osu! px). */
const SAMPLE_SLIDER_LENGTH = 90;
const SAMPLE_SLIDER_MAX_END_X = 500;

/** A stand-in beatmap when nothing is selected: a minute of circles and sliders. */
function sampleBeatmap(): PlayableBeatmap {
    const objects: string[] = [];
    for (let i = 0; i < SAMPLE_OBJECT_COUNT; i++) {
        const t = SAMPLE_FIRST_OBJECT_TIME + i * SAMPLE_BEAT_LENGTH;
        const x = Math.round(PLAYFIELD_WIDTH / 2 + SAMPLE_PATH_RADIUS_X * Math.cos(i * SAMPLE_ANGLE_STEP));
        const y = Math.round(PLAYFIELD_HEIGHT / 2 + SAMPLE_PATH_RADIUS_Y * Math.sin(i * SAMPLE_ANGLE_STEP));
        const sliderEndX = Math.min(SAMPLE_SLIDER_MAX_END_X, x + SAMPLE_SLIDER_LENGTH);
        objects.push(
            i % SAMPLE_SLIDER_INTERVAL === SAMPLE_SLIDER_INTERVAL - 1
                ? `${x},${y},${t},2,0,L|${sliderEndX}:${y},1,${SAMPLE_SLIDER_LENGTH}`
                : `${x},${y},${t},1,0,0:0:0:0:`
        );
    }
    const sampleLabels = strings().skinEditor.sampleBeatmap;
    const text = [
        "osu file format v14",
        "[General]",
        "AudioFilename: none.mp3",
        "Mode: 0",
        "[Metadata]",
        `Title:${sampleLabels.title}`,
        "Artist:kosu",
        "Creator:kosu",
        `Version:${sampleLabels.version}`,
        "[Difficulty]",
        "HPDrainRate:5",
        "CircleSize:4",
        "OverallDifficulty:8",
        "ApproachRate:9",
        "SliderMultiplier:1.4",
        "SliderTickRate:1",
        "[TimingPoints]",
        "0,400,4,2,0,60,1,0",
        "[HitObjects]",
        ...objects,
        "",
    ].join("\n");
    return buildPlayableBeatmap(parseOsu(text), NO_MODS);
}

/** One row of the editor's lists: a caption plus icon buttons on the right. */
class ListRow extends UIComponent {
    private readonly background = new Graphics();
    /** The selected row's brand-gradient rail; the card covers all but its left edge. */
    private readonly rail = new Graphics();
    private readonly text: Text;
    private readonly buttons: IconButton[] = [];
    private readonly caption: string;

    constructor(
        caption: string,
        opts: {
            selected?: boolean;
            dim?: boolean;
            leading?: IconName;
            tooltip?: string | undefined;
            icons?: { name: IconName; tooltip: string; onClick: () => void; active?: boolean }[];
        }
    ) {
        super();
        this.caption = caption;
        this.text = label(caption, {
            size: 14,
            weight: opts.selected ? "700" : "500",
            color: opts.dim ? KangaColors.muted : KangaColors.foreground,
        });
        this.text.anchor.set(0, ANCHOR_CENTRE);
        this.addChild(this.rail, this.background, this.text);
        if (opts.leading) {
            const lead = icon(opts.leading, ROW_ICON_SIZE, KangaColors.strokeFrom);
            lead.anchor.set(ANCHOR_CENTRE);
            lead.position.set(ROW_ICON_CENTRE_X, ROW_H / 2);
            this.addChild(lead);
            this.text.x = ROW_TEXT_X_AFTER_ICON;
        } else this.text.x = 10;
        for (const ic of opts.icons ?? []) {
            const b = new IconButton(ic.name, { size: 26, iconSize: 12 });
            b.tooltip = ic.tooltip;
            b.onActivate = ic.onClick;
            if (ic.active) b.active = true;
            this.buttons.push(b);
            this.addChild(b);
        }
        this.background.tint = opts.selected ? SELECTED_ROW_COLOUR : ROW_COLOUR;
        this.tooltip = opts.tooltip ?? null;
        this.makeInteractive();
        this.selected = !!opts.selected;
        this.resize(ROW_DEFAULT_WIDTH, ROW_H);
    }

    private selected = false;

    protected override onResize(w: number, h: number): void {
        // The rail sits under the card, which starts accentEdgeHeight in with the same rounding (no mask needed).
        const railWidth = this.selected ? KangaMetrics.accentEdgeHeight : 0;
        this.rail.clear();
        if (this.selected) this.rail.roundRect(0, 0, w, h, Metrics.cornerRadius).fill(brandGradient("vertical"));
        // Drawn white and tinted, so hovering never re-tessellates.
        this.background
            .clear()
            .roundRect(railWidth, 0, w - railWidth, h, Metrics.cornerRadius)
            .fill(Colors.white);
        this.text.y = h / 2;
        let x = w - ROW_RIGHT_PADDING;
        for (const button of this.buttons.toReversed()) {
            x -= button.w;
            button.position.set(x, (h - button.h) / 2);
        }
        fitText(this.text, x - this.text.x - CAPTION_BUTTON_GAP, this.caption);
    }

    protected override onHoverChange(hovered: boolean): void {
        if (!this.selected) this.background.tint = hovered ? HOVERED_CARD_COLOR : ROW_COLOUR;
    }
}

/** A titled section heading in the side panels. */
function heading(text: string): Text {
    return label(text.toUpperCase(), { size: 12, weight: "700", color: KangaColors.muted, letterSpacing: 1 });
}

/** An undo/redo button: its glyph on a bordered card, which fades with it while disabled. */
function toolbarIconButton(name: IconName): IconButton {
    const button = new IconButton(name, {
        size: TOOLBAR_BUTTON_SIZE,
        iconSize: TOOLBAR_ICON_SIZE,
        hoverColor: KangaColors.strokeMid,
    });
    const surface = new Box(
        {
            color: KangaColors.card,
            radius: Metrics.cornerRadius,
            border: { width: BORDER_WIDTH, color: KangaColors.border },
        },
        TOOLBAR_BUTTON_SIZE,
        TOOLBAR_BUTTON_SIZE
    );
    surface.eventMode = "none";
    button.addChildAt(surface, 0);
    return button;
}

interface DragBase {
    id: string;
    start: HudElementLayout;
    pointer: Point;
    moved: boolean;
}

type DragState =
    | (DragBase & { kind: "move" })
    | (DragBase & {
          kind: "scale";
          /** The box corner (component units) that stays put. */
          fixed: Point;
          /** That corner and the dragged one where the drag started (area px). */
          fixedArea: Point;
          handleArea: Point;
      });

/** Box corners run clockwise from the top left, so the opposite one is two steps on. */
const oppositeCorner = (i: number): number => (i + 2) % CORNER_COUNT;

/**
 * lazer's skin editor (SkinEditor / SkinEditorOverlay, Ctrl+Shift+S) for
 * the gameplay HUD: the HUD over a looping gameplay preview, scaled into
 * the middle of the screen, with the components list and toolbox on the
 * left and the selected component's settings on the right.
 *
 * Click a component to select it, drag it to move (snapping to the
 * screen edges and centre lines, Shift to move freely), drag a corner to
 * scale it about the opposite corner. Anchors follow lazer: "Closest"
 * re-anchors to the nearest edge or corner as it moves. Layouts are kept
 * per skin (see HudLayoutStore); the HUD in gameplay uses the saved one.
 */
export class SkinEditorScreen extends Screen {
    override readonly hideToolbar = true;
    /** Its preview plays as the current user. */
    override readonly userBusyReason = "editor";

    private readonly previewRoot = new Container();
    private readonly frame = new Graphics();
    private readonly frameMask = new Graphics();
    private readonly bgSprite = new Sprite();
    private readonly dim = new Graphics();
    private readonly playfieldOutline = new Graphics();
    private readonly overlay = new Graphics();
    private readonly hitLayer = new Graphics();
    private readonly topBar = new Container();
    private readonly topBg = new Graphics();
    private readonly title: Text;
    private readonly subtitle: Text;
    private readonly hint: Text;
    private readonly loadingText: Text;
    private readonly leftBg = new Graphics();
    private readonly rightBg = new Graphics();
    private readonly list = new ScrollContainer();
    private readonly props = new Container();
    private readonly undoButton = toolbarIconButton("undo");
    private readonly redoButton = toolbarIconButton("redo");
    private readonly resetButton: Button;
    private readonly revertButton: Button;
    private readonly saveButton: Button;
    private readonly closeButton: Button;

    private hud: HUDOverlay | null = null;
    private sim: PreviewSimulation | null = null;
    private beatmap: PlayableBeatmap | null = null;
    private ownedBg: Texture | null = null;
    private rate = 1;
    private skinId = "";
    /** What is shown and edited; a capture of the built-in layout while `builtIn`. */
    private working: HudLayout | null = null;
    /** The skin's built-in layout is in effect (nothing saved / reset to default). */
    private builtIn = true;
    private savedKey = snapshotKey({ builtIn: true });
    private readonly history = new LayoutHistory(HISTORY_LIMIT);
    private readonly pendingCommit = new Debounced(() => this.commit(), COMMIT_DELAY);
    private selectedId: string | null = null;
    private hoverId: string | null = null;
    private drag: DragState | null = null;
    private guides: { x: number[]; y: number[] } = { x: [], y: [] };
    private shift = false;
    private view = { x: 0, y: 0, k: 1 };
    private previousDim = 0.2;
    private exiting = false;
    private readonly offs: (() => void)[] = [];

    // Selected component's settings.
    private syncing = false;
    private readonly anchorB = new Bindable<Anchor | "closest">("closest");
    private readonly originB = new Bindable<Anchor>("Centre");
    private readonly xB = new BindableNumber(0, -POSITION_LIMIT, POSITION_LIMIT, POSITION_STEP);
    private readonly yB = new BindableNumber(0, -POSITION_LIMIT, POSITION_LIMIT, POSITION_STEP);
    private readonly scaleB = new BindableNumber(1, MIN_SCALE, SCALE_SETTING_MAX, SCALE_STEP);
    private readonly rotationB = new BindableNumber(0, -ROTATION_LIMIT, ROTATION_LIMIT, 1);
    private readonly visibleB = new Bindable(true);

    constructor() {
        super();
        const labels = strings().skinEditor;
        this.resetButton = new Button(labels.toolbar.reset, { color: KangaColors.strokeFrom, fontSize: 13 });
        this.revertButton = new Button(labels.toolbar.revert, { color: KangaColors.strokeFrom, fontSize: 13 });
        this.saveButton = new Button(labels.toolbar.save, { color: "brand", fontSize: 13, weight: "700" });
        this.closeButton = new Button(labels.toolbar.close, { color: KangaColors.border, fontSize: 13 });
        this.title = label(labels.title, { size: 18, weight: "700" });
        this.subtitle = label("", { size: 13, weight: "500", color: KangaColors.muted });
        this.hint = label("", { size: 12, weight: "500", color: KangaColors.muted });
        this.hint.anchor.set(ANCHOR_CENTRE, 0);
        this.loadingText = label(labels.loadingPreview, { size: 16, weight: "600", color: KangaColors.muted });
        this.loadingText.anchor.set(ANCHOR_CENTRE);
    }

    override load(): void {
        const g = this.game;
        this.previewRoot.addChild(this.frame, this.bgSprite, this.dim, this.playfieldOutline, this.frameMask);
        this.previewRoot.mask = this.frameMask;
        this.hitLayer.eventMode = "static";
        this.hitLayer.on("pointerdown", this.onDown, this);
        this.hitLayer.on("globalpointermove", this.onMove, this);
        this.hitLayer.on("pointerup", this.onUp, this);
        this.hitLayer.on("pointerupoutside", this.onUp, this);
        this.overlay.eventMode = "none";

        const labels = strings().skinEditor;
        this.undoButton.tooltip = labels.toolbar.undo(EDITOR_KEYS.undo);
        this.redoButton.tooltip = labels.toolbar.redo(EDITOR_KEYS.redo);
        this.undoButton.onActivate = () => this.undo();
        this.redoButton.onActivate = () => this.redo();
        this.resetButton.tooltip = labels.toolbar.resetTooltip;
        this.resetButton.onActivate = () => this.resetToDefault();
        this.revertButton.tooltip = labels.toolbar.revertTooltip;
        this.revertButton.onActivate = () => this.revert();
        this.saveButton.tooltip = labels.toolbar.saveTooltip(EDITOR_KEYS.save);
        this.saveButton.onActivate = () => this.save();
        this.closeButton.onActivate = () => this.requestExit();
        this.topBar.addChild(
            this.topBg,
            this.title,
            this.subtitle,
            this.undoButton,
            this.redoButton,
            this.resetButton,
            this.revertButton,
            this.saveButton,
            this.closeButton
        );
        this.addChild(
            this.previewRoot,
            this.hitLayer,
            this.overlay,
            this.leftBg,
            this.list,
            this.rightBg,
            this.props,
            this.topBar,
            this.hint,
            this.loadingText
        );
        this.eventMode = "passive";

        this.offs.push(
            this.anchorB.changed.add((anchor) =>
                this.editSelected(
                    (element, geometry, box) =>
                        anchor === "closest"
                            ? withClosestAnchor({ ...element, fixedAnchor: false }, box, geometry.area, geometry.unit)
                            : { ...withAnchor(element, anchor, geometry.area, geometry.unit), fixedAnchor: true },
                    "now"
                )
            ),
            this.originB.changed.add((origin) =>
                this.editSelected(
                    (element, geometry, box) => ({
                        ...withOrigin(element, origin, box, geometry.area, geometry.unit),
                        fixedAnchor: true,
                    }),
                    "now"
                )
            ),
            this.xB.changed.add((x) => this.editSelected((element) => ({ ...element, x }), "settled")),
            this.yB.changed.add((y) => this.editSelected((element) => ({ ...element, y }), "settled")),
            this.scaleB.changed.add((scale) => this.editSelected((element) => ({ ...element, scale }), "settled")),
            this.rotationB.changed.add((rotation) =>
                this.editSelected((element) => ({ ...element, rotation: normaliseDegrees(rotation) }), "settled")
            ),
            this.visibleB.changed.add((visible) => {
                if (this.editSelected((element) => ({ ...element, visible }), "now")) this.refreshList();
            })
        );
        // Settings that move the built-in layout: recapture it.
        const s = g.settings;
        const layoutSettings: readonly ChangeSource[] = [
            s.hudScale,
            s.progressBar,
            s.progressGraph,
            s.hudScore,
            s.keyOverlayStyle,
            s.hudAccuracy,
        ];
        for (const setting of layoutSettings) {
            this.offs.push(setting.changed.add(() => queueMicrotask(() => this.recaptureBuiltIn())));
        }
        this.offs.push(g.skins.current.changed.add(() => this.rebuild()));
        // The preview's dim follows Background dim live (settings can be opened over the editor).
        this.offs.push(s.backgroundDim.changed.add(() => this.relayout()));
        this.offs.push(g.skins.defaultChanged.add(() => this.rebuild()));
        const shiftKeys = (e: KeyboardEvent) => (this.shift = e.shiftKey);
        window.addEventListener("keydown", shiftKeys);
        window.addEventListener("keyup", shiftKeys);
        this.offs.push(
            () => window.removeEventListener("keydown", shiftKeys),
            () => window.removeEventListener("keyup", shiftKeys)
        );
        this.hint.text = labels.hint({ ...EDITOR_KEYS, toggle: actionLabel(g.input.bindings, "toggleSkinEditor") });
        void this.loadPreview();
    }

    override onEntering(previous: Screen | null): void {
        super.onEntering(previous);
        this.previousDim = this.game.background.dimLevel;
        this.game.background.setDim(EDITOR_BACKGROUND_DIM, DIM_FADE_DURATION);
    }

    override onExiting(next: Screen | null): number | false {
        this.game.background.setDim(this.previousDim, DIM_FADE_DURATION);
        return super.onExiting(next);
    }

    // ------------------------------------------------------------------
    // Preview
    // ------------------------------------------------------------------

    private async loadPreview(): Promise<void> {
        const g = this.game;
        const sel = g.selection.value;
        const mods = g.mods.value;
        const mechanics = g.settings.gameplayMechanics.value;
        let beatmap: PlayableBeatmap | null = null;
        if (sel) {
            try {
                const data = await g.library.loadBeatmap(sel.set.key, sel.diff.file);
                beatmap = buildPlayableBeatmap(data, mods, playableOptions(mechanics));
                if (!beatmap.hitObjects.length) beatmap = null;
            } catch (e) {
                console.warn("[skin editor] beatmap failed to load", e);
            }
            try {
                const blob = await g.library.getBackground(sel.set.key, sel.diff.file);
                const tex = blob ? await textureFromBlob(blob) : null;
                if (tex && !this.destroyed) {
                    this.ownedBg = tex;
                    this.bgSprite.texture = tex;
                } else if (tex) tex.destroy(true);
            } catch {
                /* the default background */
            }
        }
        if (this.destroyed) return;
        if (!this.ownedBg) this.bgSprite.texture = g.skin.defaultBackground;
        this.rate = beatmap ? playbackRate(mods) : 1;
        this.beatmap = beatmap ?? sampleBeatmap();
        this.loadingText.visible = false;
        this.rebuild();
    }

    /** (Re)build the preview HUD for the selected skin and load its saved layout. */
    private rebuild(): void {
        const g = this.game;
        if (!this.beatmap || this.destroyed) return;
        const beatmap = this.beatmap;
        const sel = g.selection.value;
        const mods = sel ? g.mods.value : NO_MODS;
        this.skinId = g.skins.currentInfo.value?.id ?? "";
        const saved = hudLayouts().get(this.skinId);
        this.hud?.destroy();
        const hud = new HUDOverlay(g.skins.chain(), beatmap, g.settings, {
            canFail: true,
            legacyLayout: g.skins.current.value !== null,
            playerName: g.profile.name.value,
            introStart: beatmap.startTime - PREVIEW_LEAD_IN_MS,
            layout: saved,
            mods,
            mechanics: g.settings.gameplayMechanics.value,
            beatmapInfo: sel
                ? {
                      artist: sel.set.artist,
                      title: sel.set.title,
                      version: sel.diff.version,
                      creator: sel.set.creator,
                      stars: sel.diff.stars,
                      mods: sortedMods(mods),
                  }
                : undefined,
            editor: true,
        });
        this.hud = hud;
        hud.setLeaderboardScores(sampleScores());
        this.previewRoot.addChildAt(hud, this.previewRoot.getChildIndex(this.frameMask));
        this.sim = new PreviewSimulation(beatmap);
        hud.layout(this._w, this._h);
        this.builtIn = !saved;
        this.working = saved ?? hud.captureLayout();
        this.savedKey = snapshotKey(this.snapshot());
        this.history.clear();
        this.selectedId = null;
        this.commit();
        this.refreshAll();
    }

    /** While the built-in layout is in effect, keep `working` matching what it draws. */
    private recaptureBuiltIn(): void {
        if (!this.hud || !this.builtIn || this.destroyed) return;
        this.hud.layout(this._w, this._h);
        this.working = this.hud.captureLayout();
        this.refreshProps();
    }

    // ------------------------------------------------------------------
    // State, history, saving
    // ------------------------------------------------------------------

    private snapshot(): LayoutSnapshot {
        return this.builtIn || !this.working
            ? { builtIn: true }
            : { builtIn: false, layout: serialiseLayout(this.working) };
    }

    private get dirty(): boolean {
        return snapshotKey(this.snapshot()) !== this.savedKey;
    }

    /** Push the working layout to the preview. */
    private applyWorking(): void {
        if (!this.hud || !this.working) return;
        this.hud.setLayout(this.builtIn ? null : this.working);
    }

    /** About to change the layout: from the built-in one, it becomes a saved-style layout first. */
    private customise(): void {
        this.builtIn = false;
    }

    /** Record the current layout as an undo step. */
    private commit(): void {
        this.pendingCommit.cancel();
        if (!this.working) return;
        this.history.record(this.snapshot());
        this.refreshTop();
    }

    private restore(snapshot: LayoutSnapshot): void {
        this.builtIn = snapshot.builtIn;
        if (snapshot.builtIn) {
            this.hud?.setLayout(null);
            this.recaptureBuiltIn();
        } else {
            this.working = parseLayout(snapshot.layout);
            this.applyWorking();
        }
        if (this.selectedId && !this.working?.elements.some((e) => e.id === this.selectedId)) this.selectedId = null;
        this.refreshAll();
    }

    private undo(): void {
        this.pendingCommit.flush();
        const snapshot = this.history.undo();
        if (snapshot) this.restore(snapshot);
    }

    private redo(): void {
        const snapshot = this.history.redo();
        if (snapshot) this.restore(snapshot);
    }

    private resetToDefault(): void {
        if (this.builtIn) return;
        this.builtIn = true;
        this.hud?.setLayout(null);
        this.recaptureBuiltIn();
        this.selectedId = null;
        this.commit();
        this.refreshAll();
    }

    private revert(): void {
        if (!this.dirty) return;
        const saved = hudLayouts().get(this.skinId);
        this.restore(saved ? { builtIn: false, layout: serialiseLayout(saved) } : { builtIn: true });
        this.commit();
    }

    private save(): void {
        this.pendingCommit.flush();
        hudLayouts().set(this.skinId, this.builtIn ? null : this.working);
        this.savedKey = snapshotKey(this.snapshot());
        const savedLabels = strings().skinEditor.saved;
        this.game.notifications.success(
            this.builtIn ? savedLabels.builtIn(this.skinName) : savedLabels.custom(this.skinName)
        );
        this.refreshTop();
    }

    private get skinName(): string {
        return this.game.skins.currentInfo.value?.name ?? strings().skinEditor.defaultSkinName;
    }

    private requestExit(): void {
        if (this.exiting) return;
        if (!this.dirty) {
            this.exiting = true;
            this.exit();
            return;
        }
        const dialogLabels = strings().skinEditor.unsavedDialog;
        void this.game.dialog
            .confirm({
                title: dialogLabels.title,
                text: dialogLabels.text(this.skinName),
                confirmText: dialogLabels.confirm,
                cancelText: dialogLabels.cancel,
                icon: "brush",
            })
            .then((ok) => {
                if (this.destroyed || this.exiting) return;
                if (ok) this.save();
                this.exiting = true;
                this.exit();
            });
    }

    // ------------------------------------------------------------------
    // Editing operations
    // ------------------------------------------------------------------

    private get geometry(): EditorGeometry | null {
        if (!this.hud) return null;
        const a = this.hud.area;
        return { area: { w: a.w, h: a.h }, areaX: a.x, unit: a.unit };
    }

    private entry(id: string | null): HudElementLayout | null {
        return (id && this.working?.elements.find((e) => e.id === id)) || null;
    }

    private boxOf(id: string): Rect | null {
        const c = this.hud?.components.find((e) => e.id === id);
        return c ? c.box() : null;
    }

    /** Replace one element of the working layout and show it. */
    private updateEntry(next: HudElementLayout): void {
        if (!this.working) return;
        this.customise();
        const i = this.working.elements.findIndex((e) => e.id === next.id);
        if (i < 0) return;
        this.working.elements[i] = next;
        this.applyWorking();
        this.refreshProps();
        this.refreshTop();
    }

    private select(id: string | null): void {
        if (id === this.selectedId) return;
        this.selectedId = id;
        this.refreshList();
        this.rebuildProps();
    }

    private addComponent(type: HudElementLayout["type"]): void {
        const g = this.geometry;
        if (!this.working || !g) return;
        this.customise();
        // On top, so it shows even over a full-screen scorebar frame ("Send to back" puts it behind).
        const el = newElement(type, this.working.elements);
        this.working.elements.push(el);
        this.applyWorking();
        this.selectedId = el.id;
        this.commit();
        this.refreshAll();
    }

    private removeComponent(id: string): void {
        if (!this.working) return;
        this.customise();
        this.working.elements = this.working.elements.filter((e) => e.id !== id);
        if (this.selectedId === id) this.selectedId = null;
        this.applyWorking();
        this.commit();
        this.refreshAll();
    }

    private toggleVisible(id: string): void {
        const el = this.entry(id);
        if (!el) return;
        this.updateEntry({ ...el, visible: !el.visible });
        this.commit();
        this.refreshList();
    }

    private reorder(id: string, toFront: boolean): void {
        if (!this.working) return;
        const elements = this.working.elements;
        const index = elements.findIndex((e) => e.id === id);
        const element = elements[index];
        if (!element) return;
        this.customise();
        elements.splice(index, 1);
        if (toFront) elements.push(element);
        else elements.unshift(element);
        this.applyWorking();
        this.commit();
        this.refreshList();
    }

    private nudge(dx: number, dy: number): void {
        const el = this.entry(this.selectedId);
        const g = this.geometry;
        if (!el || !g) return;
        this.updateEntry({ ...el, x: el.x + dx, y: el.y + dy });
        this.pendingCommit.schedule();
    }

    /**
     * Apply `change` to the selected component (not while the controls are
     * being filled from it), then record an undo step now or once edits
     * settle. Returns whether anything was applied.
     */
    private editSelected(
        change: (element: HudElementLayout, geometry: EditorGeometry, box: Rect) => HudElementLayout,
        undoStep: "now" | "settled"
    ): boolean {
        if (this.syncing) return false;
        const element = this.entry(this.selectedId);
        const geometry = this.geometry;
        const box = element ? this.boxOf(element.id) : null;
        if (!element || !geometry || !box) return false;
        this.updateEntry(change(element, geometry, box));
        if (undoStep === "now") this.commit();
        else this.pendingCommit.schedule();
        return true;
    }

    // ------------------------------------------------------------------
    // Pointer
    // ------------------------------------------------------------------

    private screenToArea(p: Point): Point {
        const g = this.geometry;
        const areaX = g ? g.areaX : 0;
        return { x: (p.x - this.view.x) / this.view.k - areaX, y: (p.y - this.view.y) / this.view.k };
    }

    private areaToScreen(p: Point): Point {
        const g = this.geometry;
        const areaX = g ? g.areaX : 0;
        return { x: this.view.x + (p.x + areaX) * this.view.k, y: this.view.y + p.y * this.view.k };
    }

    private cornersOf(el: HudElementLayout): Point[] | null {
        const g = this.geometry;
        const box = this.boxOf(el.id);
        if (!g || !box) return null;
        return elementCorners(el, box, g.area, g.unit);
    }

    /** The topmost component under an area point. */
    private pick(p: Point): string | null {
        for (const element of (this.working?.elements ?? []).toReversed()) {
            const corners = this.cornersOf(element);
            if (corners && quadContains(corners, p)) return element.id;
        }
        return null;
    }

    /** A scale handle of the selected component under a screen point (corner index). */
    private pickHandle(screen: Point): number {
        const el = this.entry(this.selectedId);
        const q = el ? this.cornersOf(el) : null;
        if (!q) return -1;
        for (const [index, corner] of q.entries()) {
            const onScreen = this.areaToScreen(corner);
            if (Math.abs(onScreen.x - screen.x) <= HANDLE && Math.abs(onScreen.y - screen.y) <= HANDLE) return index;
        }
        return -1;
    }

    private onDown(e: FederatedPointerEvent): void {
        if (e.button !== 0 || !this.working) return;
        const screen = this.toLocal(e.global);
        const p = this.screenToArea(screen);
        const handle = this.pickHandle(screen);
        const sel = this.entry(this.selectedId);
        if (handle >= 0 && sel) {
            const box = this.boxOf(sel.id);
            const q = this.cornersOf(sel);
            const opposite = oppositeCorner(handle);
            const fixedArea = q?.[opposite];
            const handleArea = q?.[handle];
            // A picked handle always has a box and four corners: this only narrows the types.
            if (!box || !fixedArea || !handleArea) return;
            const corner = (i: number): Point => ({
                x: i === TOP_LEFT_CORNER || i === BOTTOM_LEFT_CORNER ? box.x : box.x + box.w,
                y: i < 2 ? box.y : box.y + box.h,
            });
            this.drag = {
                kind: "scale",
                id: sel.id,
                start: { ...sel },
                pointer: p,
                fixed: corner(opposite),
                fixedArea,
                handleArea,
                moved: false,
            };
            return;
        }
        const id = this.pick(p);
        this.select(id);
        const el = this.entry(id);
        if (el) this.drag = { kind: "move", id: el.id, start: { ...el }, pointer: p, moved: false };
    }

    private onMove(e: FederatedPointerEvent): void {
        const screen = this.toLocal(e.global);
        const p = this.screenToArea(screen);
        const d = this.drag;
        const g = this.geometry;
        if (!d) {
            if (!this.working) return;
            const inside =
                screen.x >= this.view.x &&
                screen.y >= this.view.y &&
                screen.x <= this.view.x + this._w * this.view.k &&
                screen.y <= this.view.y + this._h * this.view.k;
            const handle = inside ? this.pickHandle(screen) : -1;
            this.hoverId = inside ? this.pick(p) : null;
            this.hitLayer.cursor =
                handle === TOP_LEFT_CORNER || handle === BOTTOM_RIGHT_CORNER
                    ? "nwse-resize"
                    : handle === TOP_RIGHT_CORNER || handle === BOTTOM_LEFT_CORNER
                      ? "nesw-resize"
                      : this.hoverId
                        ? "move"
                        : "default";
            return;
        }
        const box = this.boxOf(d.id);
        if (!g || !box) return;
        const dx = p.x - d.pointer.x,
            dy = p.y - d.pointer.y;
        if (!d.moved && Math.hypot(dx, dy) * this.view.k < DRAG_THRESHOLD_PX) return;
        d.moved = true;
        let next: HudElementLayout;
        this.guides = { x: [], y: [] };
        if (d.kind === "move") {
            next = movedBy(d.start, dx, dy, g.unit);
            if (!this.shift) {
                const snap = snapBox(elementBounds(next, box, g.area, g.unit), g.area, SNAP_PX / this.view.k);
                next = movedBy(next, snap.dx, snap.dy, g.unit);
                this.guides = { x: snap.guidesX, y: snap.guidesY };
            }
        } else {
            const f = d.fixedArea,
                h0 = d.handleArea;
            const diag = { x: h0.x - f.x, y: h0.y - f.y };
            const len2 = diag.x * diag.x + diag.y * diag.y;
            const ratio = len2 > 0 ? ((p.x - f.x) * diag.x + (p.y - f.y) * diag.y) / len2 : 1;
            const scale = clamp(
                Math.round(d.start.scale * ratio * SCALE_ROUNDING) / SCALE_ROUNDING,
                MIN_SCALE,
                MAX_SCALE
            );
            next = scaledAbout(d.start, scale, d.fixed, box, g.area, g.unit);
        }
        next = withClosestAnchor(next, box, g.area, g.unit);
        this.updateEntry(next);
    }

    private onUp(): void {
        const d = this.drag;
        this.drag = null;
        this.guides = { x: [], y: [] };
        if (d?.moved) this.commit();
    }

    // ------------------------------------------------------------------
    // Keys
    // ------------------------------------------------------------------

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        const ctrl = e.ctrlKey || e.metaKey;
        if (this.game.input.matches(e, "toggleSkinEditor")) {
            this.requestExit();
            return true;
        }
        if (ctrl && e.code === "KeyZ") {
            if (e.shiftKey) this.redo();
            else this.undo();
            return true;
        }
        if (ctrl && e.code === "KeyY") {
            this.redo();
            return true;
        }
        if (ctrl && e.code === "KeyS") {
            this.save();
            return true;
        }
        if ((e.code === "Delete" || e.code === "Backspace") && this.selectedId) {
            this.removeComponent(this.selectedId);
            return true;
        }
        const step = e.shiftKey ? 10 : 1;
        const arrows: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step],
        };
        const arrow = arrows[e.code];
        if (arrow && this.selectedId && !ctrl) {
            this.nudge(...arrow);
            return true;
        }
        if (action === "back") {
            if (this.selectedId) this.select(null);
            else this.requestExit();
            return true;
        }
        return false;
    }

    // ------------------------------------------------------------------
    // Panels
    // ------------------------------------------------------------------

    private refreshAll(): void {
        this.refreshTop();
        this.refreshList();
        this.rebuildProps();
    }

    private refreshTop(): void {
        const dirty = this.dirty;
        this.subtitle.text = strings().skinEditor.subtitle(this.skinName, this.builtIn, dirty);
        this.undoButton.enabled = this.history.canUndo;
        this.redoButton.enabled = this.history.canRedo;
        this.undoButton.alpha = this.undoButton.enabled ? 1 : DISABLED_ALPHA;
        this.redoButton.alpha = this.redoButton.enabled ? 1 : DISABLED_ALPHA;
        this.saveButton.enabled = dirty;
        this.revertButton.enabled = dirty;
        this.resetButton.enabled = !this.builtIn;
    }

    private refreshList(): void {
        const c = this.list.content;
        for (const child of c.removeChildren()) child.destroy({ children: true });
        const w = LEFT_W - PAD * 2;
        let y = 0;
        const head = (text: string) => {
            const t = heading(text);
            t.position.set(TEXT_INSET, y + LIST_HEADING_TOP);
            c.addChild(t);
            y += LIST_HEADING_HEIGHT;
        };
        const labels = strings().skinEditor.list;
        head(labels.components);
        const elements = this.working?.elements ?? [];
        for (const el of elements.toReversed()) {
            const comp = this.hud?.components.find((x) => x.id === el.id);
            const hiddenBySettings = !!comp && !comp.allowed();
            const componentName = componentInfo(el.type).name;
            const copyNumber = el.id.split("-").pop();
            const name =
                el.id !== el.type && copyNumber !== undefined
                    ? labels.numbered(componentName, copyNumber)
                    : componentName;
            const row = new ListRow(name, {
                selected: el.id === this.selectedId,
                dim: !el.visible || hiddenBySettings,
                tooltip: hiddenBySettings ? labels.hiddenBySettings : undefined,
                icons: [
                    {
                        name: el.visible ? "eye" : "eyeSlash",
                        tooltip: el.visible ? labels.hide : labels.show,
                        onClick: () => this.toggleVisible(el.id),
                    },
                    { name: "trash", tooltip: labels.remove, onClick: () => this.removeComponent(el.id) },
                ],
            });
            row.onActivate = () => this.select(el.id);
            row.resize(w, ROW_H);
            row.position.set(0, y);
            c.addChild(row);
            y += ROW_H + 2;
        }
        if (!elements.length) {
            const empty = label(labels.empty, { size: 13, color: KangaColors.muted });
            empty.position.set(TEXT_INSET, y + EMPTY_NOTE_TOP);
            c.addChild(empty);
            y += EMPTY_NOTE_HEIGHT;
        }
        y += 10;
        head(labels.addComponent);
        for (const info of HUD_COMPONENT_TYPES.map(componentInfo)) {
            const row = new ListRow(info.name, { leading: "plus", tooltip: info.description });
            row.onActivate = () => this.addComponent(info.type);
            row.resize(w, ROW_H);
            row.position.set(0, y);
            c.addChild(row);
            y += ROW_H + 2;
        }
        this.list.contentHeight = y + 10;
    }

    /** Build the settings of the selected component (or the help text). */
    private rebuildProps(): void {
        for (const child of this.props.removeChildren()) child.destroy({ children: true });
        const w = RIGHT_W - PAD * 2;
        let y = 0;
        const el = this.entry(this.selectedId);
        const labels = strings().skinEditor.properties;
        if (!el) {
            const title = heading(labels.selectedComponent);
            this.props.addChild(title);
            const help = label(labels.help, {
                size: 13,
                weight: "500",
                color: KangaColors.foreground,
                wrap: w,
                lineHeight: 18,
            });
            help.y = HELP_TEXT_TOP;
            this.props.addChild(help);
            return;
        }
        const info = componentInfo(el.type);
        const head = heading(labels.selectedComponent);
        this.props.addChild(head);
        y += PROPS_HEADING_HEIGHT;
        const name = label(info.name, { size: 17, weight: "700" });
        name.y = y;
        this.props.addChild(name);
        y += COMPONENT_NAME_HEIGHT;
        const desc = label(info.description, {
            size: 12,
            weight: "500",
            color: KangaColors.muted,
            wrap: w,
            lineHeight: 16,
        });
        desc.y = y;
        this.props.addChild(desc);
        y += desc.height + PROPS_GAP;
        const comp = this.hud?.components.find((x) => x.id === el.id);
        if (comp && !comp.allowed()) {
            const note = label(labels.hiddenBySettings, {
                size: 12,
                weight: "600",
                color: KangaStatusColors.warning,
                wrap: w,
            });
            note.y = y;
            this.props.addChild(note);
            y += note.height + PROPS_GAP;
        }
        const add = (c: UIComponent, h: number, caption?: string) => {
            if (caption) {
                const t = label(caption, { size: 13, weight: "600", color: KangaColors.muted });
                t.y = y;
                this.props.addChild(t);
                y += CAPTION_HEIGHT;
            }
            c.resize(w, h);
            c.y = y;
            this.props.addChild(c);
            y += h + PROPS_GAP;
        };
        add(
            new Dropdown<Anchor | "closest">(
                [
                    { value: "closest", label: labels.closest },
                    ...ANCHORS.map((anchor) => ({ value: anchor, label: anchorLabel(anchor) })),
                ],
                this.anchorB
            ),
            DROPDOWN_HEIGHT,
            labels.anchor
        );
        add(
            new Dropdown<Anchor>(
                ANCHORS.map((anchor) => ({ value: anchor, label: anchorLabel(anchor) })),
                this.originB
            ),
            DROPDOWN_HEIGHT,
            labels.origin
        );
        add(new Slider("X", this.xB, { format: (v) => v.toFixed(1), keyStep: 1 }), SLIDER_HEIGHT);
        add(new Slider("Y", this.yB, { format: (v) => v.toFixed(1), keyStep: 1 }), SLIDER_HEIGHT);
        add(new Slider(labels.scale, this.scaleB, { format: formatMultiplier, keyStep: SCALE_STEP }), SLIDER_HEIGHT);
        add(
            new Slider(labels.rotation, this.rotationB, { format: (degrees) => `${degrees.toFixed(0)}°`, keyStep: 1 }),
            SLIDER_HEIGHT
        );
        add(new Checkbox(labels.visible, this.visibleB), CHECKBOX_HEIGHT);
        const half = (w - PROPS_GAP) / 2;
        const front = new Button(labels.bringToFront, { color: KangaColors.strokeFrom, fontSize: 12 });
        front.onActivate = () => this.reorder(el.id, true);
        front.resize(half, ORDER_BUTTON_HEIGHT).position.set(0, y);
        const back = new Button(labels.sendToBack, { color: KangaColors.strokeFrom, fontSize: 12 });
        back.onActivate = () => this.reorder(el.id, false);
        back.resize(half, ORDER_BUTTON_HEIGHT).position.set(half + PROPS_GAP, y);
        this.props.addChild(front, back);
        y += ORDER_BUTTON_HEIGHT + PROPS_GAP;
        const remove = new Button(labels.removeComponent, { color: UiColors.danger, fontSize: 13, icon: "trash" });
        remove.onActivate = () => this.removeComponent(el.id);
        remove.resize(w, REMOVE_BUTTON_HEIGHT).position.set(0, y);
        this.props.addChild(remove);
        this.refreshProps();
    }

    /** Copy the selected component's values into its settings controls. */
    private refreshProps(): void {
        const el = this.entry(this.selectedId);
        if (!el) return;
        this.syncing = true;
        try {
            this.anchorB.value = el.fixedAnchor ? el.anchor : "closest";
            this.originB.value = el.origin;
            this.xB.value = el.x;
            this.yB.value = el.y;
            this.scaleB.value = Math.min(this.scaleB.max, el.scale);
            this.rotationB.value = el.rotation;
            this.visibleB.value = el.visible;
        } finally {
            this.syncing = false;
        }
    }

    // ------------------------------------------------------------------
    // Layout and drawing
    // ------------------------------------------------------------------

    protected override onResize(w: number, h: number): void {
        const aw = w - LEFT_W - RIGHT_W - PAD * 2;
        const ah = h - TOP - PAD * 2 - HINT_H;
        const k = Math.max(MIN_PREVIEW_SCALE, Math.min(aw / w, ah / h));
        const x = LEFT_W + PAD + (aw - w * k) / 2;
        const y = TOP + PAD + (ah - h * k) / 2;
        this.view = { x, y, k };
        this.previewRoot.position.set(x, y);
        this.previewRoot.scale.set(k);
        this.frame.clear().rect(0, 0, w, h).fill(Colors.black);
        this.frameMask.clear().rect(0, 0, w, h).fill(Colors.white);
        const texture = this.bgSprite.texture;
        if (texture.width > 1) {
            const coverScale = Math.max(w / texture.width, h / texture.height);
            this.bgSprite.scale.set(coverScale);
            this.bgSprite.position.set((w - texture.width * coverScale) / 2, (h - texture.height * coverScale) / 2);
        }
        this.dim.clear().rect(0, 0, w, h).fill({ color: Colors.black, alpha: this.game.settings.backgroundDim.value });
        // osu!'s 512×384 playfield in its 640×480 frame (as in gameplay), faintly.
        const frame = playfieldFrame(w, h);
        this.playfieldOutline
            .clear()
            .roundRect(
                frame.x,
                frame.y,
                PLAYFIELD_WIDTH * frame.scale,
                PLAYFIELD_HEIGHT * frame.scale,
                PLAYFIELD_OUTLINE_RADIUS * frame.scale
            )
            .stroke({ width: 2 / k, color: Colors.white, alpha: 0.12 });
        this.hitLayer
            .clear()
            .rect(x, y, w * k, h * k)
            .fill({ color: Colors.black, alpha: 0.001 });
        this.hitLayer.hitArea = null;
        this.loadingText.position.set(x + (w * k) / 2, y + (h * k) / 2);
        this.hint.position.set(x + (w * k) / 2, y + h * k + HINT_GAP);
        // Top bar.
        this.topBg
            .clear()
            .rect(0, 0, w, TOP)
            .fill(KangaColors.background)
            .rect(0, TOP - BORDER_WIDTH, w, BORDER_WIDTH)
            .fill(KangaColors.border);
        this.title.position.set(PAD + TEXT_INSET, TITLE_TOP);
        this.subtitle.position.set(PAD + TEXT_INSET, SUBTITLE_TOP);
        let bx = w - PAD;
        const place = (c: UIComponent, bw: number) => {
            c.resize(bw, TOOLBAR_BUTTON_SIZE);
            bx -= bw;
            c.position.set(bx, (TOP - TOOLBAR_BUTTON_SIZE) / 2);
            bx -= TOOLBAR_BUTTON_GAP;
        };
        place(this.closeButton, TOOLBAR_BUTTON_WIDTHS.close);
        place(this.saveButton, TOOLBAR_BUTTON_WIDTHS.save);
        place(this.revertButton, TOOLBAR_BUTTON_WIDTHS.revert);
        place(this.resetButton, TOOLBAR_BUTTON_WIDTHS.reset);
        place(this.redoButton, TOOLBAR_BUTTON_SIZE);
        place(this.undoButton, TOOLBAR_BUTTON_SIZE);
        // Side panels.
        this.leftBg
            .clear()
            .rect(0, TOP, LEFT_W, h - TOP)
            .fill(KangaColors.background)
            .rect(LEFT_W - BORDER_WIDTH, TOP, BORDER_WIDTH, h - TOP)
            .fill(KangaColors.border);
        this.rightBg
            .clear()
            .rect(w - RIGHT_W, TOP, RIGHT_W, h - TOP)
            .fill(KangaColors.background)
            .rect(w - RIGHT_W, TOP, BORDER_WIDTH, h - TOP)
            .fill(KangaColors.border);
        this.list.position.set(PAD, TOP + PAD);
        this.list.resize(LEFT_W - PAD * 2, h - TOP - PAD * 2);
        this.props.position.set(w - RIGHT_W + PAD, TOP + PAD);
        if (this.hud) {
            this.hud.layout(w, h);
            if (this.builtIn) this.recaptureBuiltIn();
        }
    }

    override update(dt: number): void {
        const hud = this.hud;
        const sim = this.sim;
        if (!hud || !sim) return;
        const ev = sim.advance(dt);
        for (const e of ev.hits) hud.onHit(e);
        for (let i = 0; i < ev.judgements; i++) hud.onJudgement();
        hud.update(dt, sim.state(this.rate));
        this.drawOverlay();
    }

    /** Selection box and handles, hover outline, snap guides (screen space, constant size). */
    private drawOverlay(): void {
        const graphics = this.overlay.clear();
        const geometry = this.geometry;
        if (!geometry || !this.working) return;
        const screenPolygon = (corners: Point[]) =>
            corners.flatMap((corner) => {
                const onScreen = this.areaToScreen(corner);
                return [onScreen.x, onScreen.y];
            });
        const hovered = this.hoverId !== this.selectedId ? this.entry(this.hoverId) : null;
        if (hovered && !this.drag) {
            const corners = this.cornersOf(hovered);
            if (corners) graphics.poly(screenPolygon(corners)).stroke({ width: 1, color: Colors.white, alpha: 0.5 });
        }
        const selected = this.entry(this.selectedId);
        if (selected) {
            const corners = this.cornersOf(selected);
            if (corners) {
                const outline = screenPolygon(corners);
                graphics
                    .poly(outline)
                    .fill({ color: GUIDE_COLOUR, alpha: 0.08 })
                    .poly(outline)
                    .stroke({ width: 2, color: GUIDE_COLOUR });
                for (const corner of corners) {
                    const onScreen = this.areaToScreen(corner);
                    graphics.rect(onScreen.x - HANDLE / 2, onScreen.y - HANDLE / 2, HANDLE, HANDLE).fill(HANDLE_COLOUR);
                }
                // The anchor point, and a line to the origin.
                const factor = anchorFactor(selected.anchor);
                const anchorPoint = this.areaToScreen({
                    x: geometry.area.w * factor.x,
                    y: geometry.area.h * factor.y,
                });
                const originPoint = this.areaToScreen({
                    x: selected.x * geometry.unit + geometry.area.w * factor.x,
                    y: selected.y * geometry.unit + geometry.area.h * factor.y,
                });
                graphics
                    .moveTo(anchorPoint.x, anchorPoint.y)
                    .lineTo(originPoint.x, originPoint.y)
                    .stroke({ width: 1, color: GUIDE_COLOUR, alpha: 0.7 });
                graphics.circle(originPoint.x, originPoint.y, ORIGIN_DOT_RADIUS).fill(HANDLE_COLOUR);
                graphics
                    .circle(anchorPoint.x, anchorPoint.y, ANCHOR_RING_RADIUS)
                    .stroke({ width: 2, color: GUIDE_COLOUR });
            }
        }
        const top = this.areaToScreen({ x: 0, y: 0 });
        const bottom = this.areaToScreen({ x: geometry.area.w, y: geometry.area.h });
        for (const x of this.guides.x) {
            const onScreen = this.areaToScreen({ x, y: 0 });
            graphics
                .moveTo(onScreen.x, top.y)
                .lineTo(onScreen.x, bottom.y)
                .stroke({ width: 1, color: GUIDE_COLOUR, alpha: 0.9 });
        }
        for (const y of this.guides.y) {
            const onScreen = this.areaToScreen({ x: 0, y });
            graphics
                .moveTo(top.x, onScreen.y)
                .lineTo(bottom.x, onScreen.y)
                .stroke({ width: 1, color: GUIDE_COLOUR, alpha: 0.9 });
        }
        // The legacy layout's 16:9 area on wider screens.
        if (geometry.areaX > 0)
            graphics.rect(top.x, top.y, bottom.x - top.x, bottom.y - top.y).stroke({
                width: 1,
                color: Colors.white,
                alpha: 0.15,
            });
    }

    override destroy(options?: Parameters<Container["destroy"]>[0]): void {
        this.pendingCommit.cancel();
        for (const off of this.offs) off();
        this.hud?.destroy();
        this.hud = null;
        super.destroy(options);
        this.ownedBg?.destroy(true);
        this.ownedBg = null;
    }
}
