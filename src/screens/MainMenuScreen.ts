import { Color, Container, FillGradient, Graphics, Sprite, type Text, Texture } from "pixi.js";
import type { NowPlaying } from "@/app/MusicController";
import { Screen } from "@/app/Screen";
import { DEFAULT_BEAT_LENGTH } from "@/beatmap/controlPoints";
import { scaleToReferenceScreen } from "@/core/referenceScreen";
import { delay, tween } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import type { Action } from "@/input/bindings";
import { strings } from "@/localisation";
import { LOGO_DISC_SCALE, LOGO_SPRITE } from "@/screens/menu/LogoVisualiser";
import {
    MENU_BUTTON_HEIGHT,
    MENU_WEDGE,
    MenuButton,
    type MenuButtonColors,
    type MenuButtonState,
} from "@/screens/menu/MenuButton";
import { OsuLogo } from "@/screens/menu/OsuLogo";
import { menuSkin } from "@/skin/MenuSkin";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { uiSounds } from "@/ui/UIContext";

type MenuState = "initial" | "top" | "play" | "exit";

const IDLE_RETURN_MS = 12000;
/** How long the background's blur takes to settle. */
const BACKGROUND_BLUR_MS = 800;
/** Online covers are small (900×250), so they are shown blurred, as osu! does. */
const ONLINE_COVER_BLUR = 0.35;

/** Ordering for lazer's visible-state ranges (ButtonSystemState). */
const STATE_ORDER: Record<MenuState, number> = { exit: 0, initial: 1, top: 2, play: 3 };

/** The logo disc's diameter in lazer's 512-unit logo sprite space. */
const LOGO_DISC = LOGO_SPRITE * LOGO_DISC_SCALE;
/** Logo scale in the button states (lazer ScaleTo(0.5)). */
const LOGO_TOP_SCALE = 0.5;
/** The flow's logo facade is drawn at 0.74 of the logo's size. */
const FACADE_SCALE = 0.74;
/**
 * Menu button colours along the brand gradient: entering a mode (play, solo)
 * takes the cyan end, the secondary actions (browse, import) the midpoint,
 * exit the pink end; settings and back are neutral.
 */
const ENTER_BUTTON_COLORS: MenuButtonColors = { accent: KangaColors.strokeFrom, icon: KangaColors.strokeFrom };
const SECONDARY_BUTTON_COLORS: MenuButtonColors = { accent: KangaColors.strokeMid, icon: KangaColors.strokeMid };
const EXIT_BUTTON_COLORS: MenuButtonColors = { accent: KangaColors.strokeTo, icon: KangaColors.strokeTo };
const NEUTRAL_BUTTON_COLORS: MenuButtonColors = { accent: KangaColors.border, icon: KangaColors.foreground };
/** Button band: its alpha over the background, and how far (px) it runs past each screen edge. */
const BAND_ALPHA = 0.82;
const BAND_OVERHANG = 20;
/** The gradient rail through the band's centre: its thickness (px, before menuScale). */
const RAIL_THICKNESS = 2;
/** Where along the band (0–1) the rail reaches full cyan and full pink; it fades out toward both screen edges. */
const RAIL_FROM_STOP = 0.3;
const RAIL_TO_STOP = 0.7;

let rail: FillGradient | null = null;
/** Transparent → cyan → pink → transparent across the band: created once, on first use, and shared (local texture space fits any width). */
function railGradient(): FillGradient {
    rail ??= new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 1, y: 0 },
        colorStops: [
            { offset: 0, color: new Color(KangaColors.strokeFrom).setAlpha(0) },
            { offset: RAIL_FROM_STOP, color: KangaColors.strokeFrom },
            { offset: RAIL_TO_STOP, color: KangaColors.strokeTo },
            { offset: 1, color: new Color(KangaColors.strokeTo).setAlpha(0) },
        ],
        textureSpace: "local",
    });
    return rail;
}
/** Logo visualiser and side-flash colour when the skin sets no MenuGlow. */
const DEFAULT_MENU_GLOW = Colors.white;
/** Version text alpha, and its baseline's distance (px) above the screen bottom. */
const VERSION_TEXT_ALPHA = 0.4;
const VERSION_BOTTOM_MARGIN = 8;
/** Now-playing ticker: how far (px) it slides in from the right, and the artist line's offset (px) below the title. */
const TICKER_SLIDE_DISTANCE = 30;
const TICKER_ARTIST_OFFSET_Y = 28;
/**
 * lazer delays the button area by 150 ms when leaving the lone logo, so the
 * logo has started shrinking into place first.
 */
const BUTTONS_ENTER_DELAY_MS = 150;
/** Longest wait before the logo heads back to the centre, scaled by how visible the button area still is. */
const LOGO_RETURN_DELAY_MS = 150;
/** The logo shrinking from big into the button bar; it thumps on arrival only if it was above the impact scale. */
const LOGO_SHRINK_MS = 200;
const IMPACT_MIN_LOGO_SCALE = 0.6;
/** Side flashes: widest they get (px), and their share of the screen width otherwise. */
const SIDE_FLASH_MAX_WIDTH = 300;
const SIDE_FLASH_WIDTH_SHARE = 0.2;
/** Background dim (0–1) on the main menu, and how long it takes to settle on entering and resuming. */
const BACKGROUND_DIM = 0.15;
const ENTER_DIM_MS = 1000;
const RESUME_DIM_MS = 600;
/** Entering: screen fade-in, and the logo's starting scale before it springs to full size. */
const ENTER_FADE_MS = 600;
const ENTER_LOGO_SCALE = 0.85;
/** Exiting the screen: fade-out (also how long the transition waits). */
const EXIT_FADE_MS = 400;
/** Exit button: the logo shrinks by this factor as it fades, and the screen exits after the delay. */
const EXIT_LOGO_SHRINK = 0.8;
const EXIT_DELAY_MS = 300;
/** Bass-onset detection without timing info: the bass level (0–1) a beat must exceed, and the shortest gap. */
const ONSET_MIN_BASS = 0.45;
const ONSET_MIN_INTERVAL_MS = 400;
/** A beat's strength: overall loudness plus this base, capped at 1. */
const BEAT_BASE_STRENGTH = 0.4;
/** Side flash alpha at full strength, in kiai and outside it. */
const KIAI_SIDE_FLASH_ALPHA = 0.35;
const SIDE_FLASH_ALPHA = 0.15;
/** Side flash fade: this many beats long, but never shorter than the minimum. */
const SIDE_FLASH_FADE_BEATS = 1.5;
const SIDE_FLASH_MIN_FADE_MS = 300;

interface FlowButton {
    button: MenuButton;
    min: MenuState;
    max: MenuState;
}

/**
 * osu!lazer's main menu (ButtonSystem): the big logo alone at first;
 * clicking it shrinks the logo into the button bar, and the sheared
 * buttons grow out from under it (top level → Play submenu).
 *
 * Layout is one horizontal flow around the logo, like lazer's
 * FlowContainerWithOrigin centred on the logo facade: every frame the
 * buttons are placed from their current animated widths (spacing
 * −WEDGE so neighbours tuck under each other) outwards from the logo's
 * current size and position. Hovering a button pushes everything beyond
 * it; hovering or pressing the logo pushes both sides away. Since all
 * positions come from the same animated values in one pass, elastic
 * overshoot can never open a gap.
 *
 * Everything in the button system is in lazer's 1024×768 units, scaled by
 * `menuScale` (lazer's DrawSizePreservingFillContainer).
 */
export class MainMenuScreen extends Screen {
    private logo!: OsuLogo;
    /** lazer ButtonArea: band background + buttons, faded together. */
    private readonly area = new Container();
    private readonly band = new Graphics();
    private readonly buttonLayer = new Container();
    private topButtons: MenuButton[] = [];
    private playButtons: MenuButton[] = [];
    private settingsButton!: MenuButton;
    private backButton!: MenuButton;
    /** Flow order left of the logo (left → right). */
    private leftFlow: FlowButton[] = [];
    /** Flow order right of the logo (left → right). */
    private rightFlow: FlowButton[] = [];
    private state: MenuState = "initial";
    private menuScale = 1;
    private leftFlash!: Sprite;
    private rightFlash!: Sprite;
    private tickerTitle!: Text;
    private tickerArtist!: Text;
    private readonly ticker = new Container();
    private versionText!: Text;
    private idle = 0;
    private lastBeat = -1;
    private sinceBeatFlash = 0;

    override load(): void {
        const g = this.game;
        this.logo = new OsuLogo(
            { hexagon: g.skin.tex("hexagonOutline"), glow: g.skin.tex("glow"), white: Texture.WHITE },
            {
                beat: () => g.music.beat(),
                levels: () => g.audio.getLevels(),
                fft: (out) => g.audio.getFrequencyData(out),
                fftDb: (out) => g.audio.analyser.getFloatFrequencyData(out),
                sampleRate: g.audio.context.sampleRate,
            }
        );
        this.logo.onClickLogo = () => this.onLogo();

        const captions = strings().menu.buttons;
        const solo = new MenuButton(
            captions.solo,
            "user",
            ENTER_BUTTON_COLORS,
            ["KeyS", "KeyP"],
            { left: MENU_WEDGE },
            undefined,
            "freeplay"
        );
        solo.onActivate = () => this.game.openSongSelect();
        const importButton = new MenuButton(captions.import, "fileImport", SECONDARY_BUTTON_COLORS, ["KeyI"]);
        importButton.onActivate = () => this.game.pickFiles();
        this.playButtons = [solo, importButton];

        const play = new MenuButton(
            captions.play,
            "play",
            ENTER_BUTTON_COLORS,
            ["KeyP"],
            { left: MENU_WEDGE },
            "Menu/button-play-select",
            "play"
        );
        play.onActivate = () => this.setState("play");
        const browse = new MenuButton(
            captions.browse,
            "download",
            SECONDARY_BUTTON_COLORS,
            ["KeyB", "KeyD"],
            {},
            undefined,
            "direct"
        );
        browse.onActivate = () => this.game.listing.show();
        const exit = new MenuButton(
            captions.exit,
            "signOut",
            EXIT_BUTTON_COLORS,
            ["KeyQ", "KeyX"],
            {},
            undefined,
            "exit"
        );
        exit.onActivate = () => this.doExit();
        this.topButtons = [play, browse, exit];

        this.settingsButton = new MenuButton(
            captions.settings,
            "gear",
            NEUTRAL_BUTTON_COLORS,
            ["KeyO"],
            { right: MENU_WEDGE },
            undefined,
            "options"
        );
        this.settingsButton.onActivate = () => this.game.settingsOverlay.toggle();
        this.backButton = new MenuButton(
            captions.back,
            "chevronLeft",
            NEUTRAL_BUTTON_COLORS,
            [],
            { right: MENU_WEDGE },
            undefined,
            "back"
        );
        this.backButton.onActivate = () => this.setState("top");

        // lazer's flow order: settings, back, [logo], play-submenu, top level.
        this.leftFlow = [
            { button: this.settingsButton, min: "top", max: "top" },
            { button: this.backButton, min: "play", max: "play" },
        ];
        this.rightFlow = [
            ...this.playButtons.map((button) => ({ button, min: "play" as const, max: "play" as const })),
            ...this.topButtons.map((button) => ({ button, min: "top" as const, max: "top" as const })),
        ];
        // Outer buttons first, so each button (and its shadow) sits above the next one out.
        for (const { button } of [...this.leftFlow, ...this.rightFlow].reverse()) {
            button.beatSource = () => g.music.beat();
            this.buttonLayer.addChild(button);
        }
        this.area.alpha = 0;
        this.band.scale.y = 0;
        this.area.addChild(this.band, this.buttonLayer);

        const flashTex = g.skin.tex("fadeRight");
        this.leftFlash = new Sprite(flashTex);
        this.rightFlash = new Sprite(flashTex);
        this.rightFlash.scale.x = -1;
        for (const f of [this.leftFlash, this.rightFlash]) {
            f.alpha = 0;
            f.blendMode = "add";
        }

        this.tickerTitle = label("", { size: 22, weight: "700", italic: true, shadow: true });
        this.tickerArtist = label("", {
            size: 15,
            weight: "600",
            italic: true,
            color: KangaColors.muted,
            shadow: true,
        });
        this.tickerTitle.anchor.set(1, 0);
        this.tickerArtist.anchor.set(1, 0);
        this.ticker.addChild(this.tickerTitle, this.tickerArtist);
        this.ticker.alpha = 0;

        this.versionText = label(`kosu · ${__BUILD_INFO__}`, { size: 12, weight: "600", color: Colors.white });
        this.versionText.alpha = VERSION_TEXT_ALPHA;
        this.versionText.anchor.set(1, 1);

        // The logo renders above the button area, so the buttons come out from under it.
        this.addChild(this.leftFlash, this.rightFlash, this.area, this.logo, this.ticker, this.versionText);
        this.eventMode = "passive";

        this.disposer.add(g.music.current.bind((n) => this.onTrack(n), true));
        // skin.ini MenuGlow: lazer's logo visualiser and side flash colour.
        this.disposer.add(
            menuSkin.bind((skin) => {
                const glow = skin?.config.menuGlow ?? DEFAULT_MENU_GLOW;
                this.logo.visualiser.tint = glow;
                this.leftFlash.tint = this.rightFlash.tint = glow;
            }, true)
        );
        this.disposer.add(g.input.pointerMoved.add(() => (this.idle = 0)));
    }

    // ------------------------------------------------------------------

    private onTrack(n: NowPlaying | null): void {
        if (!this.isCurrent) return;
        if (!n) return;
        this.showBackground(n);
        this.tickerTitle.text = n.title;
        this.tickerArtist.text = n.artist;
        fitText(this.tickerTitle, this._w / 2, n.title);
        fitText(this.tickerArtist, this._w / 2, n.artist);
        this.ticker.alpha = 0;
        this.ticker.x = this._w - 10 + TICKER_SLIDE_DISTANCE;
        tween(this.ticker, { alpha: 1, x: this._w - 10 }, { duration: 1000, ease: "OutQuint" });
        tween(this.ticker, { alpha: 0 }, { duration: 1000, delay: 5000 });
    }

    /**
     * kosu's default background (or the menu skin's menu-background). The
     * playing beatmap's stands in only when there is none: decided once the
     * default has loaded or failed to.
     */
    private showBackground(nowPlaying: NowPlaying | null): void {
        void this.game.skin.loadBackground().then(() => {
            if (!this.isCurrent) return;
            const background = this.game.background;
            if (background.hasDefaultTexture) {
                background.setDefault();
                background.setBlur(0, BACKGROUND_BLUR_MS);
            } else if (nowPlaying?.kind === "library") {
                void this.game.setBackgroundForSet(nowPlaying.set);
                background.setBlur(0, BACKGROUND_BLUR_MS);
            } else if (nowPlaying) {
                void this.game.setBackgroundForOnline(nowPlaying.sid);
                background.setBlur(ONLINE_COVER_BLUR, BACKGROUND_BLUR_MS);
            }
        });
    }

    private onLogo(): void {
        this.idle = 0;
        if (this.state === "initial") this.setState("top");
        else if (this.state === "top") this.setState("play");
        else if (this.state === "play") this.game.openSongSelect();
    }

    private setState(s: MenuState): void {
        if (s === this.state) return;
        const prev = this.state;
        this.state = s;
        this.idle = 0;
        const buttonsOn = s === "top" || s === "play";
        const delay = prev === "initial" ? BUTTONS_ENTER_DELAY_MS : 0;
        // lazer's ButtonSystem state sounds.
        if (s === "initial" && prev !== "exit") uiSounds()?.play("Menu/back-to-logo");
        else if (s === "top" && prev === "play") uiSounds()?.play("Menu/back-to-top");
        for (const f of [...this.leftFlow, ...this.rightFlow]) f.button.setState(this.buttonStateFor(f, s), { delay });
        tween(this.area, { alpha: buttonsOn ? 1 : 0 }, { duration: 300, ease: "None", delay });
        if (buttonsOn) tween(this.band, { scaleY: 1 }, { duration: 400, ease: "OutQuint", delay });
        else tween(this.band, { scaleY: 0 }, { duration: 300, ease: "InSine" });
        this.moveLogo(prev, true);
    }

    /** lazer MainMenuButton.UpdateState. */
    private buttonStateFor(f: FlowButton, s: MenuState): MenuButtonState {
        if (s === "initial" || s === "exit") return "contracted";
        const v = STATE_ORDER[s];
        if (v >= STATE_ORDER[f.min] && v <= STATE_ORDER[f.max]) return "expanded";
        return v < STATE_ORDER[f.min] ? "contracted" : "exploded";
    }

    private get bigLogoDiameter(): number {
        return Math.min(LOGO_DISC * this.menuScale, this._w / 2);
    }

    /**
     * Logo centre x in the button states. lazer offsets the flow by a
     * constant tuned for its four buttons; with ours, centre the top-level
     * group (settings | logo | play browse exit) instead.
     */
    private get logoButtonsX(): number {
        const facadeHalf = (LOGO_SPRITE * LOGO_TOP_SCALE * FACADE_SCALE) / 2;
        const left = facadeHalf - MENU_WEDGE + this.settingsButton.baseWidth;
        let right = facadeHalf - MENU_WEDGE;
        for (const b of this.topButtons) right += b.baseWidth - MENU_WEDGE;
        right += MENU_WEDGE;
        return this._w / 2 - ((right - left) / 2) * this.menuScale;
    }

    /** lazer ButtonSystem.updateLogoState. */
    private moveLogo(prev: MenuState, animate: boolean): void {
        const cy = this._h / 2;
        const centred = this.state === "initial" || this.state === "exit";
        const x = centred ? this._w / 2 : this.logoButtonsX;
        const scale = centred ? 1 : LOGO_TOP_SCALE;
        if (!animate) {
            tween(this.logo, { x, y: cy, scale }, { duration: 0 });
            return;
        }
        if (centred) {
            delay(
                this.area.alpha * LOGO_RETURN_DELAY_MS,
                () => {
                    if (this.state !== "initial" && this.state !== "exit") return;
                    // Exiting runs its own shrink-and-fade on the scale.
                    const centre = { x: this._w / 2, y: this._h / 2 };
                    const motion = { duration: 800, ease: "OutExpo" } as const;
                    if (this.state === "exit") tween(this.logo, centre, motion);
                    else tween(this.logo, { ...centre, scale: 1 }, motion);
                },
                this.logo
            );
        } else if (prev === "initial") {
            const impact = this.logo.scale.x > IMPACT_MIN_LOGO_SCALE;
            tween(this.logo, { x, y: cy, scale }, { duration: LOGO_SHRINK_MS, ease: "In" });
            delay(
                LOGO_SHRINK_MS,
                () => {
                    if (impact && (this.state === "top" || this.state === "play")) this.logo.impact(2);
                },
                this.logo
            );
        } else {
            tween(this.logo, { x, y: cy }, { duration: 0 });
            tween(this.logo, { scale }, { duration: 200, ease: "OutQuint" });
        }
    }

    protected override onResize(): void {
        this.layout();
    }

    /** Size-dependent layout (on resize). Button positions are per-frame, see layoutFlow. */
    private layout(): void {
        const w = this._w,
            h = this._h;
        // lazer's DrawSizePreservingFillContainer: 1024×768 target, minimum strategy.
        this.menuScale = scaleToReferenceScreen(w, h);
        this.logo.setDiameter(this.bigLogoDiameter);
        this.moveLogo(this.state, false);
        this.buttonLayer.scale.set(this.menuScale);
        const bandH = MENU_BUTTON_HEIGHT * this.menuScale;
        this.band
            .clear()
            .rect(-BAND_OVERHANG, -bandH / 2, w + 2 * BAND_OVERHANG, bandH)
            .fill({ color: KangaColors.background, alpha: BAND_ALPHA });
        const railHeight = RAIL_THICKNESS * this.menuScale;
        this.band.rect(-BAND_OVERHANG, -railHeight / 2, w + 2 * BAND_OVERHANG, railHeight).fill(railGradient());
        this.band.position.set(0, h / 2);
        const flashW = Math.min(SIDE_FLASH_MAX_WIDTH, w * SIDE_FLASH_WIDTH_SHARE);
        this.leftFlash.position.set(0, 0);
        this.leftFlash.width = flashW;
        this.leftFlash.height = h;
        this.rightFlash.position.set(w, 0);
        this.rightFlash.width = -flashW;
        this.rightFlash.height = h;
        this.ticker.position.set(w - 10, this.game.toolbarOffset + 10);
        this.tickerArtist.position.set(0, TICKER_ARTIST_OFFSET_Y);
        this.versionText.position.set(w - 10, h - VERSION_BOTTOM_MARGIN);
        this.layoutFlow();
    }

    /**
     * lazer's flow, recomputed from the current animated values: the logo
     * facade (0.74 × logo size, including its hover/press bounce) sits at
     * the logo's centre, buttons follow it at −WEDGE spacing on each side.
     */
    private layoutFlow(): void {
        const k = this.menuScale;
        this.buttonLayer.position.set(this.logo.x, this.logo.y);
        const logoSize = ((this.logo.diameter / LOGO_DISC_SCALE) * this.logo.scale.x) / k;
        const facadeHalf = (logoSize * FACADE_SCALE * this.logo.flowScale) / 2;
        const top = -MENU_BUTTON_HEIGHT / 2;
        let x = facadeHalf - MENU_WEDGE;
        for (const { button } of this.rightFlow) {
            button.sync();
            if (!button.present) continue;
            button.position.set(x, top);
            x += button.slotWidth - MENU_WEDGE;
        }
        x = -facadeHalf + MENU_WEDGE;
        for (let i = this.leftFlow.length - 1; i >= 0; i--) {
            const button = elementAt(this.leftFlow, i).button;
            button.sync();
            if (!button.present) continue;
            x -= button.slotWidth;
            button.position.set(x, top);
            x += MENU_WEDGE;
        }
    }

    // ------------------------------------------------------------------

    override onEntering(): void {
        this.game.background.setDim(BACKGROUND_DIM, ENTER_DIM_MS);
        this.alpha = 0;
        this.fadeIn(ENTER_FADE_MS);
        this.layout();
        this.logo.scale.set(ENTER_LOGO_SCALE);
        tween(this.logo, { scale: 1 }, { duration: 1500, ease: "OutElastic" });
        this.game.music.loopFromPreview = false;
        if (!this.game.music.current.value) {
            if (this.game.settings.menuMusic.value) void this.game.music.playRandom();
        } else this.onTrack(this.game.music.current.value);
        const launchSearch = this.game.takeLaunchSearch();
        if (launchSearch) this.game.listing.use((listing) => listing.search(launchSearch));
    }

    override onSuspending(): void {
        tween(this, { alpha: 0 }, { duration: 300 }).finished.then(() => {
            if (!this.isCurrent) this.visible = false;
        });
    }

    override onResuming(): void {
        this.visible = true;
        tween(this, { alpha: 1 }, { duration: 500 });
        this.game.background.setDim(BACKGROUND_DIM, RESUME_DIM_MS);
        this.game.music.loopFromPreview = false;
        const now = this.game.music.current.value;
        if (now) this.onTrack(now);
        if (!this.game.music.isPlaying && this.game.settings.menuMusic.value) {
            if (now?.kind === "library") void this.game.music.playSet(now.set);
            else void this.game.music.playRandom();
        }
        if (this.state === "initial") this.setState("top");
    }

    override onExiting(): number {
        tween(this, { alpha: 0 }, { duration: EXIT_FADE_MS });
        return EXIT_FADE_MS;
    }

    private doExit(): void {
        this.state = "exit";
        this.setState("initial");
        this.state = "exit";
        tween(this.logo, { scale: this.logo.scale.x * EXIT_LOGO_SHRINK, alpha: 0 }, { duration: 600, ease: "InQuad" });
        delay(EXIT_DELAY_MS, () => this.exit(), this);
    }

    override update(dt: number): void {
        const beat = this.game.music.beat();
        this.sinceBeatFlash += dt;
        let isBeat = false;
        if (beat.beatLength > 0 && beat.beatIndex !== this.lastBeat) {
            this.lastBeat = beat.beatIndex;
            isBeat = true;
        } else if (beat.beatLength === 0) {
            const lv = this.game.audio.getLevels();
            if (lv.bass > ONSET_MIN_BASS && this.sinceBeatFlash > ONSET_MIN_INTERVAL_MS) isBeat = true;
        }
        if (isBeat) {
            this.sinceBeatFlash = 0;
            const lv = this.game.audio.getLevels();
            const amp = Math.min(1, BEAT_BASE_STRENGTH + lv.overall);
            // Side flashes: alternate sides each beat, both in kiai (lazer MenuSideFlashes).
            const strength = (beat.kiai ? KIAI_SIDE_FLASH_ALPHA : SIDE_FLASH_ALPHA) * amp;
            const targets = beat.kiai
                ? [this.leftFlash, this.rightFlash]
                : [beat.beatIndex % 2 === 0 ? this.leftFlash : this.rightFlash];
            for (const f of targets) {
                f.alpha = strength;
                tween(
                    f,
                    { alpha: 0 },
                    {
                        duration: Math.max(
                            SIDE_FLASH_MIN_FADE_MS,
                            (beat.beatLength || DEFAULT_BEAT_LENGTH) * SIDE_FLASH_FADE_BEATS
                        ),
                        ease: "OutQuint",
                    }
                );
            }
            for (const f of this.rightFlow) f.button.onBeat(beat.beatLength);
            for (const f of this.leftFlow) f.button.onBeat(beat.beatLength);
        }
        // Runs after this frame's tweens: one pass from the current animated
        // widths/logo scale, so connected elements always move together.
        this.layoutFlow();
        if (this.state === "top" || this.state === "play") {
            this.idle += dt;
            if (this.idle > IDLE_RETURN_MS && !this.game.overlays.anyOpen) this.setState("initial");
        }
    }

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        this.idle = 0;
        if (action === "back") {
            if (this.state === "play") this.setState("top");
            else if (this.state === "top") this.setState("initial");
            else this.doExit();
            return true;
        }
        if (action === "select") {
            this.onLogo();
            return true;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return false;
        if (this.state === "initial" && (e.code === "Space" || e.code === "KeyP")) {
            this.setState("top");
            return true;
        }
        const pool =
            this.state === "play" ? [...this.playButtons, this.backButton] : [...this.topButtons, this.settingsButton];
        const hit = pool.find((b) => b.hotkeys.includes(e.code));
        if (hit) {
            hit.activate();
            return true;
        }
        return false;
    }
}
