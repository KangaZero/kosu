import { Container, Graphics, Texture } from "pixi.js";
import { App } from "@/app/App";
import { BackgroundManager } from "@/app/BackgroundManager";
import { type ArtSource, artKey, loadBeatmapArt, onlineArt } from "@/app/beatmapArt";
import { Cursor, type CursorTextures, setOsCursorVisible } from "@/app/Cursor";
import { cursorVisibility } from "@/app/cursorPolicy";
import { FpsCounter } from "@/app/FpsCounter";
import { toggleDocumentFullscreen } from "@/app/fullscreen";
import { type GlobalShortcut, runGlobalShortcut } from "@/app/globalShortcuts";
import { LazyOverlay } from "@/app/LazyOverlay";
import type * as Deferred from "@/app/lazy";
import { MusicController } from "@/app/MusicController";
import { type Overlay, OverlayManager } from "@/app/Overlay";
import { ProfileManager } from "@/app/Profile";
import { type Screen, ScreenStack } from "@/app/Screen";
import { TAB_ICON_SELECTOR, TabIcon } from "@/app/TabIcon";
import { UserData } from "@/app/UserData";
import { UserStatistics } from "@/app/UserStatistics";
import { AudioEngine } from "@/audio/AudioEngine";
import { resolveAssetUrl } from "@/audio/base";
import { MusicTrack } from "@/audio/MusicTrack";
import { PreviewPlayer } from "@/audio/PreviewPlayer";
import { SampleBank } from "@/audio/SampleBank";
import { LATER_UI_SAMPLES, UISounds } from "@/audio/UISounds";
import { BeatmapLibrary, type LibrarySet } from "@/beatmap/Library";
import type { DifficultySummary } from "@/beatmap/types";
import { loadPack, packFetch } from "@/core/assetPacks";
import { Bindable } from "@/core/Bindable";
import { downloadBlob } from "@/core/download";
import { frame } from "@/core/frame";
import { afterNextFrame, whenIdle } from "@/core/idle";
import { type ModSet, modSettingsOf, NO_MODS, sanitizeMods, sortedMods } from "@/gameplay/mods";
import { decodeReplay, type ReplayInfo } from "@/gameplay/replay/Replay";
import { DEFAULT_MECHANICS } from "@/gameplay/scoring/mechanics";
import { TextureCache } from "@/graphics/textures";
import { resolveBindings } from "@/input/bindings";
import { InputManager, KeyPriority } from "@/input/InputManager";
import { openFileDialog } from "@/input/PointerLock";
import { pointerLockWanted } from "@/input/pointerLockPolicy";
import { TextInputProxy } from "@/input/TextInputProxy";
import { LANGUAGE_PARAM, languageUrl, resolveLocale, setActiveLocale } from "@/localisation";
import { BeatmapApi } from "@/online/BeatmapApi";
import { ALWAYS_BUNDLED, bundledSelection } from "@/online/bundled";
import { DownloadManager, type DownloadTask } from "@/online/Downloader";
import { type OnlineSet, resolveProviders } from "@/online/providers";
import type { BeatmapListingOverlay } from "@/overlays/BeatmapListingOverlay";
import { DialogOverlay } from "@/overlays/DialogOverlay";
import { NowPlayingOverlay } from "@/overlays/NowPlayingOverlay";
import { NotificationOverlay } from "@/overlays/notifications/NotificationOverlay";
import { type Notification, NotificationManager } from "@/overlays/notifications/Notifications";
import { ToastTray } from "@/overlays/notifications/ToastTray";
import type { ProfileMode, ProfileOverlay } from "@/overlays/profile/ProfileOverlay";
import type { LocalRankingsOverlay } from "@/overlays/rankings/LocalRankingsOverlay";
import type { SettingsOverlay } from "@/overlays/settings/SettingsOverlay";
import { Toolbar } from "@/overlays/Toolbar";
import { VolumeOverlay, wheelSteps } from "@/overlays/VolumeOverlay";
import { IntroScreen } from "@/screens/IntroScreen";
import { MainMenuScreen } from "@/screens/MainMenuScreen";
import { GameSettings } from "@/settings/Settings";
import { menuSkin } from "@/skin/MenuSkin";
import { Skin } from "@/skin/Skin";
import { DEFAULT_SKIN_URL, SkinManager } from "@/skin/SkinManager";
import { Favourites } from "@/storage/Favourites";
import { databaseClosed, openAppDatabase } from "@/storage/idb";
import { KnownVideos } from "@/storage/KnownVideos";
import { PlayLog } from "@/storage/PlayLog";
import { type ScoreRecord, ScoreStore } from "@/storage/ScoreStore";
import { safeLocalStorage } from "@/storage/safeStorage";
import { UserStore } from "@/storage/UserStore";
import { installBitmapFonts, loadFonts, loadMenuFonts, warmBitmapFonts } from "@/ui/fonts";
import { LoadingSpinner } from "@/ui/LoadingSpinner";
import { REDUCED_MOTION_QUERY, reducedMotion, syncReducedMotion } from "@/ui/motion";
import { TapGuard } from "@/ui/TapGuard";
import { TooltipLayer } from "@/ui/Tooltip";
import { Colors } from "@/ui/theme";
import type { UIComponent } from "@/ui/UIComponent";
import { installUIContext } from "@/ui/UIContext";

/** Radius of the spinner shown while fonts and the skin load, px. */
const BOOT_SPINNER_RADIUS = 18;
/** Beatmap covers kept in the shared texture cache. */
const COVER_CACHE_SIZE = 150;
/** A deferred load still running after this long (ms) shows a "Loading the game…" notification. */
const SLOW_LOAD_NOTICE_MS = 400;
/** The FPS counter's distance (px) from the bottom-right corner. */
const FPS_COUNTER_MARGIN = 8;
/** osu!'s virtual screen height: a playfield unit is the screen height over this. */
const VIRTUAL_SCREEN_HEIGHT = 480;

export interface Selection {
    set: LibrarySet;
    diff: DifficultySummary;
}

/**
 * The game root (osu!'s OsuGame): owns every service and global overlay,
 * routes global shortcuts and exposes the high-level flows screens use
 * (import, download, play). Screens get it injected by the ScreenStack.
 */
export class Game {
    readonly textInput = new TextInputProxy();
    readonly input: InputManager;
    readonly audio = new AudioEngine();
    readonly samples: SampleBank;
    readonly uiSounds: UISounds;
    readonly preview: PreviewPlayer;
    readonly library = new BeatmapLibrary();
    /** Every local user's scores; the old site's history goes to whoever plays once the users have loaded. */
    /** Every local user's attempts (passes, fails and quits), which the profile statistics count. */
    readonly plays = new PlayLog(openAppDatabase());
    readonly scores = new ScoreStore(openAppDatabase(), async () => {
        await this.profile.init();
        return this.profile.currentId;
    });
    readonly favourites = new Favourites();
    readonly knownVideos = new KnownVideos();
    readonly api: BeatmapApi;
    readonly downloads: DownloadManager;
    readonly music: MusicController;
    readonly notifications = new NotificationManager();
    readonly background: BackgroundManager;
    readonly screens: ScreenStack;
    readonly overlays = new OverlayManager();
    readonly covers = new TextureCache(COVER_CACHE_SIZE);
    readonly cursor: Cursor;
    readonly tooltips: TooltipLayer;
    readonly fps: FpsCounter;
    /** Plays the favicon's beat pulse; null when the page has no SVG icon link. */
    readonly tabIcon: TabIcon | null;

    /** Selected mods (persisted through settings). */
    readonly mods = new Bindable<ModSet>(NO_MODS);
    /** Beatmap selected in song select (drives music + background). */
    readonly selection = new Bindable<Selection | null>(null);
    readonly toolbarVisible = new Bindable(true);

    readonly toolbar: Toolbar;
    readonly toasts: ToastTray;
    /** Built on first use or in idle time after the menu shows (see LazyOverlay). */
    readonly settingsOverlay: LazyOverlay<SettingsOverlay>;
    readonly listing: LazyOverlay<BeatmapListingOverlay>;
    readonly notificationOverlay: NotificationOverlay;
    readonly nowPlaying: NowPlayingOverlay;
    readonly volume: VolumeOverlay;
    readonly dialog: DialogOverlay;
    /** The local player's name, picture and banner. */
    readonly profile: ProfileManager;
    /** The current user's statistics, recomputed as they play (watched from boot). */
    readonly statistics: UserStatistics;
    /** Export and import of local users (the profile's data menu). */
    readonly userData: UserData;
    readonly profileOverlay: LazyOverlay<ProfileOverlay>;
    /** Local rankings: every local user's pp, accuracy and plays (plan PR 4). */
    readonly rankingsOverlay: LazyOverlay<LocalRankingsOverlay>;

    private readonly popupBlockers = new Map<UIComponent, { blocker: Graphics; keyOff: () => void }>();
    readonly startedAt = Date.now();

    /**
     * Startup, kept to what the intro draws: the upright UI font, the icon
     * font and the menu cursor (index.html preloads the fonts, so they
     * download alongside the scripts). The audio output, menu background,
     * default skin, UI sounds, italic font and the deferred code chunk
     * follow once the intro is on screen (startDeferred, afterMenu).
     */
    /**
     * Round 7's seeding: each user without attempts yet gets one per saved
     * passed score, so their statistics don't start from zero. In the
     * background after boot; a failure only leaves the log unseeded.
     */
    private async seedPlayLog(): Promise<void> {
        try {
            for (const user of this.profile.users.value) {
                await this.plays.seedFromScores(user.id, await this.scores.forUser(user.id));
            }
        } catch (error) {
            console.error("[plays] seeding from saved scores failed", error);
        }
    }

    static async boot(host: HTMLElement): Promise<Game> {
        const settings = new GameSettings();
        settings.load();
        // Before any UI is built: every label reads its strings once (a language change applies on reload).
        const locale = resolveLocale({
            param: new URLSearchParams(window.location.search).get(LANGUAGE_PARAM),
            saved: settings.language.value,
            browser: navigator.languages,
        });
        setActiveLocale(locale);
        document.documentElement.lang = locale;
        const assets = Promise.all([loadFonts(), Cursor.loadTextures()]);
        assets.catch(() => {
            /* awaited below */
        });
        const app = new App();
        await app.init({
            host,
            preference: settings.renderer.value,
            resolutionScale: settings.resolutionScale.value,
            antialias: settings.antialias.value,
            lowLatency: settings.lowLatency.value,
        });
        const loading = showBootSpinner(app);
        const skin = new Skin();
        const skins = new SkinManager();
        const [, cursorTextures] = await assets;
        skin.load();
        installBitmapFonts(app.renderer.resolution);
        loading.destroy();
        const game = new Game(app, settings, skin, skins, cursorTextures);
        await game.start();
        return game;
    }

    /**
     * `skin` holds the UI's own textures (shapes, glows, fades); `skins`
     * the osu!-format gameplay skins (default, selected, beatmap).
     */
    private constructor(
        readonly app: App,
        readonly settings: GameSettings,
        readonly skin: Skin,
        readonly skins: SkinManager,
        cursorTextures: CursorTextures
    ) {
        this.input = new InputManager(app, this.textInput);
        settings.keyBindings.bind((v) => (this.input.bindings = resolveBindings(v)), true);
        // One pack download each instead of a request per sound (see tools/assetPacks.ts).
        this.samples = new SampleBank(this.audio, {
            fetcher: packFetch("default-hitsounds", resolveAssetUrl(DEFAULT_SKIN_URL)),
        });
        const uiBase = resolveAssetUrl("assets/samples/");
        const [menuPack, laterPack] = [packFetch("ui-samples", uiBase), packFetch("result-samples", uiBase)];
        this.uiSounds = new UISounds(this.audio, (url) =>
            (LATER_UI_SAMPLES.test(url.slice(uiBase.length)) ? laterPack : menuPack)(url)
        );
        this.preview = new PreviewPlayer(this.audio);
        const providers = () => resolveProviders(settings.browseProvider.value, settings.downloadProvider.value);
        this.api = new BeatmapApi(providers);
        this.downloads = new DownloadManager(providers);
        this.music = new MusicController(this.audio, this.preview, this.library);
        // With skins in menus, a skin's menu-background stands in for kosu's own (like osu!stable).
        this.background = new BackgroundManager(
            app.renderer,
            () => menuSkin.value?.texture("menu-background")?.texture ?? skin.defaultBackground
        );
        // 'default:none' until kosu's background has loaded (it follows the intro), so it then fades in.
        this.background.defaultKey = () =>
            menuSkin.value?.texture("menu-background")
                ? `default:${skins.currentInfo.value?.id ?? "skin"}`
                : skin.defaultBackground === Texture.EMPTY
                  ? "default:none"
                  : "default";
        this.screens = new ScreenStack(this);
        this.tooltips = new TooltipLayer(
            () => this.input.pointer,
            () => ({ width: app.width, height: app.height })
        );
        // The gameplay cursor and trail come from the osu! skins (selected → default).
        this.cursor = new Cursor(cursorTextures, skins, (x, y) => app.toLogical(x, y));
        const lock = this.input.pointerLock;
        this.cursor.virtualPointer = () => (lock.virtual ? lock.pointer : null);
        lock.moved.add((x, y) => this.cursor.addSample(x, y));
        this.fps = new FpsCounter(app.loop.stats);

        const tapGuard = new TapGuard();
        tapGuard.watch(window);
        installUIContext({
            popupLayer: app.popupLayer,
            popups: {
                open: (menu, close) => this.openPopup(menu, close),
                close: (menu) => this.closePopup(menu),
            },
            keys: {
                popup: (consumer) => this.input.pushKeyHandler((event) => consumer(event), KeyPriority.popup),
                capture: (consumer) => this.input.pushKeyHandler((event) => consumer(event), KeyPriority.capture),
            },
            tapGuard,
            tooltips: this.tooltips,
            sounds: this.uiSounds,
            textInput: this.textInput,
            viewport: () => ({ width: app.width, height: app.height }),
            pointer: () => this.input.pointer,
        });

        app.backgroundLayer.addChild(this.background.root);
        app.tooltipLayer.addChild(this.tooltips);
        app.cursorLayer.addChild(this.cursor);
        app.debugLayer.addChild(this.fps);

        // Placeholders keep the deferred overlays' stacking order.
        const listingSlot = new Container();
        const settingsSlot = new Container();
        const profileSlot = new Container();
        const rankingsSlot = new Container();
        this.listing = this.lazyOverlay(listingSlot, (m, g) => new m.BeatmapListingOverlay(g));
        this.settingsOverlay = this.lazyOverlay(settingsSlot, (m, g) => new m.SettingsOverlay(g));
        this.notificationOverlay = this.overlays.register(new NotificationOverlay(this));
        this.nowPlaying = this.overlays.register(new NowPlayingOverlay(this));
        this.profile = new ProfileManager(
            settings,
            new UserStore(openAppDatabase),
            () => this.screens.current?.userBusyReason ?? null
        );
        this.profile.userRemoved.add((id) => {
            this.scores.removeUser(id);
            this.plays.removeUser(id);
        });
        this.scores.cleared.add(() => this.plays.forgetAll());
        this.statistics = new UserStatistics({ user: this.profile.current, plays: this.plays, scores: this.scores });
        this.userData = new UserData({
            profile: this.profile,
            scores: this.scores,
            plays: this.plays,
            settings,
            database: openAppDatabase,
            beatmaps: (scoreKey) => this.library.beatmapForScoreKey(scoreKey),
        });
        this.profile.pictureUnreadable.add((user, kind) => {
            const picture = kind === "avatar" ? "profile picture" : "banner";
            const owner = user.id === this.profile.current.value?.id ? "Your" : `${user.name}'s`;
            this.notifications.warning(`${owner} ${picture} couldn't be loaded. Upload it again from Edit profile.`);
        });
        this.profileOverlay = this.lazyOverlay(profileSlot, (modules, game) => new modules.ProfileOverlay(game));
        this.rankingsOverlay = this.lazyOverlay(
            rankingsSlot,
            (modules, game) => new modules.LocalRankingsOverlay(game)
        );
        this.dialog = this.overlays.register(new DialogOverlay(this));
        app.overlayLayer.addChild(
            listingSlot,
            settingsSlot,
            this.notificationOverlay,
            this.nowPlaying,
            profileSlot,
            rankingsSlot,
            this.dialog
        );
        this.volume = new VolumeOverlay(this);

        // The toolbar mirrors overlay state, so it is built after them.
        this.toolbar = new Toolbar(this);
        app.toolbarLayer.addChild(this.toolbar);
        this.toasts = new ToastTray(this.notifications);
        // Gameplay screens draw their own cursor; lazer shows no notification toasts over them.
        this.toasts.suppressed = () => this.screens.current?.showMenuCursor === false;
        app.toastLayer.addChild(this.toasts, this.volume);

        this.bindSettings();
        // The tab icon's beat pulse (after bindSettings: it reads the resolved reduced motion).
        // A page without the SVG icon link has nothing to animate.
        const iconLink = document.querySelector<HTMLLinkElement>(TAB_ICON_SELECTOR);
        this.tabIcon = iconLink ? new TabIcon(iconLink, this.music, this.settings, reducedMotion) : null;
        this.bindGlobalInput();
        app.resized.add((w, h) => this.resize(w, h));
        app.frame.add((dt) => this.update(dt));
        this.resize(app.width, app.height);
    }

    // ------------------------------------------------------------------
    // Boot
    // ------------------------------------------------------------------

    private async start(): Promise<void> {
        if (this.app.fellBackFrom === "webgpu") {
            this.notifications.warning("WebGPU is not available in this browser, so WebGL is being used instead.");
        }
        MusicTrack.diagnostics.add((msg) => this.notifications.warning(msg));
        databaseClosed.once(() =>
            this.notifications.warning("kosu was updated in another tab. Reload this page to keep saving.")
        );
        this.downloads.added.add((task) => this.trackDownload(task));
        // The intro's click plays a UI sound: that pack downloads first (decoded in startDeferred).
        const uiSamples = loadPack("ui-samples");
        await Promise.all([
            this.library.init().catch((e) => console.error("library init failed", e)),
            this.scores.init().catch((e) => console.error("score store init failed", e)),
            this.favourites.init().catch((e) => console.error("favourites init failed", e)),
            this.knownVideos.init().catch((e) => console.error("video registry init failed", e)),
            this.profile.init().catch((e) => console.error("profile init failed", e)),
            this.plays.init().catch((error) => console.error("play log init failed", error)),
        ]);
        // Statistics are watched once seeding settles (seedPlayLog never rejects): each seeded entry would
        // otherwise recompute them. Game lives as long as the page, so the watch is never undone.
        void this.seedPlayLog().then(() => this.statistics.watch());
        this.warnWhenStorageIsTemporary((await openAppDatabase()).persistent);
        // Imported skins and the selected one load in the background (applies from the next play).
        void this.skins.attach(this).catch((e) => console.error("skin store init failed", e));
        this.background.setDefault();
        this.screens.push(new IntroScreen());
        // Boot timing marks (the intro is interactive from here; see also afterMenu).
        performance.mark("kosu:intro");
        this.handleLaunchParams();
        this.library.imported.add((set) => this.queueStarLookup(set));
        for (const set of this.library.sets) this.queueStarLookup(set);
        // First-launch songs are big downloads: after the sounds the intro needs.
        void uiSamples.then(() => this.fetchBundledBeatmaps());
        afterNextFrame(() => this.startDeferred(uiSamples));
        const off = this.screens.changed.add(() => {
            if (!(this.screens.current instanceof MainMenuScreen)) return;
            off();
            this.afterMenu();
        });
    }

    /**
     * One warning when saves won't outlive the tab: the browser blocks site
     * storage (localStorage or IndexedDB), or refuses a write later on.
     */
    private warnWhenStorageIsTemporary(appDatabasePersistent: boolean): void {
        const warn = () =>
            this.notifications.warning(
                "This browser isn't letting kosu save, so changes last only until this tab closes."
            );
        if (!appDatabasePersistent || !safeLocalStorage.isPersistent()) warn();
        else safeLocalStorage.degraded.once(warn);
    }

    /**
     * Once the intro is on screen: open the audio output (a long task,
     * kept off the first frame; the intro's click would open it anyway)
     * and decode the menus' UI sounds. Downloads go in order of need: those
     * sounds and the italic face (the menu waits for it), then the menu
     * background, then the default skin (cursor trail, gameplay).
     */
    private startDeferred(uiSamples: Promise<unknown>): void {
        this.audio.start();
        void this.uiSounds.load(undefined, (name) => !LATER_UI_SAMPLES.test(name));
        void loadMenuFonts();
        this.essentials = uiSamples
            .then(() => this.skin.loadBackground())
            .then(() => {
                if (this.background.showingDefault) this.background.setDefault();
                return this.skins.loadDefault();
            })
            .catch((e) => console.error("default skin failed to load", e));
    }

    /** startDeferred's downloads; gameplay's own wait for them (they share the bandwidth). */
    private essentials: Promise<unknown> = Promise.resolve();

    /**
     * The main menu is up: in idle time, finish the counter font atlas,
     * load the deferred code chunk and build its overlays (so they open
     * instantly), then the hitsounds and the rest of gameplay's assets.
     */
    private afterMenu(): void {
        performance.mark("kosu:menu");
        const warm = (): void => {
            if (!warmBitmapFonts()) whenIdle(warm);
        };
        whenIdle(
            warm,
            () => this.deferredModules(),
            () => this.listing.load(),
            () => this.settingsOverlay.load(),
            () => this.profileOverlay.load(),
            () => void this.essentials.then(() => this.gameplayAssets())
        );
    }

    // ------------------------------------------------------------------
    // Deferred code (lazy.ts)
    // ------------------------------------------------------------------

    private deferred: typeof Deferred | null = null;
    private deferredLoad: Promise<typeof Deferred> | null = null;

    /** The deferred chunk (overlays, song select, gameplay, skin editor); loads once. */
    deferredModules(): Promise<typeof Deferred> {
        this.deferredLoad ??= import("@/app/lazy").then(
            (m) => (this.deferred = m),
            (e: unknown) => {
                this.deferredLoad = null;
                throw e;
            }
        );
        return this.deferredLoad;
    }

    private gameplayReady = false;

    /** What gameplay needs beyond the menus: default skin, Venera, hitsounds (not waited for). */
    private gameplayAssets(): Promise<unknown> {
        void this.samples.load().catch((e) => console.warn("hitsounds failed to load", e));
        void this.uiSounds.load();
        return Promise.all([this.skins.loadDefault(), this.skin.loadDeferred()]).then(
            () => (this.gameplayReady = true)
        );
    }

    /**
     * Run `fn` with the deferred modules: at once when they're in (the
     * usual case, as the menu loads them), else after loading them (with
     * gameplay's assets when `gameplay`), unless the screen changed meanwhile.
     */
    private withDeferred(fn: (m: typeof Deferred) => void, gameplay = false): void {
        if (this.deferred && (!gameplay || this.gameplayReady)) {
            fn(this.deferred);
            return;
        }
        const from = this.screens.current;
        // Normally a moment; on a slow connection, say why nothing happened yet.
        let note: Notification | null = null;
        const slow = setTimeout(() => {
            note = this.notifications.progress("Loading the game…");
            note.progress.value = NaN;
        }, SLOW_LOAD_NOTICE_MS);
        Promise.all([this.deferredModules(), gameplay ? this.gameplayAssets() : null])
            .then(
                ([m]) => {
                    if (this.screens.current === from) fn(m);
                },
                (e) => this.deferredFailed(e)
            )
            .finally(() => {
                clearTimeout(slow);
                note?.dismiss();
            });
    }

    private deferredFailed(e: unknown): void {
        console.error("deferred load failed", e);
        this.notifications.error("Part of kosu failed to load. Check your connection and try again.");
    }

    private lazyOverlay<T extends Overlay>(
        slot: Container,
        make: (m: typeof Deferred, game: Game) => T
    ): LazyOverlay<T> {
        return this.overlays.track(
            new LazyOverlay<T>(
                async () => {
                    const overlay = make(await this.deferredModules(), this);
                    this.overlays.register(overlay);
                    slot.addChild(overlay);
                    return overlay;
                },
                (overlay) => overlay.resize(this.app.width, this.app.height),
                (e) => this.deferredFailed(e)
            )
        );
    }

    /**
     * First launch (or an empty library): download a few Featured Artist
     * sets, like osu!lazer, so menus have real songs to play. Sets already
     * in the library are skipped; one at a time, so the first is ready fast.
     */
    private async fetchBundledBeatmaps(): Promise<void> {
        const s = this.settings;
        // Already fetched: still pick up always-included maps added since (once each).
        const sets =
            s.bundledBeatmapsFetched.value && this.library.sets.length > 0
                ? ALWAYS_BUNDLED.filter((b) => !s.bundledSeen.value.includes(b.sid) && !this.library.getOnline(b.sid))
                : bundledSelection();
        let any = false;
        for (const set of sets) {
            const lib = await this.downloadSet(set, { video: false });
            if (!lib) continue;
            any = true;
            // Nothing playing yet (empty library until now): start this one.
            if (!this.music.current.value && s.menuMusic.value && this.screens.current?.showMenuCursor) {
                void this.music.playSet(lib, { fromPreview: true, fadeInMs: 1000 });
            }
        }
        if (any) s.bundledBeatmapsFetched.value = true;
        // Remember what was offered, so deleting a map doesn't make it come back.
        s.bundledSeen.value = [...new Set([...s.bundledSeen.value, ...ALWAYS_BUNDLED.map((b) => b.sid)])];
    }

    // ------------------------------------------------------------------
    // Star ratings
    // ------------------------------------------------------------------

    private readonly starQueue = new Set<string>();
    /** Imports of finished downloads, by online set id. */
    private readonly imports = new Map<number, Promise<LibrarySet | null>>();
    private starWorker: Promise<void> | null = null;

    /**
     * Imports carry a local star estimate; submitted sets get the mirror's
     * official ratings instead (one request at a time, in the background).
     */
    private queueStarLookup(set: LibrarySet): void {
        if (!set.onlineSetId || set.difficulties.every((d) => d.starSource === "online")) return;
        this.starQueue.add(set.key);
        this.starWorker ??= this.runStarLookups().finally(() => (this.starWorker = null));
    }

    private async runStarLookups(): Promise<void> {
        // A Set iterator also visits keys queued while it runs.
        for (const key of this.starQueue) {
            this.starQueue.delete(key);
            const set = this.library.get(key);
            if (!set?.onlineSetId) continue;
            try {
                const diffs = await this.api.difficulties(set.onlineSetId);
                if (diffs.length) await this.library.setStars(key, new Map(diffs.map((d) => [d.bid, d.stars])));
            } catch {
                /* offline or unknown to the mirror: stars stay unknown */
            }
        }
    }

    /** Old site links (search.html?q=…, ?sid=…) open the beatmap listing with that search. */
    private handleLaunchParams(): void {
        const params = new URLSearchParams(window.location.search);
        this.launchSearch = params.get("q") || params.get("search") || params.get("sid") || null;
    }

    private launchSearch: string | null = null;

    /** The launch link's search, handed out once (to the first main menu). */
    takeLaunchSearch(): string | null {
        const search = this.launchSearch;
        this.launchSearch = null;
        return search;
    }

    // ------------------------------------------------------------------
    // Settings → systems
    // ------------------------------------------------------------------

    private bindSettings(): void {
        const s = this.settings;
        // The address bar names the picked language, so a reload (or a shared link) opens in it.
        s.language.changed.add((locale) => {
            if (locale !== null) history.replaceState(history.state, "", languageUrl(window.location.href, locale));
        });
        const volumes = () =>
            this.audio.setVolumes({
                master: s.masterVolume.value,
                music: s.musicVolume.value,
                effects: s.effectsVolume.value,
            });
        s.masterVolume.bind(volumes);
        s.musicVolume.bind(volumes);
        s.effectsVolume.bind(volumes, true);
        s.uiSounds.bind((v) => (this.uiSounds.enabled = v), true);
        s.uiScale.bind((v) => this.app.setUiScale(v), true);
        s.resolutionScale.bind((v) => this.app.setResolutionScale(v));
        s.frameLimit.bind((v) => this.app.setFrameLimit(v), true);
        s.uncappedInMenus.bind((v) => this.app.loop.setUncappedInMenus(v), true);
        s.showFps.bind((v) => (this.fps.visible = v), true);
        syncReducedMotion(s.reduceMotion, window.matchMedia(REDUCED_MOTION_QUERY), reducedMotion);
        const applyParallax = (): void => {
            this.background.parallaxEnabled = s.parallax.value && !reducedMotion.value;
        };
        s.parallax.bind(applyParallax);
        reducedMotion.bind(applyParallax, true);
        s.menuCursorSize.bind((v) => {
            this.cursor.menu.setCursorSize(v);
            this.cursor.menuSkinned.userScale = v;
        }, true);
        s.cursorSize.bind((v) => (this.cursor.gameplay.userScale = v), true);
        s.autoCursorSize.bind((v) => (this.cursor.gameplay.autoSize = v), true);
        s.cursorTrail.bind((v) => this.cursor.gameplay.setTrailEnabled(v), true);
        s.cursorRipples.bind((v) => (this.cursor.gameplay.ripplesEnabled = v), true);
        s.cursorExpand.bind(
            (v) => (this.cursor.gameplay.expandEnabled = this.cursor.menuSkinned.expandEnabled = v),
            true
        );
        s.cursorRotation.bind((v) => (this.cursor.menu.rotationEnabled = v), true);
        s.hardwareCursor.bind(() => this.updateCursorVisibility(), true);
        s.gameplayCursorDuringTouch.bind(() => this.updateCursorVisibility());
        s.menuMusic.bind((v) => {
            this.music.enabled = v;
            // Turned on in the main menu with nothing playing: start now, not on the next visit.
            if (v && !this.music.isPlaying && this.screens.current instanceof MainMenuScreen)
                void this.music.playRandom();
        }, true);
        // Renderer, antialiasing and low latency apply to a new renderer: say so only while they differ.
        for (const b of [s.renderer, s.antialias, s.lowLatency] as const) {
            b.bind(() => (this.settings.restartRequired.value = this.needsRestart()));
        }
        this.mods.value = sanitizeMods(s.selectedMods.value, s.modSettings.value);
        this.mods.bind((m) => {
            s.selectedMods.value = sortedMods(m);
            s.modSettings.value = modSettingsOf(m);
        });
        this.input.lastPointerKind.bind(() => this.updateCursorVisibility());
        this.input.pointerMoved.once(() => this.updateCursorVisibility());
        this.library.changed.add(() => this.onLibraryChanged());
        // osu!stable-style skinned menus: the selected skin while "Use skin in menus" is on.
        const syncMenuSkin = () => (menuSkin.value = s.skinInMenus.value ? this.skins.current.value : null);
        s.skinInMenus.bind(syncMenuSkin);
        this.skins.current.bind(syncMenuSkin, true);
        this.uiSounds.skinSamples = (name) => menuSkin.value?.sample(name);
        menuSkin.bind(() => {
            if (this.background.showingDefault) this.background.setDefault();
        });
    }

    /** Settings that only apply to a new renderer differ from what this one was created with. */
    private needsRestart(): boolean {
        const s = this.settings,
            a = this.app;
        return (
            s.renderer.value !== a.bootPreference ||
            s.lowLatency.value !== a.bootLowLatency ||
            s.antialias.value !== a.bootAntialias
        );
    }

    /**
     * Decide which cursor the current state provides (lazer's
     * GlobalCursorDisplay) and whether the OS cursor shows. Runs every
     * frame, so no event (focus, fullscreen, Pixi's hover cursor) can
     * leave a stale state behind.
     */
    updateCursorVisibility(): void {
        const cursor = this.cursor;
        const screen = this.screens.current;
        const visibility = cursorVisibility({
            pointerSeen: this.input.pointerSeen,
            touch: this.input.lastPointerKind.value === "touch",
            gameplayProvides: cursor.external,
            gameplayActive: cursor.gameplayActive,
            replayLoaded: cursor.replayLoaded,
            overlayOpen: this.overlays.anyOpen,
            screenShowsMenuCursor: screen?.showMenuCursor ?? true,
            systemCursorInMenus: this.settings.hardwareCursor.value,
            virtualPointer: this.input.pointerLock.virtual,
            gameplayCursorDuringTouch: this.settings.gameplayCursorDuringTouch.value,
        });
        cursor.menuStateVisible = visibility.menuCursor;
        cursor.gameplayShown = visibility.gameplayCursor;
        cursor.hideMenuOnNonMouseInput = screen?.hideMenuCursorOnNonMouseInput ?? false;
        cursor.idleAllowed = !this.textInput.focused;
        setOsCursorVisible(visibility.osCursor);
    }

    /**
     * lazer's relative mouse mode and cursor confinement, through pointer
     * lock: high precision mouse (and confine "Always") everywhere, menus
     * included; confine "During gameplay" while the player aims. Runs every
     * frame, so settings, screens and phases apply at once.
     */
    private syncPointerLock(): void {
        const s = this.settings;
        const lock = this.input.pointerLock;
        const screen = this.screens.current;
        const gameplay = screen?.showMenuCursor === false;
        const aiming = screen?.localUserPlaying ?? false;
        lock.relative = s.highPrecisionMouse.value;
        lock.raw = s.highPrecisionMouse.value && s.rawInput.value;
        lock.sensitivity = s.cursorSensitivity.value;
        // Menus (pause menu included) only take the pointer on a click: typing in a search box or Ctrl+O
        // shouldn't, and the Esc after it should close what opened. While aiming, Z/X take it too.
        lock.keyGestures = aiming && !this.overlays.anyOpen;
        lock.wanted = pointerLockWanted({
            highPrecision: s.highPrecisionMouse.value,
            confine: s.confineMouse.value,
            systemCursorInMenus: s.hardwareCursor.value,
            gameplay,
            aiming,
        });
    }

    private onLibraryChanged(): void {
        const sel = this.selection.value;
        if (sel && !this.library.get(sel.set.key)) this.selection.value = null;
    }

    // ------------------------------------------------------------------
    // Global input
    // ------------------------------------------------------------------

    private bindGlobalInput(): void {
        const shortcuts = this.globalShortcuts();
        this.input.pushKeyHandler(
            (event) =>
                runGlobalShortcut(
                    shortcuts,
                    (action) => this.input.matches(event, action),
                    this.screens.current?.allowOverlays ?? true
                ),
            KeyPriority.global
        );
        window.addEventListener(
            "wheel",
            (e) => {
                if (!e.altKey) return;
                e.preventDefault();
                this.volume.adjust(wheelSteps(e));
            },
            { passive: false }
        );
        // Drag & drop .osz / .osk import, anywhere in the game.
        window.addEventListener("dragover", (e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        });
        window.addEventListener("drop", (e) => {
            e.preventDefault();
            const files = Array.from(e.dataTransfer?.files ?? []);
            if (files.length) void this.importFiles(files);
        });
        this.screens.changed.add(() => {
            const cur = this.screens.current;
            // Frame rates above the display's apply during gameplay (see FrameLoop).
            this.app.loop.setGameplay(cur?.showMenuCursor === false);
            this.toolbarVisible.value = !!cur && !cur.hideToolbar;
            if (cur && !cur.allowOverlays) this.overlays.hideAll();
            this.updateCursorVisibility();
        });
    }

    /**
     * Keys that work on every screen, checked in this order. Overlay keys
     * still take the key where overlays aren't allowed, so gameplay never
     * sees them; the music keys go through to the screen there instead.
     */
    private globalShortcuts(): readonly GlobalShortcut[] {
        return [
            { action: "toggleSettings", scope: "overlayScreens", run: () => this.settingsOverlay.toggle() },
            { action: "toggleNotifications", scope: "overlayScreens", run: () => this.notificationOverlay.toggle() },
            { action: "toggleBeatmapListing", scope: "overlayScreens", run: () => this.listing.toggle() },
            // The editor closes itself (it has the key first); gameplay doesn't open it.
            { action: "toggleSkinEditor", scope: "overlayScreens", run: () => this.openSkinEditor() },
            { action: "toggleNowPlaying", scope: "overlayScreens", run: () => this.nowPlaying.toggle() },
            { action: "volumeUp", scope: "everywhere", run: () => this.volume.adjust(1) },
            { action: "volumeDown", scope: "everywhere", run: () => this.volume.adjust(-1) },
            { action: "toggleMute", scope: "everywhere", run: () => this.volume.toggleMute() },
            { action: "musicPlay", scope: "overlayScreensElsePassThrough", run: () => this.music.togglePause() },
            { action: "musicNext", scope: "overlayScreensElsePassThrough", run: () => void this.music.next() },
            { action: "musicPrev", scope: "overlayScreensElsePassThrough", run: () => void this.music.prev() },
            {
                action: "toggleFps",
                scope: "everywhere",
                run: () => (this.settings.showFps.value = !this.settings.showFps.value),
            },
            { action: "screenshot", scope: "everywhere", run: () => void this.takeScreenshot() },
            { action: "fullscreen", scope: "everywhere", run: () => this.toggleFullscreen() },
        ];
    }

    private openPopup(menu: UIComponent, close: () => void): void {
        const blocker = new Graphics()
            .rect(0, 0, this.app.width, this.app.height)
            .fill({ color: Colors.black, alpha: 0.001 });
        blocker.eventMode = "static";
        blocker.on("pointerdown", () => close());
        this.app.popupLayer.addChild(blocker, menu);
        const keyOff = this.input.pushKeyHandler((_e, a) => {
            if (a === "back") {
                close();
                return true;
            }
            return false;
        }, KeyPriority.popup);
        this.popupBlockers.set(menu, { blocker, keyOff });
    }

    private closePopup(menu: UIComponent): void {
        const entry = this.popupBlockers.get(menu);
        if (!entry) return;
        this.popupBlockers.delete(menu);
        entry.keyOff();
        entry.blocker.destroy();
    }

    // ------------------------------------------------------------------
    // Frame / layout
    // ------------------------------------------------------------------

    private resize(w: number, h: number): void {
        this.background.resize(w, h);
        this.screens.resize(w, h);
        this.overlays.resize(w, h);
        this.toolbar.resize(w, this.toolbar.h);
        this.toasts.layout(w);
        this.volume.resize(w, h);
        this.fps.position.set(w - FPS_COUNTER_MARGIN, h - FPS_COUNTER_MARGIN);
        // The skinned menu cursor takes its gameplay size (a playfield unit is h / 480).
        this.cursor.menuPlayfieldScale = h / VIRTUAL_SCREEN_HEIGHT;
    }

    private update(dt: number): void {
        const p = this.input.pointer;
        this.background.update(dt, p);
        this.screens.update(dt);
        this.overlays.update(dt);
        this.toolbar.update(dt);
        this.tooltips.update(dt);
        this.syncPointerLock();
        this.updateCursorVisibility();
        this.cursor.update(dt, p.x, p.y);
        this.fps.update(dt);
    }

    // ------------------------------------------------------------------
    // High-level flows
    // ------------------------------------------------------------------

    get currentScreen(): Screen | null {
        return this.screens.current;
    }

    /** Height the toolbar occupies right now (overlays start below it). */
    get toolbarOffset(): number {
        return this.toolbarVisible.value ? this.toolbar.h : 0;
    }

    async importFiles(files: File[]): Promise<LibrarySet[]> {
        // .osk (or a zip holding a skin.ini and no .osu) goes to the skins.
        const { skins, beatmaps: osz } = await this.skins.partition(files);
        if (skins.length) void this.skins.importFiles(skins);
        if (!osz.length) {
            if (!skins.length) this.notifications.error("Drop .osz beatmaps or .osk skins to import them.");
            return [];
        }
        const n = this.notifications.progress(`Importing ${osz.length} beatmap${osz.length > 1 ? "s" : ""}…`);
        n.progress.value = NaN;
        const result = await this.library.importMany(osz);
        const [first] = result.ok;
        if (first) {
            n.complete(
                result.ok.length === 1
                    ? `Imported ${first.artist} - ${first.title}`
                    : `Imported ${result.ok.length} beatmaps`,
                () => this.selectAndShow(first)
            );
        } else {
            n.fail("Import failed.");
        }
        for (const f of result.failed) this.notifications.error(`${f.name}: ${f.error}`);
        return result.ok;
    }

    /** Pick a file with the browser's file dialog (programmatic, never shown in-page). */
    pickFiles(accept = ".osz,.osk,.zip"): void {
        const el = document.createElement("input");
        el.type = "file";
        el.accept = accept;
        el.multiple = true;
        el.onchange = () => {
            const files = Array.from(el.files ?? []);
            if (files.length) void this.importFiles(files);
        };
        openFileDialog(el);
    }

    /**
     * Download an online set into the library (deduped). Resolves with the
     * imported set, or null on failure/cancel.
     */
    async downloadSet(
        set: Pick<OnlineSet, "sid" | "title" | "artist">,
        opts: { video?: boolean } = {}
    ): Promise<LibrarySet | null> {
        const existing = this.library.getOnline(set.sid);
        if (existing) return existing;
        const pending = this.imports.get(set.sid);
        if (pending) return pending;
        const task = this.downloads.download(
            set.sid,
            { title: set.title, artist: set.artist },
            { withVideo: opts.video ?? this.settings.backgroundVideo.value }
        );
        const p = task.result
            .then((blob) => this.library.importOsz(blob, { onlineSetId: set.sid }))
            .catch((e) => {
                if (task.state !== "cancelled") console.warn("download/import failed", e);
                return null;
            })
            .finally(() => this.imports.delete(set.sid));
        this.imports.set(set.sid, p);
        return p;
    }

    private trackDownload(task: DownloadTask): void {
        const n = this.notifications.progress(`${task.artist} - ${task.title}`, "Downloading");
        n.onCancel = () => task.cancel();
        const sync = () => {
            n.progress.value = task.progress;
            if (task.state === "failed")
                n.fail(`Download failed: ${task.title}${task.error ? ` (${task.error})` : ""}`);
            if (task.state === "cancelled") n.fail(`Cancelled: ${task.title}`);
        };
        task.changed.add(sync);
        task.result
            .then(async () => {
                n.text.value = `Importing ${task.title}…`;
                n.progress.value = NaN;
                // Import runs in downloadSet; however long a big set takes.
                const set = (await this.imports.get(task.sid)) ?? this.library.getOnline(task.sid) ?? null;
                if (set) n.complete(`Downloaded ${set.artist} - ${set.title}`, () => this.selectAndShow(set));
                else n.fail(`Import failed: ${task.title}`);
            })
            .catch(() => sync());
    }

    /** Select a set and go to song select (from notifications/listing). */
    selectAndShow(set: LibrarySet, diff?: DifficultySummary): void {
        const d = diff ?? set.difficulties[0];
        if (d) this.selection.value = { set, diff: d };
        this.overlays.hideAll();
        this.openSongSelect();
    }

    /** Return to the main menu (toolbar home button). */
    /**
     * Open the profile on its stats page or its editor. It opens through the lazy
     * wrapper, which lays the overlay out before it animates in; the mode is set
     * once the overlay's code has loaded.
     */
    openProfile(mode: ProfileMode): void {
        this.profileOverlay.use((profile) => profile.setMode(mode));
        this.profileOverlay.show();
    }

    /** Open Local rankings (the user card's "Local rankings" line). */
    openRankings(): void {
        this.rankingsOverlay.show();
    }

    goHome(): void {
        this.overlays.hideAll();
        const menu = this.screens.screens.find((s) => s instanceof MainMenuScreen);
        if (menu) this.screens.makeCurrent(menu);
    }

    /**
     * lazer's skin editor for the HUD layout (Ctrl+Shift+S), over the
     * menus. Not from gameplay or while a play loads.
     */
    openSkinEditor(): boolean {
        const cur = this.screens.current;
        // These screens live in the deferred chunk: none can be up before it loaded.
        const d = this.deferred;
        if (d && cur instanceof d.SkinEditorScreen) return true;
        if (!cur || cur instanceof IntroScreen || (d && cur instanceof d.PlayerLoaderScreen) || !cur.showMenuCursor) {
            this.notifications.info("The skin editor opens from the menus and song select, not during gameplay.");
            return false;
        }
        this.overlays.hideAll();
        this.withDeferred((m) => this.screens.push(new m.SkinEditorScreen()), true);
        return true;
    }

    openSongSelect(): void {
        const d = this.deferred;
        const existing = d && this.screens.screens.find((s) => s instanceof d.SongSelectScreen);
        if (existing) {
            this.screens.makeCurrent(existing);
            return;
        }
        // Return to the main menu first so the stack stays menu → select.
        const menu = this.screens.screens.find((s) => s instanceof MainMenuScreen);
        if (menu) this.screens.makeCurrent(menu);
        this.withDeferred((m) => this.screens.push(new m.SongSelectScreen()));
    }

    /** Start playing a difficulty (via the player loader). */
    play(selection: Selection): void {
        this.selection.value = selection;
        this.withDeferred((m) => this.screens.push(new m.PlayerLoaderScreen(selection)), true);
    }

    /** Watch a replay of a difficulty (lazer's ReplayPlayer, loaded with the score's mods). */
    watchReplay(selection: Selection, replay: ReplayInfo): void {
        this.selection.value = selection;
        this.withDeferred((m) => this.screens.push(new m.PlayerLoaderScreen(selection, replay)), true);
    }

    /** Watch a saved score's replay; false when it has none or it can't be read. */
    async watchScore(selection: Selection, score: ScoreRecord): Promise<boolean> {
        const data = score.hasReplay && score.id !== undefined ? await this.scores.replay(score.id) : null;
        let events = null;
        try {
            events = data ? decodeReplay(data) : null;
        } catch (e) {
            console.warn("[replay] decode failed", e);
        }
        if (!events) {
            this.notifications.error(data ? "This score's replay could not be read." : "This score has no replay.");
            return false;
        }
        this.watchReplay(selection, {
            events,
            mods: score.mods,
            modSettings: score.modSettings,
            mechanics: score.mechanics ?? DEFAULT_MECHANICS,
            player: score.player,
            date: score.date,
        });
        return true;
    }

    /** Background texture for a library set (falls back to default). */
    async setBackgroundForSet(set: LibrarySet | null): Promise<void> {
        if (!set) {
            this.background.setDefault();
            return;
        }
        await this.showBeatmapBackground(set);
    }

    async setBackgroundForOnline(sid: number): Promise<void> {
        await this.showBeatmapBackground(onlineArt(sid));
    }

    private showBeatmapBackground(source: ArtSource): Promise<void> {
        return this.background.setFrom(artKey(source), (signal) =>
            loadBeatmapArt(this.library, source, "screen", signal)
        );
    }

    toggleFullscreen(): void {
        // A locked pointer stays locked across the switch (Chrome; fullscreen also uses up the click's
        // activation, so a lock let go of here couldn't come back without another click).
        void toggleDocumentFullscreen().then((switched) => {
            if (!switched) this.notifications.error("Fullscreen is not available.");
        });
    }

    async takeScreenshot(): Promise<void> {
        try {
            const canvas = this.app.renderer.extract.canvas({ target: this.app.pixi.stage }) as HTMLCanvasElement;
            this.uiSounds.playSkin(["shutter"]);
            const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
            if (!blob) throw new Error("empty");
            const stamp = new Date().toISOString().replace(/[:.]/g, "-");
            downloadBlob(blob, `kosu-${stamp}.png`);
            this.notifications.success("Screenshot saved.");
        } catch (e) {
            console.warn("screenshot failed", e);
            this.notifications.error("Screenshot failed.");
        }
    }

    /** Reload the page (renderer changes need a fresh context). */
    restart(): void {
        this.settings.saveNow();
        window.location.reload();
    }
}

/** The brand loading spinner, kept centred on screen while fonts and the skin load. */
function showBootSpinner(app: App): LoadingSpinner {
    const spinner = new LoadingSpinner(BOOT_SPINNER_RADIUS);
    spinner.pivot.set(BOOT_SPINNER_RADIUS, BOOT_SPINNER_RADIUS);
    app.toastLayer.addChild(spinner);
    const stopCentring = frame.add(() => spinner.position.set(app.width / 2, app.height / 2));
    spinner.once("destroyed", stopCentring);
    return spinner;
}
