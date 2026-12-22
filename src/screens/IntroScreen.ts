import { Container, Rectangle, Sprite, type Text, Texture } from "pixi.js";
import { Screen } from "@/app/Screen";
import { scaleToReferenceScreen } from "@/core/referenceScreen";
import { delay, tween } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { type Action, type KeyedText, withKeys } from "@/input/bindings";
import { MainMenuScreen } from "@/screens/MainMenuScreen";
import { OsuLogo } from "@/screens/menu/OsuLogo";
import { menuSkin } from "@/skin/MenuSkin";
import { loadMenuFonts } from "@/ui/fonts";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";

/** Tips name the current keys (they can be rebound). */
const TIPS: readonly KeyedText[] = [
    (keys) => `Press ${keys("toggleSettings")} anywhere to open settings.`,
    (keys) => `Press ${keys("toggleBeatmapListing")} to browse and download beatmaps.`,
    () => "Drag and drop .osz files anywhere to import them.",
    (keys) => `Press ${keys("toggleMods")} in song select to choose mods, ${keys("random")} for a random beatmap.`,
    () => "Alt + mouse wheel adjusts the volume from anywhere.",
    (keys) => `Hold ${keys("quickRetry")} during gameplay to quickly retry.`,
    () => "Try the WebGPU renderer in Settings → Graphics.",
    (keys) => `${keys("skip")} skips long intros during gameplay.`,
    () => "Type anywhere in song select to search your beatmaps.",
];

/**
 * Logo layout: raised this far (px) above the screen centre; its diameter is
 * the smallest of its share of the screen height, its share of the width,
 * and the cap (px).
 */
const LOGO_RAISE = 20;
const LOGO_HEIGHT_SHARE = 0.42;
const LOGO_WIDTH_SHARE = 0.4;
const LOGO_MAX_DIAMETER = 360;
/** Hint and welcome text sit this far (px) below the screen centre plus the logo's radius. */
const TEXT_GAP_BELOW_LOGO = 50;
/** The tip line's bottom edge, this far (px) above the screen bottom. */
const TIP_BOTTOM_MARGIN = 72;
/** Screen fade-in on entering, and fade-out when the main menu covers it (ms). */
const FADE_IN_DURATION = 800;
const FADE_OUT_DURATION = 400;
/** Starting scales the logo and the welcome text pop up to full size from. */
const LOGO_POP_IN_SCALE = 0.9;
const WELCOME_POP_IN_SCALE = 0.9;
/**
 * The hint breathing while it waits for a click: its alpha rises by at most
 * a full fade per HINT_FADE_IN_DURATION (ms), up to a sine wave around the
 * mid alpha with the given depth (0–1), at the given speed (radians per second).
 */
const HINT_FADE_IN_DURATION = 600;
const HINT_BREATH_MID_ALPHA = 0.55;
const HINT_BREATH_DEPTH = 0.45;
const HINT_BREATH_SPEED = 2.5;
/** lazer's IntroWelcome: the skin's welcome_text unfolds from scale (1, 0) to 1 over this long (ms), Easing.Out. */
const WELCOME_IMAGE_UNFOLD_DURATION = 400;
/** The welcome text's fade when the main menu takes over (ms). */
const WELCOME_FADE_OUT_DURATION = 300;
/** The logo's beat-pulse strength on the click. */
const WELCOME_IMPACT_STRENGTH = 3;
/** Time (ms) after the click before the main menu takes over. */
const MENU_PUSH_DELAY = 1100;
/** Coming back from the main menu: background dim settle time, and how long "see you next time!" holds (ms). */
const RESUME_DIM_DURATION = 600;
const FAREWELL_HOLD_DURATION = 1800;

/**
 * First screen (and the one the main menu exits back to). Browsers only
 * allow audio after a user gesture, so this doubles as osu!'s disclaimer /
 * "welcome" intro: click to unlock audio, then play the welcome sequence.
 */
export class IntroScreen extends Screen {
    override readonly catchesClicks = true;
    override readonly hideToolbar = true;
    override readonly allowOverlays = false;
    private logo!: OsuLogo;
    private hint!: Text;
    private welcome!: Text;
    /** The menu skin's welcome_text, in place of `welcome` (scaleY animates; the sprite holds the size). */
    private readonly welcomeImage = new Container();
    private readonly welcomeSprite = new Sprite();
    private disclaimer!: Text;
    private tip!: Text;
    private waiting = true;

    override load(): void {
        const g = this.game;
        this.logo = new OsuLogo(
            { hexagon: g.skin.tex("hexagonOutline"), glow: g.skin.tex("glow"), white: Texture.WHITE },
            {
                beat: () => g.music.beat(),
                levels: () => g.audio.getLevels(),
                fft: (out) => g.audio.getFrequencyData(out),
            }
        );
        this.logo.onClickLogo = () => this.begin();
        this.logo.visualiser.visible = false;
        this.hint = label(this.isTouch() ? "tap to start" : "click anywhere to start", {
            size: 20,
            weight: "600",
            color: KangaColors.foreground,
            letterSpacing: 2,
        });
        this.hint.anchor.set(ANCHOR_CENTRE);
        this.welcome = label("welcome", { size: 64, weight: "300", letterSpacing: 18 });
        this.welcome.anchor.set(ANCHOR_CENTRE);
        this.welcome.alpha = 0;
        this.welcomeSprite.anchor.set(ANCHOR_CENTRE);
        this.welcomeImage.addChild(this.welcomeSprite);
        this.welcomeImage.visible = false;
        this.disclaimer = label(
            "kosu is an unofficial, open-source osu!standard client that runs entirely in your browser.\nosu! is a trademark of ppy Pty Ltd. Beatmaps are provided by community mirrors.",
            { size: 13, weight: "500", color: KangaColors.muted, align: "center", lineHeight: 19 }
        );
        this.disclaimer.anchor.set(ANCHOR_CENTRE, 1);
        const tip = elementAt(TIPS, Math.floor(Math.random() * TIPS.length));
        this.tip = label(`Tip: ${withKeys(tip, this.game.input.bindings)}`, {
            size: 15,
            weight: "600",
            color: KangaColors.strokeTo,
        });
        this.tip.anchor.set(ANCHOR_CENTRE, 1);
        this.addChild(this.logo, this.hint, this.welcome, this.welcomeImage, this.disclaimer, this.tip);
        this.hitArea = new Rectangle(0, 0, 1, 1);
        this.on("pointertap", () => this.begin());
    }

    private isTouch(): boolean {
        return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    }

    protected override onResize(w: number, h: number): void {
        (this.hitArea as Rectangle).width = w;
        (this.hitArea as Rectangle).height = h;
        this.logo.position.set(w / 2, h / 2 - LOGO_RAISE);
        this.logo.setDiameter(Math.min(h * LOGO_HEIGHT_SHARE, w * LOGO_WIDTH_SHARE, LOGO_MAX_DIAMETER));
        this.hint.position.set(w / 2, h / 2 + this.logo.diameter / 2 + TEXT_GAP_BELOW_LOGO);
        this.welcome.position.set(w / 2, h / 2 + this.logo.diameter / 2 + TEXT_GAP_BELOW_LOGO);
        this.welcomeImage.position.copyFrom(this.welcome.position);
        this.sizeWelcomeImage();
        this.disclaimer.position.set(w / 2, h - 24);
        this.tip.position.set(w / 2, h - TIP_BOTTOM_MARGIN);
    }

    override onEntering(): void {
        this.game.background.setDim(1, 0);
        this.alpha = 0;
        this.fadeIn(FADE_IN_DURATION);
        this.showWaiting();
    }

    private showWaiting(): void {
        this.waiting = true;
        this.logo.scale.set(LOGO_POP_IN_SCALE);
        tween(this.logo, { scale: 1, alpha: 1 }, { duration: 1200, ease: "OutElastic" });
        this.hint.alpha = 0;
        tween(this.hint, { alpha: 1 }, { duration: 600, delay: 400 });
        tween(this.disclaimer, { alpha: 1 }, { duration: 600 });
        tween(this.tip, { alpha: 1 }, { duration: 600 });
    }

    override update(dt: number): void {
        if (this.waiting) {
            // Gentle breathing while waiting for the click.
            const seconds = performance.now() / MILLISECONDS_PER_SECOND;
            this.hint.alpha = Math.min(
                this.hint.alpha + dt / HINT_FADE_IN_DURATION,
                HINT_BREATH_MID_ALPHA + HINT_BREATH_DEPTH * Math.sin(seconds * HINT_BREATH_SPEED)
            );
        }
    }

    override onKey(_e: KeyboardEvent, action: Action | null): boolean {
        if (action === "back") return true;
        this.begin();
        return true;
    }

    private begin(): void {
        if (!this.waiting || !this.isCurrent) return;
        this.waiting = false;
        void this.game.audio.unlock();
        // An osu!stable skin's welcome sound replaces the logo's.
        this.game.uiSounds.play("Menu/osu-logo-select", { skin: ["welcome"] });
        tween(this.hint, { alpha: 0 }, { duration: 200 });
        tween(this.disclaimer, { alpha: 0 }, { duration: 400 });
        tween(this.tip, { alpha: 0 }, { duration: 400 });
        this.logo.impact(WELCOME_IMPACT_STRENGTH);
        this.showWelcome();
        tween(this.logo, { scale: 1.12 }, { duration: 1400, ease: "OutQuint" });
        if (this.game.settings.menuMusic.value) void this.game.music.playRandom();
        // The menu's titles are italic; that face loads after the intro shows.
        const fonts = loadMenuFonts();
        delay(
            MENU_PUSH_DELAY,
            () => {
                void fonts.then(() => {
                    if (!this.isCurrent) return;
                    tween(this.welcome, { alpha: 0 }, { duration: WELCOME_FADE_OUT_DURATION });
                    tween(this.welcomeImage, { alpha: 0 }, { duration: WELCOME_FADE_OUT_DURATION });
                    this.push(new MainMenuScreen());
                });
            },
            this
        );
    }

    /**
     * The welcome text after the click: the menu skin's welcome_text when it
     * has one (lazer's IntroWelcome, whose SkinnableSprite needs osu!supporter
     * there; kosu has no such gate), unfolding vertically; else kosu's label.
     * lazer centres it on the screen, where kosu's logo stays, so it takes
     * the label's place below the logo.
     */
    private showWelcome(): void {
        const image = menuSkin.value?.texture("welcome_text") ?? null;
        this.welcomeImage.visible = image !== null;
        this.welcome.alpha = 0;
        if (image) {
            this.welcomeSprite.texture = image.texture;
            this.sizeWelcomeImage();
            this.welcomeImage.alpha = 1;
            this.welcomeImage.scale.set(1, 0);
            tween(this.welcomeImage, { scaleY: 1 }, { duration: WELCOME_IMAGE_UNFOLD_DURATION, ease: "Out" });
            return;
        }
        this.welcome.scale.set(WELCOME_POP_IN_SCALE);
        tween(this.welcome, { alpha: 1, scale: 1 }, { duration: 1000, ease: "OutQuint" });
    }

    /** How far the skin's welcome_text has unfolded (0–1), or null while kosu's own label shows it. */
    get skinWelcomeUnfold(): number | null {
        return this.welcomeImage.visible ? this.welcomeImage.scale.y : null;
    }

    /** welcome_text in skin units (@2x at half), in lazer's 1024×768 space fitted to the screen. */
    private sizeWelcomeImage(): void {
        const image = menuSkin.value?.texture("welcome_text");
        if (!image) return;
        this.welcomeSprite.scale.set(image.scale * scaleToReferenceScreen(this.w, this.h));
    }

    override onSuspending(): void {
        this.fadeOut(FADE_OUT_DURATION);
    }

    /** Returning from the main menu's Exit: lazer's "see you next time". */
    override onResuming(): void {
        this.visible = true;
        this.game.background.setDim(1, RESUME_DIM_DURATION);
        this.game.music.pause();
        this.alpha = 1;
        this.welcome.text = "see you next time!";
        this.game.uiSounds.playSkin(["seeya"]);
        this.welcome.alpha = 0;
        tween(this.welcome, { alpha: 1 }, { duration: 600 });
        this.logo.alpha = 0;
        delay(
            FAREWELL_HOLD_DURATION,
            () => {
                tween(this.welcome, { alpha: 0 }, { duration: 500 });
                this.welcome.text = "welcome";
                this.showWaiting();
            },
            this
        );
    }
}
