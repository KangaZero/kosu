import { Container, Graphics, Rectangle, type Text, type Texture } from "pixi.js";
import { cachedBeatmapArt } from "@/app/beatmapArt";
import { enterDocumentFullscreen } from "@/app/fullscreen";
import type { Selection } from "@/app/Game";
import { Screen } from "@/app/Screen";
import { MusicTrack } from "@/audio/MusicTrack";
import { migrateAudioOffsetSetting } from "@/audio/offsetMigration";
import type { OszArchive } from "@/beatmap/archive";
import { parseStoryboard, type Storyboard } from "@/beatmap/storyboard";
import type { BeatmapData } from "@/beatmap/types";
import { Bindable, type BindableNumber } from "@/core/Bindable";
import { formatOffsetMs } from "@/core/format";
import { tween, tweener } from "@/core/Tweener";
import { audioPitch, type ModSet, playbackRate, preservesPitch, sortedMods, withSettings } from "@/gameplay/mods";
import { trackOffset } from "@/gameplay/offsetCalibration";
import type { ReplayInfo } from "@/gameplay/replay/Replay";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { Action } from "@/input/bindings";
import { ModIconRow } from "@/overlays/mods/ModIcon";
import { BeatmapOffsetControl } from "@/screens/play/BeatmapOffsetControl";
import { PlayerScreen } from "@/screens/play/PlayerScreen";
import type { ReplayRestart } from "@/screens/play/ReplayViewer";
import { modAdjustedStars } from "@/screens/select/modStars";
import { coverFill, formatStars } from "@/screens/select/visuals";
import { SETTING_SLIDERS, type SliderDisplay } from "@/settings/settingSliders";
import { LegacySkin } from "@/skin/LegacySkin";
import { beatmapOffsets, offsetKeyFor } from "@/storage/BeatmapOffsets";
import { Checkbox } from "@/ui/Checkbox";
import { LoadingSpinner } from "@/ui/LoadingSpinner";
import { Slider } from "@/ui/Slider";
import { fitText, label } from "@/ui/text";
import { ColorProvider, Colors, starColor, starTextColor } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** The loader shows at least this long so the metadata can be read (lazer: PlayerPushDelay). */
const MIN_DISPLAY = 1800;
/** lazer's BeatmapMetadataDisplay thumbnail. */
const THUMB_W = 300;
const THUMB_H = 60;
/** lazer's SettingsToolboxGroup.CONTAINER_WIDTH and the loader's side padding. */
const PANEL_W = 270;
const PANEL_PAD = 25;
const CONTENT_OUT = 300;
const colours = new ColorProvider("purple");
/** The mod icons under the metadata: height and gap (px). */
const MOD_ICON_HEIGHT = 26;
const MOD_ICON_GAP = 4;
/** The loading spinner over the thumbnail: radius and arc thickness (px). */
const SPINNER_RADIUS = 16;
const SPINNER_THICKNESS = 4;
/** Fade for previewing a changed background dim or blur (ms). */
const PREVIEW_FADE_DURATION = 200;
/** Source / mapper grid: a value's widest fit and the row pitch (px). */
const METADATA_VALUE_MAX_WIDTH = 260;
const METADATA_ROW_HEIGHT = 22;
/** The song preview fades out over this long before the rate is set up (ms). */
const PREVIEW_FADE_OUT_DURATION = 250;
/** Title, artist and difficulty lines may run this much wider than the thumbnail (px). */
const METADATA_EXTRA_WIDTH = 260;
/** Gap under the difficulty name (px). */
const VERSION_GAP = 5;
/** The star-rating pill: height and total horizontal padding around its text (px). */
const STAR_PILL_HEIGHT = 20;
const STAR_PILL_PADDING = 16;
/** Gaps above and below the source / mapper grid (px). */
const METADATA_LINES_TOP_GAP = 40;
const METADATA_LINES_BOTTOM_GAP = 20;
/** The thumbnail's backing until the beatmap art loads. */
const THUMB_PLACEHOLDER_COLOR = 0x2a2a35;
/** The settings panel shows only on screens at least this wide (px). */
const MIN_WIDTH_FOR_PANEL = 760;
/** Total space kept clear around the metadata vertically and horizontally when it scales down (px). */
const METADATA_VERTICAL_MARGIN = 40;
const METADATA_HORIZONTAL_MARGIN = 20;
/** While loading, the background dims at most this much and blurs at least this much (0–1), fading over this long (ms). */
const LOADER_MAX_DIM = 0.6;
const LOADER_MIN_BLUR = 0.25;
const LOADER_BACKGROUND_FADE_DURATION = 600;
/** contentIn: the metadata starts at this scale. */
const CONTENT_START_SCALE = 0.7;
/** The Player is only built once the loader has shown this long (ms), so a still-loading skin is noticed. */
const PREPARE_DELAY = 300;
/** The thumbnail's loading shade takes this long to fade fully in or out (ms). */
const THUMB_SHADE_FADE_DURATION = 300;
/** Below this opacity (0–1) the spinner stops drawing. */
const MIN_VISIBLE_ALPHA = 0.01;
/** A retry's fade back into the loader (ms). */
const RETRY_FADE_IN_DURATION = 200;
/** The beatmap skin is destroyed this long after the loader exits (ms). */
const SKIN_DESTROY_DELAY = 1000;

/**
 * lazer's PlayerLoader: the beatmap's metadata centred over its dimmed
 * background (title, artist, a thumbnail with the loading spinner,
 * difficulty, stars, source / mapper, mods) and the player settings
 * groups vertically centred on the right edge. Behind it the Player is
 * built and drawn offscreen once (PlayerScreen.prepare), so gameplay is
 * only revealed when it is fully ready. Retry and quit come back through
 * here: retry prepares a fresh Player on the same data.
 */
export class PlayerLoaderScreen extends Screen {
    override readonly hideToolbar = true;
    override readonly allowOverlays = false;

    private readonly content = new Container();
    private readonly meta = new Container();
    private readonly thumb = new Graphics();
    private readonly thumbShade = new Graphics();
    private spinner!: LoadingSpinner;
    private title!: Text;
    private artist!: Text;
    private version!: Text;
    private starText!: Text;
    private readonly starPill = new Graphics();
    private readonly lines = new Container();
    private readonly modRow = new ModIconRow(MOD_ICON_HEIGHT, MOD_ICON_GAP);
    private panel!: SettingsPanel;
    private thumbTexture: Texture | null = null;
    private stars: number | null = null;
    private metaH = 0;

    private data: BeatmapData | null = null;
    private track: MusicTrack | null = null;
    private mods!: ModSet;
    private shownFor = 0;
    private pushed = false;
    private storyboard: Storyboard | null = null;
    private beatmapSkin: LegacySkin | null = null;
    private cancelled = false;
    private retries = 0;
    /** Replays: where the next Player picks up (a backward seek rebuilds it), with the viewer's controls. */
    private replayRestart: ReplayRestart | null = null;
    /** Per-beatmap offset / calibration key. */
    readonly offsetKey: string;
    /** Built and warmed up behind the loader; pushed once ready. */
    private player: PlayerScreen | null = null;

    /** `replay`: watch it (with its score's mods) instead of playing. */
    constructor(
        readonly selection: Selection,
        readonly replay: ReplayInfo | null = null
    ) {
        super();
        this.offsetKey = offsetKeyFor(selection.set, selection.diff);
    }

    override load(): void {
        const g = this.game;
        const { set, diff } = this.selection;
        this.mods = this.replay ? withSettings(this.replay.mods, this.replay.modSettings) : g.mods.value;
        if (g.settings.fullscreenOnPlay.value && !document.fullscreenElement) {
            // Still inside the click/keypress that started the play, so the browser allows it.
            void enterDocumentFullscreen();
        }

        this.title = label(set.titleUnicode || set.title, { size: 36, weight: "500", italic: true, shadow: true });
        this.artist = label(set.artistUnicode || set.artist, { size: 26, weight: "500", italic: true, shadow: true });
        this.version = label(diff.version, { size: 26, weight: "500", italic: true, shadow: true });
        this.stars = diff.stars;
        this.starText = label(`★ ${formatStars(diff.stars)}`, { size: 13, weight: "800" });
        this.starText.tint = starTextColor(diff.stars);
        for (const t of [this.title, this.artist, this.version, this.starText]) t.anchor.set(ANCHOR_CENTRE, 0);
        this.spinner = new LoadingSpinner(SPINNER_RADIUS, Colors.white, SPINNER_THICKNESS);
        this.buildLines(set.source, set.creator);
        this.modRow.setMods(sortedMods(this.mods), this.mods.settings);
        this.meta.addChild(
            this.title,
            this.artist,
            this.thumb,
            this.thumbShade,
            this.spinner,
            this.version,
            this.starPill,
            this.starText,
            this.lines,
            this.modRow
        );
        this.content.addChild(this.meta);
        this.panel = new SettingsPanel(this);
        this.panel.onHeightChange = () => this.onResize(this._w, this._h);
        this.addChild(this.content, this.panel);
        this.eventMode = "passive";
        this.layoutMeta();

        cachedBeatmapArt(g, set, "panel").then((tex) => {
            if (this.destroyed) return;
            this.thumbTexture = tex;
            this.drawThumb();
        });
        void this.prepare();
        // Changing the background dim or blur here previews the real values (lazer shows the user's
        // settings while its visual settings are hovered); gameplay applies them as they are.
        const preview = () => {
            if (this.isCurrent) {
                g.background.setDim(g.settings.backgroundDim.value, PREVIEW_FADE_DURATION);
                g.background.setBlur(g.settings.backgroundBlur.value, PREVIEW_FADE_DURATION);
            }
        };
        this.disposer.add(g.settings.backgroundDim.bind(preview));
        this.disposer.add(g.settings.backgroundBlur.bind(preview));
        // Beatmap skins change how the Player is built: rebuild one that was prepared but not started.
        this.disposer.add(
            g.settings.beatmapSkin.bind(() => {
                if (this.player && !this.pushed) {
                    this.player.destroy();
                    this.player = null;
                }
            })
        );
        void modAdjustedStars(g, set, diff, this.mods).then((stars) => {
            if (this.destroyed || stars === this.stars) return;
            this.stars = stars;
            this.starText.text = `★ ${formatStars(stars)}`;
            this.starText.tint = starTextColor(stars);
            this.layoutMeta();
        });
    }

    /** lazer's MetadataLineLabel / MetadataLineInfo grid: grey right-aligned label, value on the right. */
    private buildLines(source: string, mapper: string): void {
        const rows: [string, string][] = [];
        if (source) rows.push(["Source", source]);
        rows.push(["Mapper", mapper]);
        const cells = rows.map(([k, v]) => {
            const key = label(k, { size: 16, weight: "500", color: Colors.grayA, shadow: true });
            const value = label(v, { size: 16, weight: "700", shadow: true });
            fitText(value, METADATA_VALUE_MAX_WIDTH, v);
            key.anchor.set(1, 0);
            return { key, value };
        });
        // Auto-sized columns, the grid as a whole centred (lazer's GridContainer).
        const keyW = Math.max(...cells.map((c) => c.key.width));
        const valueW = Math.max(...cells.map((c) => c.value.width));
        const left = -(keyW + 10 + valueW) / 2;
        cells.forEach(({ key, value }, i) => {
            key.position.set(left + keyW, i * METADATA_ROW_HEIGHT);
            value.position.set(left + keyW + 10, i * METADATA_ROW_HEIGHT);
            this.lines.addChild(key, value);
        });
    }

    /** Load the difficulty and the song (borrowing menu music when it is the same song). */
    private async prepare(): Promise<void> {
        const g = this.game;
        const { set, diff } = this.selection;
        try {
            const data = await g.library.loadBeatmap(set.key, diff.file);
            if (this.cancelled) return;
            if (!data.hitObjects.length) throw new Error("This difficulty has no hit objects.");
            const archive = await g.library.openArchive(set.key);
            if (this.cancelled) return;
            const audioName = archive.findAudio(data.general.audioFilename || set.audioFile);
            if (!audioName) throw new Error("The beatmap's audio file is missing.");
            let track = g.music.lend(set.key);
            if (track && track.filename !== audioName) {
                g.music.reclaim(track, set.key);
                track = null;
            }
            if (!track) {
                g.music.pause();
                const bytes = await archive.readBytes(audioName);
                if (this.cancelled) return;
                const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
                track = await MusicTrack.decode(g.audio, buf, audioName);
            }
            // Owned from here on: a cancel hands it back to the menu music.
            this.track = track;
            if (this.cancelled) return this.handBackTrack();
            // Fade the preview out while the rate (and time-stretch worklet) is prepared.
            await track.fadeTo(0, PREVIEW_FADE_OUT_DURATION);
            if (this.cancelled) return this.handBackTrack();
            track.pause();
            await track.setRate(playbackRate(this.mods), preservesPitch(this.mods), audioPitch(this.mods));
            if (this.cancelled) return this.handBackTrack();
            // An offset set against the clock before the 2026-11 sync fix keeps its feel (once).
            const migrated = migrateAudioOffsetSetting(g.settings, g.audio.outputLatencyMs);
            if (migrated) {
                g.notifications.info(
                    `Audio sync was fixed: 0 ms offset now suits most setups. Your audio offset moved from ${formatOffsetMs(migrated.from)} to ${formatOffsetMs(migrated.to)} so your timing feels the same; set it to 0 ms if you only changed it because hits felt off.`
                );
            }
            // The global audio offset plus this difficulty's (lazer's user + beatmap offset clocks).
            const applyOffset = () => {
                if (this.track)
                    this.track.userOffsetMs = trackOffset(
                        g.settings.audioOffset.value,
                        beatmapOffsets().get(this.offsetKey),
                        playbackRate(this.mods)
                    );
            };
            applyOffset();
            this.disposer.add(g.settings.audioOffset.bind(applyOffset));
            this.disposer.add(
                beatmapOffsets().changed.add((k) => {
                    if (k === this.offsetKey) applyOffset();
                })
            );
            this.storyboard = await this.readStoryboard(archive, diff.file);
            if (this.cancelled) return this.handBackTrack();
            // The map's own skin elements and hitsounds (both toggled in the visual/audio settings).
            const customFiles = data.hitObjects.map((h) => h.hitSample.filename).filter(Boolean);
            this.beatmapSkin = await LegacySkin.load(archive, g.audio.context, {
                ini: false,
                customSampleFiles: customFiles,
            });
            if (this.cancelled) return this.handBackTrack();
            this.data = data;
            g.library.markPlayed(set.key);
        } catch (e) {
            console.error("player load failed", e);
            if (this.cancelled) return;
            g.notifications.error(
                `Couldn't load ${set.title} [${diff.version}]: ${e instanceof Error ? e.message : String(e)}`
            );
            this.cancel();
        }
    }

    /** The set's .osb plus this difficulty's own events (either may be absent). */
    private async readStoryboard(archive: OszArchive, osuFile: string): Promise<Storyboard | null> {
        try {
            const osb = archive.files.find((f) => /\.osb$/i.test(f));
            const [osbText, osuText] = await Promise.all([
                osb ? archive.readText(osb) : Promise.resolve(""),
                archive.readText(osuFile).catch(() => ""),
            ]);
            return parseStoryboard(osbText, osuText);
        } catch (e) {
            console.warn("storyboard parse failed", e);
            return null;
        }
    }

    private get ready(): boolean {
        return !!this.data && !!this.track;
    }

    // ------------------------------------------------------------------

    /** Stack the metadata top to bottom around x = 0 (lazer's vertical fill flow). */
    private layoutMeta(): void {
        const maxW = THUMB_W + METADATA_EXTRA_WIDTH;
        fitText(this.title, maxW, this.selection.set.titleUnicode || this.selection.set.title);
        fitText(this.artist, maxW, this.selection.set.artistUnicode || this.selection.set.artist);
        fitText(this.version, maxW, this.selection.diff.version);
        let y = 0;
        this.title.position.set(0, y);
        y += this.title.height;
        this.artist.position.set(0, y);
        y += this.artist.height + 10;
        this.drawThumb(y);
        this.spinner.position.set(-SPINNER_RADIUS, y + THUMB_H / 2 - SPINNER_RADIUS);
        y += THUMB_H + 10;
        this.version.position.set(0, y);
        y += this.version.height + VERSION_GAP;
        const pillW = this.starText.width + STAR_PILL_PADDING;
        this.starPill
            .clear()
            .roundRect(-pillW / 2, y, pillW, STAR_PILL_HEIGHT, 10)
            .fill(starColor(this.stars));
        this.starText.position.set(0, y + 2);
        y += STAR_PILL_HEIGHT + METADATA_LINES_TOP_GAP;
        this.lines.position.set(0, y);
        y += this.lines.height + METADATA_LINES_BOTTOM_GAP;
        this.modRow.position.set(-this.modRow.rowWidth / 2, y);
        y += this.modRow.rowWidth > 0 ? MOD_ICON_HEIGHT : 0;
        this.metaH = y;
    }

    private thumbY = 0;

    private drawThumb(y = this.thumbY): void {
        this.thumbY = y;
        const x = -THUMB_W / 2;
        this.thumb.clear();
        if (this.thumbTexture)
            this.thumb.roundRect(x, y, THUMB_W, THUMB_H, 10).fill(coverFill(this.thumbTexture, x, y, THUMB_W, THUMB_H));
        else this.thumb.roundRect(x, y, THUMB_W, THUMB_H, 10).fill(THUMB_PLACEHOLDER_COLOR);
        // lazer's LoadingLayer(dimBackground: true) over the thumbnail.
        this.thumbShade.clear().roundRect(x, y, THUMB_W, THUMB_H, 10).fill({ color: 0x000000, alpha: 0.5 });
    }

    protected override onResize(w: number, h: number): void {
        const showPanel = w >= MIN_WIDTH_FOR_PANEL;
        this.panel.visible = showPanel;
        const panelH = this.panel.preferredHeight;
        this.panel.resize(PANEL_W, panelH);
        // Middle of the right edge.
        this.panel.position.set(w - PANEL_W - PANEL_PAD, Math.max(PANEL_PAD, h / 2 - panelH / 2));
        // Centred on screen like lazer, unless the panel would overlap it.
        const reserved = showPanel ? PANEL_W + PANEL_PAD * 2 : 0;
        const metaW = THUMB_W + METADATA_EXTRA_WIDTH;
        const cx = w / 2 + metaW / 2 > w - reserved ? (w - reserved) / 2 : w / 2;
        const scale = Math.min(
            1,
            (h - METADATA_VERTICAL_MARGIN) / Math.max(1, this.metaH),
            (w - reserved - METADATA_HORIZONTAL_MARGIN) / metaW
        );
        this.content.position.set(cx, h / 2);
        this.meta.scale.set(scale);
        this.meta.position.set(0, (-this.metaH * scale) / 2);
    }

    override onEntering(): void {
        const g = this.game;
        const bg = g.background;
        void g.setBackgroundForSet(this.selection.set);
        bg.setDim(Math.min(LOADER_MAX_DIM, g.settings.backgroundDim.value), LOADER_BACKGROUND_FADE_DURATION);
        bg.setBlur(Math.max(LOADER_MIN_BLUR, g.settings.backgroundBlur.value), LOADER_BACKGROUND_FADE_DURATION);
        // No parallax from here on: the background must not drift between loader and gameplay.
        bg.suppressParallax(this);
        this.contentIn();
    }

    /** lazer's contentIn: content scales 0.7 → 1 and fades in; the side panel slides in from the right. */
    private contentIn(): void {
        this.content.alpha = 0;
        this.content.scale.set(CONTENT_START_SCALE);
        tween(this.content, { alpha: 1 }, { duration: 500, ease: "OutQuint" });
        tween(this.content, { scale: 1 }, { duration: 650, ease: "OutQuint" });
        const px = this.panel.x;
        this.panel.alpha = 0;
        this.panel.x = px + PANEL_W;
        tween(this.panel, { alpha: 1 }, { duration: 500, ease: "Out", delay: 250 });
        tween(this.panel, { x: px }, { duration: 500, ease: "OutQuint", delay: 250 });
    }

    /** lazer's ContentOut. */
    private contentOut(): void {
        tween(this.content, { scale: 0.7 }, { duration: CONTENT_OUT * 2, ease: "OutQuint" });
        tween(this.content, { alpha: 0 }, { duration: CONTENT_OUT, ease: "OutQuint" });
        tween(this.panel, { alpha: 0 }, { duration: CONTENT_OUT, ease: "OutQuint" });
        tween(this.panel, { x: this.panel.x + PANEL_W }, { duration: CONTENT_OUT * 2, ease: "OutQuint" });
    }

    override update(dt: number): void {
        if (!this.isCurrent || this.pushed || this.cancelled) return;
        this.shownFor += dt;
        // Wait for a selected skin that's still loading (e.g. right after startup).
        if (this.ready && !this.player && this.shownFor > PREPARE_DELAY && !this.game.skins.loading.value)
            this.preparePlayer();
        // Storyboard images decode while this screen covers everything.
        const loaded = !!this.player && this.player.assetsReady;
        const busy = this.panel.visible && this.panel.isPointerOver(this.game.input.pointer);
        if (loaded && this.shownFor >= MIN_DISPLAY && !busy && !this.panel.dragging) this.startPlayer();
        this.thumbShade.alpha = loaded
            ? Math.max(0, this.thumbShade.alpha - dt / THUMB_SHADE_FADE_DURATION)
            : Math.min(1, this.thumbShade.alpha + dt / THUMB_SHADE_FADE_DURATION);
        this.spinner.alpha = this.thumbShade.alpha;
        this.spinner.visible = this.spinner.alpha > MIN_VISIBLE_ALPHA;
    }

    /** Build, lay out and draw the Player offscreen while this screen still covers everything. */
    private preparePlayer(): void {
        if (!this.data || !this.track) return;
        const player = new PlayerScreen({
            selection: this.selection,
            data: this.data,
            mods: this.mods,
            track: this.track,
            retryCount: this.retries,
            storyboard: this.storyboard,
            beatmapSkin: this.beatmapSkin,
            replay: this.replay,
            replayRestart: this.replayRestart,
        });
        try {
            player.prepare(this.game, this._w, this._h);
            this.player = player;
        } catch (e) {
            console.error("player build failed", e);
            if (!player.destroyed) player.destroy();
            this.game.notifications.error(
                `Couldn't start ${this.selection.set.title}: ${e instanceof Error ? e.message : String(e)}`
            );
            this.cancel();
        }
    }

    private startPlayer(): void {
        if (!this.player) return;
        this.pushed = true;
        this.contentOut();
        this.push(this.player);
    }

    override onSuspending(): void {
        // The Player takes over the parallax block in its onEntering.
        this.game.background.releaseParallax(this);
        this.fadeOut(CONTENT_OUT);
    }

    override onResuming(previous: Screen): void {
        // instanceof, not constructor.name: production builds minify class names.
        const exitReason = previous instanceof PlayerScreen ? previous.exitReason : null;
        this.player = null;
        if (exitReason?.kind === "retry" && !this.cancelled) {
            this.replayRestart = exitReason.replay;
            this.retries++;
            this.game.background.suppressParallax(this);
            this.pushed = false;
            if (exitReason.quick) {
                // lazer's quick restart: straight back into gameplay (the new Player is still prepared first).
                this.fadeIn(0);
                this.content.alpha = 0;
                this.panel.alpha = 0;
                this.shownFor = MIN_DISPLAY;
                return;
            }
            // lazer's Restart(): the loader shows again, so settings (offset!) can be changed first.
            this.visible = true;
            this.fadeIn(RETRY_FADE_IN_DURATION);
            const bg = this.game.background;
            bg.setDim(
                Math.min(LOADER_MAX_DIM, this.game.settings.backgroundDim.value),
                LOADER_BACKGROUND_FADE_DURATION
            );
            bg.setBlur(
                Math.max(LOADER_MIN_BLUR, this.game.settings.backgroundBlur.value),
                LOADER_BACKGROUND_FADE_DURATION
            );
            this.shownFor = 0;
            tweener.kill(this.content);
            tweener.kill(this.panel);
            this.onResize(this._w, this._h);
            this.contentIn();
            return;
        }
        this.exit();
    }

    private cancel(): void {
        if (this.cancelled) return;
        this.cancelled = true;
        this.exit();
    }

    override onExiting(): number {
        this.cancelled = true;
        // A prepared Player that never got pushed is ours to dispose.
        if (this.player && !this.pushed) this.player.destroy();
        this.player = null;
        // Shared by every retry; gone with this screen.
        const skin = this.beatmapSkin;
        this.beatmapSkin = null;
        if (skin) setTimeout(() => skin.destroy(), SKIN_DESTROY_DELAY);
        this.game.background.releaseParallax(this);
        this.handBackTrack();
        this.contentOut();
        this.fadeOut(CONTENT_OUT);
        return CONTENT_OUT;
    }

    /** Return the song to the menu music (it keeps playing from where gameplay left it). */
    private handBackTrack(): void {
        const track = this.track;
        this.track = null;
        if (!track) {
            this.game.music.reclaim(null, null);
            return;
        }
        // A failed play (or a cancelled load) left the song faded out.
        if (track.volume < 1) {
            track.pause();
            track.volume = 1;
        }
        this.game.music.reclaim(track, this.selection.set.key);
    }

    override onKey(_e: KeyboardEvent, action: Action | null): boolean {
        if (action === "back") {
            this.game.uiSounds.back();
            this.cancel();
            return true;
        }
        return false;
    }
}

interface GroupDef {
    title: string;
    rows: UIComponent[];
}

const HEADER_H = 30;
const ROW_SPACING = 15;
const GROUP_SPACING = 20;
/** Padding inside a settings group, around its header and rows (px). */
const GROUP_PADDING = 10;
/** Gap between a group's header band and its first row (px). */
const HEADER_GAP = 5;
/** A settings group's corner radius (px). */
const GROUP_CORNER_RADIUS = 5;
/** The hit area's height until the first layout (px). */
const INITIAL_PANEL_HEIGHT = 300;

/**
 * lazer's player settings (PlayerSettingsGroup / SettingsToolboxGroup):
 * Visual, Audio and Input groups, each a translucent rounded panel with a
 * bold header. Hovering or dragging in here holds gameplay back.
 */
class SettingsPanel extends UIComponent {
    private readonly groups: { def: GroupDef; bg: Graphics; header: Text }[] = [];
    private readonly sliders: Slider[] = [];
    private readonly disableMouse = new Bindable(false);

    constructor(loader: PlayerLoaderScreen) {
        super();
        const s = loader.game.settings;
        const slider = ({ caption, format }: SliderDisplay, bindable: BindableNumber) => {
            const created = new Slider(caption, bindable, { format });
            this.sliders.push(created);
            return created;
        };
        // "Disable mouse buttons" is the inverse of the mouseButtons setting.
        this.disableMouse.value = !s.mouseButtons.value;
        this.disposer.add(this.disableMouse.bind((v) => (s.mouseButtons.value = !v)));
        this.disposer.add(s.mouseButtons.bind((v) => (this.disableMouse.value = !v)));
        const defs: GroupDef[] = [
            {
                title: "Visual settings",
                rows: [
                    slider(SETTING_SLIDERS.backgroundDim, s.backgroundDim),
                    slider(SETTING_SLIDERS.backgroundBlur, s.backgroundBlur),
                    new Checkbox("Storyboard", s.storyboard),
                    new Checkbox("Beatmap skins", s.beatmapSkin),
                    new Checkbox("Background video", s.backgroundVideo),
                    new Checkbox("Kiai flashes on hit objects", s.kiaiFlash),
                ],
            },
            {
                title: "Audio settings",
                rows: [
                    new Checkbox("Beatmap hitsounds", s.beatmapHitsounds),
                    slider(SETTING_SLIDERS.audioOffset, s.audioOffset),
                    ...(loader.replay ? [] : [this.offsetControl(loader)]),
                ],
            },
            {
                title: "Input settings",
                rows: [new Checkbox("Disable mouse buttons", this.disableMouse)],
            },
        ];
        for (const def of defs) {
            const bg = new Graphics();
            const header = label(def.title, { size: 17, weight: "700" });
            this.addChild(bg, header, ...def.rows);
            this.groups.push({ def, bg, header });
        }
        this.eventMode = "static";
        this.hitArea = new Rectangle(0, 0, PANEL_W, INITIAL_PANEL_HEIGHT);
    }

    /** Re-laid out when the calibration block appears (lazer's autosizing groups). */
    onHeightChange: (() => void) | null = null;

    private offsetControl(loader: PlayerLoaderScreen): BeatmapOffsetControl {
        const c = new BeatmapOffsetControl(loader.offsetKey);
        c.resize(PANEL_W - GROUP_PADDING * 2, c.preferredHeight);
        c.onHeightChange = () => this.onHeightChange?.();
        this.offsetSliders.push(c);
        return c;
    }

    private readonly offsetSliders: BeatmapOffsetControl[] = [];

    get preferredHeight(): number {
        let h = 0;
        for (const { def } of this.groups) {
            h +=
                HEADER_H +
                HEADER_GAP +
                def.rows.reduce((a, r) => a + r.h, 0) +
                ROW_SPACING * (def.rows.length - 1) +
                GROUP_PADDING;
        }
        return h + GROUP_SPACING * (this.groups.length - 1);
    }

    get dragging(): boolean {
        return this.sliders.some((sl) => sl.pressed) || this.offsetSliders.some((c) => c.dragging);
    }

    isPointerOver(p: { x: number; y: number }): boolean {
        const g = this.getGlobalPosition();
        const scale = this.worldTransform.a || 1;
        const lx = (p.x * (this.parent?.worldTransform.a ?? 1) - g.x) / scale;
        const ly = (p.y * (this.parent?.worldTransform.d ?? 1) - g.y) / scale;
        return lx >= 0 && ly >= 0 && lx <= this._w && ly <= this._h;
    }

    protected override onResize(w: number, h: number): void {
        (this.hitArea as Rectangle).width = w;
        (this.hitArea as Rectangle).height = h;
        let y = 0;
        for (const { def, bg, header } of this.groups) {
            const top = y;
            header.position.set(GROUP_PADDING, y + (HEADER_H - header.height) / 2);
            y += HEADER_H + HEADER_GAP;
            def.rows.forEach((r, i) => {
                r.resize(w - GROUP_PADDING * 2, r.h);
                r.position.set(GROUP_PADDING, y);
                y += r.h + (i < def.rows.length - 1 ? ROW_SPACING : 0);
            });
            y += GROUP_PADDING;
            bg.clear()
                .roundRect(0, top, w, y - top, GROUP_CORNER_RADIUS)
                .fill({ color: colours.background5, alpha: 0.75 })
                .roundRect(0, top, w, HEADER_H, GROUP_CORNER_RADIUS)
                .fill({ color: 0x000000, alpha: 0.15 });
            y += GROUP_SPACING;
        }
    }
}
