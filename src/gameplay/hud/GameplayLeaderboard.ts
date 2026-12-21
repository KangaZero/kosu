import { type BitmapText, Container, Graphics, Sprite, type Text, type Texture } from "pixi.js";
import { cssRgba } from "@/core/color";
import { Easing, type EasingFn } from "@/core/easing";
import { formatAccuracy, formatNumber } from "@/core/format";
import { damp } from "@/core/math";
import { GameplayLeaderboardModel, type LeaderboardEntry, type LeaderboardSource } from "@/gameplay/hud/leaderboard";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { canvasTexture } from "@/graphics/canvasTexture";
import { drawRoundedRect } from "@/ui/Box";
import { brandGradient } from "@/ui/brandGradient";
import { fillCover } from "@/ui/coverFill";
import { counterText, fitText, label } from "@/ui/text";
import { Colors, KangaColors, KangaMetrics, KangaStatusColors, Metrics } from "@/ui/theme";

// lazer's DrawableGameplayLeaderboardScore metrics (lazer units).
const PANEL_HEIGHT = 38;
const ELASTIC_WIDTH_LENIENCE = 10;
const AVATAR_SIZE = PANEL_HEIGHT;
const LEFT_EXTENSION = 20;
const REGULAR_LEFT = AVATAR_SIZE + AVATAR_SIZE / 2;
const EXTENDED_LEFT = REGULAR_LEFT + LEFT_EXTENSION;
const ACCURACY_COMBO_CUTOFF = 150;
const USERNAME_SCORE_CUTOFF = 50;
/** Corner radius of the panel card and the avatar tile, px. */
const CORNER_RADIUS = Metrics.cornerRadius;
const PANEL_TRANSITION = 500;
const TEXT_TRANSITION = 200;
/** Width of the rail down a panel's left edge, px. */
const RAIL_WIDTH = KangaMetrics.accentEdgeHeight;
/** Fill alpha of a panel that is neither first place nor the player (its colour is KangaColors.background). */
const OTHER_PANEL_ALPHA = 0.85;
/** Inset of the avatar tile inside the panel's height, px. */
const AVATAR_TILE_PADDING = 1.3;
/** Width of the ring framing the avatar tile (gradient on a highlighted panel, border on the rest), px. */
const AVATAR_RING_WIDTH = 1.5;
/** Stroke alignment that keeps the avatar ring inside the tile (Pixi centres strokes on the path by default). */
const STROKE_INSIDE = 1;
/** Room left of the avatar for the position text on a regular panel, px. */
const POSITION_SLOT_WIDTH = REGULAR_LEFT - AVATAR_SIZE / 2;
/** Score box insets inside the right layer: left (past the avatar), right, top and bottom. */
const SCORE_BOX_LEFT_PADDING = 4;
const SCORE_BOX_RIGHT_PADDING = 20;
const SCORE_BOX_VERTICAL_PADDING = 5;
/** Baseline of the name / accuracy row below the score box's top. */
const TOP_ROW_HEIGHT = 16;
/** Room kept beside the name for the accuracy text ("100.00%"). */
const ACCURACY_TEXT_ROOM = 48;
/** A right layer within this of full width counts as fully expanded (name truncation). */
const EXPANDED_TOLERANCE = 0.5;
// DrawableGameplayLeaderboard: room for the elastic panel width to overshoot left.
const FLOW_X = ELASTIC_WIDTH_LENIENCE;
/** Width of the panel column; the leaderboard adds the flow's left inset. */
const COLUMN_WIDTH = 260;
export const LEADERBOARD_WIDTH = COLUMN_WIDTH + FLOW_X;
export const LEADERBOARD_HEIGHT = 300;
const SPACING = 2.5;
const LAYOUT_DURATION = 450;
const FADE_DURATION = 100;
/** o!f ScrollContainer's distance-decay scroll: the fraction of the distance left after each ms. */
const SCROLL_DECAY_PER_MS = 0.99;
/** A half-life is the time to fall to this fraction. */
const HALF_LIFE_FRACTION = 0.5;
/** o!f ScrollContainer's distance-decay scroll as a half-life, ms. */
const SCROLL_HALF_LIFE = Math.log(HALF_LIFE_FRACTION) / Math.log(SCROLL_DECAY_PER_MS);
/** Scroll offsets within this of an end count as at that end (no edge fade there). */
const SCROLL_EDGE_TOLERANCE = 0.5;
/** Text resolution changes smaller than this keep the current text textures. */
const RESOLUTION_EPSILON = 0.01;
/** At or below this alpha the list is hidden and skips its update. */
const MIN_VISIBLE_ALPHA = 0.001;
/** lazer's local leaderboard lists every score; this many keeps the cost bounded. */
export const MAX_SCORES = 50;

/** The panel's right layer width (lazer's computeRightLayerWidth): expanded, a widened panel fills the column. */
const EXPANDED_RIGHT = COLUMN_WIDTH - EXTENDED_LEFT;
const COLLAPSED_RIGHT = AVATAR_SIZE / 2;

/** One animated number (an o!f transform on a single property). */
class Anim {
    private from: number;
    private to: number;
    private elapsed = 0;
    private duration = 0;
    private easing: EasingFn = Easing.None;

    constructor(public value: number) {
        this.from = this.to = value;
    }

    set(to: number, duration: number, easing: EasingFn): void {
        if (to === this.to) return;
        this.from = this.value;
        this.to = to;
        this.elapsed = 0;
        this.duration = duration;
        this.easing = easing;
        if (duration <= 0) this.value = to;
    }

    finish(): void {
        this.value = this.from = this.to;
        this.duration = 0;
    }

    /** True while the value moved. */
    step(dt: number): boolean {
        if (this.value === this.to) return false;
        this.elapsed += dt;
        const t = this.duration > 0 ? Math.min(1, this.elapsed / this.duration) : 1;
        this.value = t >= 1 ? this.to : this.from + (this.to - this.from) * this.easing(t);
        return true;
    }
}

const fadeMasks = new Map<string, Texture>();

/**
 * The scrolled list's alpha mask: opaque, fading to nothing over one
 * panel's height at the top and/or bottom edge. lazer fades each row by
 * where it sits relative to those same two lines, so this is exact.
 */
function fadeMask(top: boolean, bottom: boolean): Texture {
    const key = `${top}|${bottom}`;
    const cached = fadeMasks.get(key);
    if (cached) return cached;
    const mask = canvasTexture(1, LEADERBOARD_HEIGHT, (context, width, height) => {
        const gradient = context.createLinearGradient(0, 0, 0, height);
        const edge = PANEL_HEIGHT / height;
        gradient.addColorStop(0, cssRgba(Colors.white, top ? 0 : 1));
        gradient.addColorStop(edge, cssRgba(Colors.white, 1));
        gradient.addColorStop(1 - edge, cssRgba(Colors.white, 1));
        gradient.addColorStop(1, cssRgba(Colors.white, bottom ? 0 : 1));
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);
    });
    fadeMasks.set(key, mask);
    return mask;
}

/**
 * lazer's DrawableGameplayLeaderboardScore as an upright kosu card: the
 * position on the left, an avatar tile straddling the split, and the
 * name, accuracy, score and highest combo on the right. First place and
 * the player get lazer's wider panel, a card fill and a brand-gradient
 * rail; everyone else a translucent background and a border-colour rail.
 * Collapsed (during gameplay) only the position and avatar show.
 */
class LeaderboardPanel extends Container {
    private readonly shape = new Graphics();
    private readonly positionText: Text;
    private readonly initial: Text;
    private readonly nameText: Text;
    private readonly accuracyText: BitmapText;
    private readonly scoreText: BitmapText;
    private readonly comboText: BitmapText;
    private readonly panelX = new Anim(LEFT_EXTENSION);
    private readonly leftWidth = new Anim(REGULAR_LEFT);
    private readonly rightWidth = new Anim(COLLAPSED_RIGHT);
    private readonly componentsAlpha = new Anim(0);
    readonly layoutY = new Anim(0);
    /** First place or the player: the wider panel with the card fill and gradient rail. */
    private highlighted = false;
    private dirty = true;
    private shownScore = NaN;
    private shownAccuracy = NaN;
    private shownCombo = NaN;
    private shownPosition: number | null | undefined = undefined;
    private nameFitted = false;
    private _avatar: Texture | null = null;

    constructor(readonly entry: LeaderboardEntry) {
        super();
        this.eventMode = "none";
        this.positionText = label("", { size: 14, weight: "600" });
        this.positionText.anchor.set(ANCHOR_CENTRE);
        // White glyph, tinted by updatePanelState: brighter on a highlighted panel.
        this.initial = label((entry.name.trim()[0] ?? "?").toUpperCase(), { size: 18, weight: "700" });
        this.initial.anchor.set(ANCHOR_CENTRE);
        this.nameText = label(entry.name, { size: 14, weight: "600", color: KangaColors.foreground });
        this.nameText.anchor.set(0, 1);
        this.accuracyText = counterText("", { size: 12, color: KangaColors.foreground });
        this.accuracyText.anchor.set(1, 1);
        this.scoreText = counterText("", { size: 16, light: true, color: KangaColors.foreground });
        this.scoreText.anchor.set(0, 1);
        this.comboText = counterText("", { size: 12, color: KangaColors.foreground });
        this.comboText.anchor.set(1, 1);
        this.addChild(
            this.shape,
            this.positionText,
            this.initial,
            this.nameText,
            this.accuracyText,
            this.scoreText,
            this.comboText
        );
    }

    get texts(): Text[] {
        return [this.positionText, this.initial, this.nameText];
    }

    /** The player's picture in the avatar tile (null: the name's initial). */
    set avatar(tex: Texture | null) {
        this._avatar = tex && !tex.destroyed ? tex : null;
        this.initial.visible = !this._avatar;
        this.dirty = true;
    }

    setExpanded(expanded: boolean): void {
        if (expanded) {
            this.rightWidth.set(EXPANDED_RIGHT, PANEL_TRANSITION, Easing.OutQuint);
            this.componentsAlpha.set(1, PANEL_TRANSITION, Easing.OutQuint);
        } else {
            this.rightWidth.set(COLLAPSED_RIGHT, PANEL_TRANSITION, Easing.OutQuint);
            this.componentsAlpha.set(0, TEXT_TRANSITION, Easing.OutQuint);
        }
    }

    /** lazer's updatePanelState: position text, the highlight and the widened first / own panel. */
    private updatePanelState(): void {
        const entry = this.entry;
        this.shownPosition = entry.position;
        this.positionText.text = entry.position !== null ? `#${entry.position}` : "-";
        const isFirst = entry.position === 1;
        this.positionText.tint = isFirst ? KangaStatusColors.success : KangaColors.foreground;
        this.highlighted = isFirst || entry.tracked;
        this.initial.tint = this.highlighted ? KangaColors.foreground : KangaColors.muted;
        this.panelX.set(this.highlighted ? 0 : LEFT_EXTENSION, PANEL_TRANSITION, Easing.OutElastic);
        this.leftWidth.set(this.highlighted ? EXTENDED_LEFT : REGULAR_LEFT, PANEL_TRANSITION, Easing.OutElastic);
        this.dirty = true;
    }

    /** Skip running transitions (the first frame, lazer's FinishTransforms). */
    finish(): void {
        this.update(0);
        for (const a of [this.panelX, this.leftWidth, this.rightWidth, this.componentsAlpha, this.layoutY]) a.finish();
        this.dirty = true;
        this.update(0);
    }

    update(dt: number): void {
        const e = this.entry;
        if (e.position !== this.shownPosition) this.updatePanelState();
        if (e.score !== this.shownScore) {
            this.shownScore = e.score;
            this.scoreText.text = formatNumber(e.score);
        }
        if (e.accuracy !== this.shownAccuracy) {
            this.shownAccuracy = e.accuracy;
            this.accuracyText.text = formatAccuracy(e.accuracy);
        }
        if (e.combo !== this.shownCombo) {
            this.shownCombo = e.combo;
            this.comboText.text = `${e.combo}x`;
        }
        let moved = this.panelX.step(dt);
        moved = this.leftWidth.step(dt) || moved;
        moved = this.rightWidth.step(dt) || moved;
        this.componentsAlpha.step(dt);
        this.layoutY.step(dt);
        this.y = this.layoutY.value;
        if (moved || this.dirty) this.redraw();
        const right = this.rightWidth.value;
        const a = this.componentsAlpha.value;
        const accCombo = right >= ACCURACY_COMBO_CUTOFF ? a : 0;
        const nameScore = right >= USERNAME_SCORE_CUTOFF ? a : 0;
        this.accuracyText.alpha = this.comboText.alpha = accCombo;
        this.nameText.alpha = this.scoreText.alpha = nameScore;
        this.accuracyText.visible = this.comboText.visible = accCombo > 0;
        this.nameText.visible = this.scoreText.visible = nameScore > 0;
    }

    private redraw(): void {
        this.dirty = false;
        const x = this.panelX.value;
        const left = this.leftWidth.value;
        const right = this.rightWidth.value;
        const width = left + right;
        const graphics = this.shape.clear();
        this.shape.x = x;
        // An upright card, its rail down the left edge (rounded to follow the card's corners).
        graphics
            .roundRect(0, 0, width, PANEL_HEIGHT, CORNER_RADIUS)
            .fill(this.highlighted ? KangaColors.card : { color: KangaColors.background, alpha: OTHER_PANEL_ALPHA });
        drawRoundedRect(graphics, 0, 0, RAIL_WIDTH, PANEL_HEIGHT, Math.min(CORNER_RADIUS, RAIL_WIDTH), "left").fill(
            this.highlighted ? brandGradient("vertical") : KangaColors.border
        );
        // Avatar tile (in front of the card): the profile picture, else a background well for the initial,
        // framed by a ring so the tile keeps an edge on a card-coloured panel.
        const avatarLeft = left - AVATAR_SIZE / 2 + AVATAR_TILE_PADDING;
        const tileSize = AVATAR_SIZE - AVATAR_TILE_PADDING * 2;
        if (this._avatar)
            fillCover(graphics, this._avatar, avatarLeft, AVATAR_TILE_PADDING, tileSize, tileSize, CORNER_RADIUS);
        else
            graphics
                .roundRect(avatarLeft, AVATAR_TILE_PADDING, tileSize, tileSize, CORNER_RADIUS)
                .fill(KangaColors.background);
        graphics.roundRect(avatarLeft, AVATAR_TILE_PADDING, tileSize, tileSize, CORNER_RADIUS).stroke({
            width: AVATAR_RING_WIDTH,
            alignment: STROKE_INSIDE,
            ...(this.highlighted ? { fill: brandGradient("vertical") } : { color: KangaColors.border }),
        });
        const middle = PANEL_HEIGHT / 2;
        this.positionText.position.set(x + left - AVATAR_SIZE / 2 - POSITION_SLOT_WIDTH / 2, middle);
        this.initial.position.set(x + left, middle);
        // Score components, in the right layer.
        const boxLeft = x + left + AVATAR_SIZE / 2 + SCORE_BOX_LEFT_PADDING;
        const boxRight = x + left + right - SCORE_BOX_RIGHT_PADDING;
        const top = SCORE_BOX_VERTICAL_PADDING;
        const bottom = PANEL_HEIGHT - SCORE_BOX_VERTICAL_PADDING;
        const row1 = top + TOP_ROW_HEIGHT;
        this.nameText.position.set(boxLeft, row1);
        this.accuracyText.position.set(boxRight, row1);
        this.scoreText.position.set(boxLeft, bottom + 1);
        this.comboText.position.set(boxRight, bottom);
        if (!this.nameFitted && right >= EXPANDED_RIGHT - EXPANDED_TOLERANCE) {
            // Truncate once at full width, leaving room for "100.00%".
            this.nameFitted = true;
            fitText(
                this.nameText,
                EXPANDED_RIGHT -
                    AVATAR_SIZE / 2 -
                    SCORE_BOX_LEFT_PADDING -
                    SCORE_BOX_RIGHT_PADDING -
                    ACCURACY_TEXT_ROOM,
                this.entry.name
            );
        }
    }
}

/**
 * lazer's DrawableGameplayLeaderboard with the solo (local scores)
 * provider: a 300-unit-tall column of panels, the player's live entry
 * moving up past local scores as it overtakes them (re-sorted once a
 * second, panels sliding to their new place). Panels expand while the
 * player isn't actively playing (intro, breaks, pause) or holds Ctrl, and
 * collapse during gameplay (lazer's "Collapse during gameplay", on by
 * default). With more entries than fit, the list scrolls to keep the
 * player centred and fades the rows at its edges. Units are lazer's; the
 * origin is the leaderboard's top-left.
 */
export class GameplayLeaderboard extends Container {
    private readonly flow = new Container();
    /** Clips and fades the list while it scrolls (lazer's scroll container + edge fade). */
    private readonly fade = new Sprite();
    private masked = false;
    private model: GameplayLeaderboardModel;
    private panels: LeaderboardPanel[] = [];
    private readonly alphaAnim = new Anim(1);
    private _expanded = true;
    private _shown = true;
    private scroll = 0;
    private textResolution = 0;
    private sortedVersion = -1;
    private avatar: Texture | null = null;
    private avatarOnTracked = true;

    constructor(private readonly playerName: string) {
        super();
        this.eventMode = "none";
        this.flow.x = FLOW_X;
        this.fade.texture = fadeMask(false, false);
        this.fade.setSize(LEADERBOARD_WIDTH, LEADERBOARD_HEIGHT);
        this.fade.visible = false;
        this.addChild(this.fade, this.flow);
        this.model = new GameplayLeaderboardModel([], playerName);
        this.rebuild();
    }

    /** The beatmap's local scores, best first (from the score store); the live score is kept. */
    setScores(scores: readonly LeaderboardSource[]): void {
        const live = this.model.tracked;
        this.model = new GameplayLeaderboardModel(scores, this.playerName, MAX_SCORES);
        this.model.setLive(live.score, live.accuracy, live.combo);
        this.model.sort();
        this.rebuild();
    }

    get entries(): readonly LeaderboardEntry[] {
        return this.model.entries;
    }

    /** The local player's picture on their scores (`onTracked`: also on the live entry; not for Autoplay). */
    setAvatar(tex: Texture | null, onTracked: boolean): void {
        this.avatar = tex;
        this.avatarOnTracked = onTracked;
        for (const p of this.panels) p.avatar = p.entry.tracked && !onTracked ? null : tex;
    }

    /** lazer's OsuSetting.GameplayLeaderboard (Tab in game): fades the panels in or out. */
    set shown(v: boolean) {
        if (v === this._shown) return;
        this._shown = v;
        // lazer: snap back to the top before fading in.
        if (v && this.flow.alpha < 1) this.scroll = 0;
        this.alphaAnim.set(v ? 1 : 0, FADE_DURATION, Easing.OutQuint);
    }

    get shown(): boolean {
        return this._shown;
    }

    set expanded(v: boolean) {
        if (v === this._expanded) return;
        this._expanded = v;
        for (const p of this.panels) p.setExpanded(v);
    }

    get expanded(): boolean {
        return this._expanded;
    }

    /** Render the panels' text at `r` × the screen's pixel density (they are scaled up with the HUD). */
    setTextResolution(r: number): void {
        if (Math.abs(r - this.textResolution) < RESOLUTION_EPSILON) return;
        this.textResolution = r;
        for (const p of this.panels) for (const t of p.texts) t.resolution = r;
    }

    private rebuild(): void {
        for (const p of this.panels) p.destroy({ children: true });
        this.panels = this.model.entries.map((e) => {
            const p = new LeaderboardPanel(e);
            p.avatar = e.tracked && !this.avatarOnTracked ? null : this.avatar;
            if (this.textResolution) for (const t of p.texts) t.resolution = this.textResolution;
            p.setExpanded(this._expanded);
            p.layoutY.set(this.slotY(e.displayOrder), 0, Easing.None);
            p.finish();
            this.flow.addChild(p);
            return p;
        });
        this.sortedVersion = this.model.version;
        this.scroll = 0;
    }

    private slotY(order: number): number {
        return (order - 1) * (PANEL_HEIGHT + SPACING);
    }

    update(dt: number, score: number, accuracy: number, combo: number): void {
        const m = this.model;
        m.setLive(score, accuracy, combo);
        m.update(dt);
        if (m.version !== this.sortedVersion) {
            this.sortedVersion = m.version;
            for (const p of this.panels)
                p.layoutY.set(this.slotY(p.entry.displayOrder), LAYOUT_DURATION, Easing.OutQuint);
        }
        this.alphaAnim.step(dt);
        this.flow.alpha = this.alphaAnim.value;
        this.flow.visible = this.flow.alpha > MIN_VISIBLE_ALPHA;
        if (!this.flow.visible) return;
        for (const p of this.panels) p.update(dt);
        this.updateScroll(dt);
    }

    /** lazer's DrawableGameplayLeaderboard.Update: follow the player, fade rows at the edges. */
    private updateScroll(dt: number): void {
        const n = this.panels.length;
        const flowHeight = n * PANEL_HEIGHT + Math.max(0, n - 1) * SPACING;
        const requiresScroll = flowHeight > LEADERBOARD_HEIGHT;
        const maxScroll = Math.max(0, flowHeight - LEADERBOARD_HEIGHT);
        const tracked = this.panels.find((p) => p.entry.tracked);
        if (requiresScroll && tracked) {
            const target = Math.max(0, Math.min(maxScroll, tracked.y + PANEL_HEIGHT / 2 - LEADERBOARD_HEIGHT / 2));
            this.scroll = damp(this.scroll, target, SCROLL_HALF_LIFE, dt);
        } else this.scroll = Math.min(this.scroll, maxScroll);
        const current = this.scroll;
        this.flow.y = -current;
        // A list that fits needs no clipping (and no mask pass at all).
        if (requiresScroll !== this.masked) {
            this.masked = requiresScroll;
            this.flow.mask = requiresScroll ? this.fade : null;
            this.fade.visible = requiresScroll;
        }
        if (!requiresScroll) return;
        this.fade.texture = fadeMask(current > SCROLL_EDGE_TOLERANCE, current < maxScroll - SCROLL_EDGE_TOLERANCE);
        for (const p of this.panels) p.visible = p.y + PANEL_HEIGHT > current && p.y < current + LEADERBOARD_HEIGHT;
    }

    override destroy(): void {
        super.destroy({ children: true });
    }
}
