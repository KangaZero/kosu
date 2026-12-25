import { Container, Graphics, type Text } from "pixi.js";
import { resolveCursorSkin } from "@/app/cursor/CursorSkin";
import { CursorTrail } from "@/app/cursor/CursorTrail";
import type { Game, Selection } from "@/app/Game";
import { Screen } from "@/app/Screen";
import type { MusicTrack } from "@/audio/MusicTrack";
import type { LoopHandle } from "@/audio/SampleBank";
import { LEAVE_FADE_MS, type SoundHandle } from "@/audio/SoundHandle";
import { calculateDifficulty } from "@/beatmap/difficulty";
import { buildPlayableBeatmap, playableOptions } from "@/beatmap/processing";
import type { Storyboard } from "@/beatmap/storyboard";
import type { BeatmapData, PlayableBeatmap } from "@/beatmap/types";
import { clamp01 } from "@/core/math";
import { tween, tweener } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import { MILLISECONDS_PER_SECOND, PERCENT_PER_UNIT } from "@/core/units";
import { attemptEntryOf, isRecordableAttempt } from "@/gameplay/attemptRecording";
import { comboColor } from "@/gameplay/drawables/context";
import { Playfield } from "@/gameplay/drawables/Playfield";
import { SmokeLayer } from "@/gameplay/drawables/Smoke";
import { Flashlight } from "@/gameplay/Flashlight";
import { GameplayClock } from "@/gameplay/GameplayClock";
import { type CursorState, GameplayRules } from "@/gameplay/GameplayRules";
import { HitsoundPlayer, nestedSoundTime } from "@/gameplay/HitsoundPlayer";
import { ComboBursts, comboBurstSounds } from "@/gameplay/hud/ComboBursts";
import { HUDOverlay } from "@/gameplay/hud/HUDOverlay";
import type { LiveScoreStats } from "@/gameplay/hud/livePerformance";
import { StablePlayOverlay } from "@/gameplay/hud/StablePlayOverlay";
import { AutoPlayer } from "@/gameplay/input/AutoPlayer";
import { AutoplayKeys } from "@/gameplay/input/AutoplayKeys";
import { type GameplayButton, GameplayInput } from "@/gameplay/input/GameplayInput";
import { countdownSchedule } from "@/gameplay/legacyPlayEvents";
import {
    extraLives,
    flashlightSettings,
    hiddenSettings,
    type InputMode,
    inputMode,
    type ModSet,
    NO_MODS,
    playbackRate,
    restartOnFail,
    scoreMultiplier,
    sortedMods,
} from "@/gameplay/mods";
import { NightcoreBeats, nightcorePlaysHats } from "@/gameplay/NightcoreBeats";
import { formatBeatmapOffset, type PlayTiming } from "@/gameplay/offsetCalibration";
import { PlayTimer } from "@/gameplay/PlayTimer";
import { playfieldFrame } from "@/gameplay/playfieldFrame";
import { RulesDriver } from "@/gameplay/RulesDriver";
import { buttonMask, type ReplayInfo, SMOKE_BIT } from "@/gameplay/replay/Replay";
import { ReplayPlayback } from "@/gameplay/replay/ReplayPlayback";
import { ReplayRecorder } from "@/gameplay/replay/ReplayRecorder";
import type { ScoreResult } from "@/gameplay/ScoreResult";
import { scoreResultOf, submitScore } from "@/gameplay/scoreSubmission";
import { HealthProcessor } from "@/gameplay/scoring/HealthProcessor";
import { difficultyMultiplier, ScoreProcessor } from "@/gameplay/scoring/ScoreProcessor";
import { lookaheadMs, TimedSounds } from "@/gameplay/TimedSounds";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { type Action, actionLabel } from "@/input/bindings";
import { strings } from "@/localisation";
import { wheelSteps } from "@/overlays/VolumeOverlay";
import { FAIL_DURATION, FailAnimation } from "@/screens/play/FailAnimation";
import { GameplayMenu } from "@/screens/play/GameplayMenu";
import { HoldForMenuButton } from "@/screens/play/HoldForMenuButton";
import { LegacyGameplayMenu } from "@/screens/play/LegacyGameplayMenu";
import { PlayBackground } from "@/screens/play/PlayBackground";
import { type ReplayRestart, ReplayViewer } from "@/screens/play/ReplayViewer";
import { ResumeOverlay } from "@/screens/play/ResumeOverlay";
import { SkipButton } from "@/screens/play/SkipButton";
import { ResultsScreen, skinApplause } from "@/screens/results/ResultsScreen";
import { ratingMods } from "@/screens/select/modStars";
import type { LegacySkin } from "@/skin/LegacySkin";
import type { SkinChain } from "@/skin/SkinChain";
import { beatmapOffsets, offsetKeyFor } from "@/storage/BeatmapOffsets";
import type { PlayOutcome } from "@/storage/PlayLog";
import { DEFAULT_PLAYER_NAME } from "@/storage/profile";
import { beatmapKeyOf } from "@/storage/ScoreStore";
import type { UserId } from "@/storage/users";
import { label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";

/** Everything the player needs, prepared by the PlayerLoaderScreen. */
export interface PlayerOptions {
    selection: Selection;
    data: BeatmapData;
    mods: ModSet;
    /** Decoded song, already rate-adjusted for DT/HT/NC/DC. */
    track: MusicTrack;
    /** Retries so far for this beatmap (shown in the pause menu). */
    retryCount: number;
    /** Parsed storyboard (.osb + this difficulty's events), if the map has one. */
    storyboard: Storyboard | null;
    /** The map's own skin elements and hitsounds (owned by the loader). */
    beatmapSkin: LegacySkin | null;
    /** Watch this replay (lazer's ReplayPlayer) instead of playing; `mods` are the score's. */
    replay: ReplayInfo | null;
    /** Replays: where a rebuilt viewer picks up (a backward seek, or Retry while watching). */
    replayRestart: ReplayRestart | null;
}

/**
 * How a Player ended, read by the loader when it resumes. A retry goes
 * back through the loader's screen (lazer's Restart()); a quick one (the
 * hold-to-retry hotkey, "restart on fail", a replay's backward seek)
 * restarts at once.
 */
export type PlayerExit =
    | { readonly kind: "quit" }
    | { readonly kind: "completed" }
    | { readonly kind: "retry"; readonly quick: boolean; readonly replay: ReplayRestart | null };

type Phase = "loading" | "playing" | "paused" | "resuming" | "failed" | "completed";

/** Results appear this long after the last judgement (lazer). */
const RESULTS_DELAY = 1000;
/** Replay events this far behind the clock are a seek's catch-up (no hitsounds). */
const CATCH_UP_MS = 1000;
/** The pause-loop's fade in and out (ms). */
const PAUSE_LOOP_FADE = 200;
/** Sample HP this often for the results graph. */
const HEALTH_SAMPLE_MS = 250;
/** Objects this close to the clock (either side) have their sounds scheduled and their loops updated. */
const SOUND_WINDOW_MS = 1000;
/** A spinner's spin loop plays while it turns faster than this. */
const SPIN_SOUND_MIN_RPM = 30;
/** lazer's flashlight treats the intro as a break until this long before the first object. */
const FLASHLIGHT_INTRO_LEAD_MS = 2000;
/** lazer's BREAK_FADE_DURATION: the flashlight shrinks this long after a break ends. */
const BREAK_FADE_MS = 325;
/** The intro starts at least this long before the first object starts appearing (ms)... */
const INTRO_LEAD = 1500;
/** ...and at least this long before the map's countdown (ms). */
const COUNTDOWN_INTRO_LEAD = 500;
/** Skipping lands this long before the first object starts appearing (ms)... */
const SKIP_TARGET_LEAD = 1000;
/** ...or this long before the map's countdown, whichever is earlier (ms). */
const SKIP_COUNTDOWN_LEAD = 100;
/** Skip is offered until this long before its target (ms). */
const SKIP_CUTOFF = 500;
/** Breaking a combo of at least this plays the combo-break sound. */
const COMBO_BREAK_SOUND_MIN = 20;
/** Background fades (ms): a changed dim / blur setting, entering gameplay, and a break starting or ending. */
const SETTING_BACKGROUND_FADE = 400;
const ENTER_BACKGROUND_FADE = 800;
const BREAK_BACKGROUND_FADE = 600;
/** The hold-for-menu button's gap from the right and bottom edges (px). */
const HOLD_BUTTON_RIGHT_MARGIN = 16;
const HOLD_BUTTON_BOTTOM_MARGIN = 64;
/** Screen fades (ms): in on entering, out when results cover gameplay, out on exiting. */
const ENTER_FADE_DURATION = 400;
const SUSPEND_FADE_DURATION = 300;
const EXIT_FADE_DURATION = 250;
/** The clock starts this long after entering (ms). */
const START_DELAY = 400;
/** During a break the background dim is lifted by this fraction (0–1). */
const BREAK_DIM_LIFT = 0.35;
/** Particle warm-up: the second smoke point's time (ms) and position (px), and the trail's second position (px). */
const WARM_UP_SMOKE_TIME = 16;
const WARM_UP_SMOKE_POSITION = 40;
const WARM_UP_TRAIL_POSITION = 200;
/** The offset toast's top edge (px). */
const OFFSET_TOAST_TOP = 64;
/** A fail darkens the background to this fraction of its remaining brightness. */
const FAIL_BACKGROUND_BRIGHTNESS = 0.3;
/** Played stars round to hundredths (as song select's modAdjustedStars does). */
const STAR_ROUNDING_FACTOR = 100;

/** The parts build() makes for one play. They exist all together or not at all (see PlayerScreen.session). */
interface PlaySession {
    readonly beatmap: PlayableBeatmap;
    readonly score: ScoreProcessor;
    readonly health: HealthProcessor;
    readonly rules: GameplayRules;
    /** Feeds the rules (sub-stepped frames, presses, resumes); see RulesDriver. */
    readonly driver: RulesDriver;
    readonly clock: GameplayClock;
    readonly input: GameplayInput;
    readonly hitsounds: HitsoundPlayer;
    /** Look-ahead scheduled sounds locked to the music (slider ticks/ends, Nightcore, storyboard samples). */
    readonly timed: TimedSounds;
    readonly playfield: Playfield;
    /** Cursor smoke, under the hit objects (lazer's SmokeContainer). */
    readonly smoke: SmokeLayer;
    readonly hud: HUDOverlay;
    /** stable's countdown, section pass / fail and break warning arrows. */
    readonly stablePlay: StablePlayOverlay;
    /** kosu's pause / fail menu, or stable's when the skin draws one. */
    readonly menu: GameplayMenu | LegacyGameplayMenu;
    readonly skip: SkipButton;
    readonly resume: ResumeOverlay;
    readonly holdButton: HoldForMenuButton;
    /** osu!stable's combo bursts (skins with comboburst art), between the background and the playfield. */
    readonly bursts: ComboBursts;
    /** The skins in effect for this play (beatmap → selected → default). */
    readonly skinChain: SkinChain;
}

/**
 * The gameplay screen (lazer's Player). Judgement lives in GameplayRules;
 * this screen feeds it input with exact timestamps, renders the playfield
 * and HUD from the audio clock every frame, plays hitsounds, and runs the
 * pause / fail / results flow. The loader beneath it handles retry/quit.
 */
export class PlayerScreen extends Screen {
    override readonly hideToolbar = true;
    override readonly showMenuCursor = false;
    /** A play belongs to the user who started it. */
    override readonly userBusyReason = "gameplay";
    /**
     * Settings may be opened (Ctrl+O) while paused, resuming or failed
     * (lazer's OverlayActivation.UserTriggered while not playing); they apply live.
     */
    override allowOverlays = false;
    private _exitReason: PlayerExit | null = null;

    /** This frame's look-ahead: context time (s) and the music's song time (ms) it reaches. */
    private horizon = { context: 0, song: 0 };
    /** The Nightcore mod's beat (with the selected skin's nightcore samples). */
    private nightcore: NightcoreBeats | null = null;
    private auto: AutoPlayer | null = null;
    private mode: InputMode = "normal";
    /** Records a real play's input (not Autoplay, not a replay). */
    private recorder: ReplayRecorder | null = null;
    /** The replay being watched. */
    private replay: ReplayPlayback | null = null;
    /** The replay viewer's controls, indicator and settings panel (null: not a replay). */
    private replayViewer: ReplayViewer | null = null;
    /** Undoes the avatar binding (kept until destroy: the leaderboard draws the texture). */
    private avatarOff: (() => void) | null = null;
    private readonly root = new Container();
    private readonly fieldWrap = new Container();
    /** Everything the fail animation shrinks, tilts and greys (lazer's FailAnimationContainer.Content). */
    private readonly failContent = new Container();
    private readonly failAnimation = new FailAnimation(this.failContent);
    /** Holds the Flashlight mod's overlay (above the playfield, below the HUD). */
    private readonly flashlightLayer = new Container();
    private flashlight: Flashlight | null = null;
    /** Song time the flashlight last advanced to. */
    private flashlightTime = NaN;
    /** SD / PF "Restart on fail" tripped: retry at the end of this frame. */
    private restartPending = false;
    private readonly retryFade = new Graphics();
    /** The skin's pause-loop while the pause menu is up, and its volume. */
    private pauseLoop: LoopHandle | null = null;
    private pauseLoopVolume = 0;
    /** The failsound (a skin's can be a whole song): stopped when the player is left. */
    private failSound: SoundHandle | null = null;
    /** The skin was switched during this play: the pause-loop of the play's skin stays quiet from then on. */
    private skinSoundsOff = false;

    private phase: Phase = "loading";
    private sinceEnter = 0;
    private skipTarget = -Infinity;
    /** Autoplay's key presses (the key overlay and the cursor show them). */
    private autoplayKeys: AutoplayKeys | null = null;
    /** First object whose hitsound loops may still be running. */
    private loopStart = 0;
    private lastJudgementTime = -Infinity;
    private failedAtTime = 0;
    private quickRetryHeld = 0;
    private catchingUp = false;
    private lastFedTime = -Infinity;
    /** The hold-to-confirm hotkey being held (quick retry / quick exit). */
    private holdAction: "quickRetry" | "quickExit" | null = null;
    private fadingFor: "quickRetry" | "quickExit" | null = null;
    private readonly healthGraph: [number, number][] = [];
    private nextHealthSample = -Infinity;
    private pausedCursor = { x: 0, y: 0 };
    private view = { scale: 1, x: 0, y: 0 };
    private readonly offs: (() => void)[] = [];
    private dimInBreak = 0;
    private released = false;
    /** build() has run (or thrown part-way); it never runs twice. */
    private buildStarted = false;
    /** Who is playing, fixed when the play is built: the score belongs to them even if something switched since. */
    private userId: UserId | null = null;
    /** Time actually spent playing this attempt (pauses excluded), for its play-log entry. */
    private readonly playTimer = new PlayTimer();
    /** Set once this attempt has ended (passed, failed or left): each attempt gives at most one play. */
    private attemptEnded = false;
    /** Everything build() makes, set once it all exists: null before then, and after a build that threw. */
    private session: PlaySession | null = null;
    /** Backing, video and storyboard in the background layer (null until built). */
    private background: PlayBackground | null = null;
    /** Gameplay time from which lazer counts the user as playing (first object's approach). */
    private playStart = 0;
    private firstObjectTime = 0;

    constructor(readonly options: PlayerOptions) {
        super();
    }

    /** The built play. Only for code that runs after build(): it throws if that order is ever broken. */
    private get play(): PlaySession {
        if (!this.session) throw new Error("PlayerScreen used before build() finished");
        return this.session;
    }

    /** How this Player ended; null while it runs. */
    get exitReason(): PlayerExit | null {
        return this._exitReason;
    }

    // ------------------------------------------------------------------
    // Setup
    // ------------------------------------------------------------------

    override load(): void {
        this.build();
    }

    /**
     * Build, lay out and warm up the whole player while the loader is
     * still covering the screen (lazer loads its Player in the background
     * the same way), so the first revealed frame is already correct: HUD
     * sized, text measured, textures and shaders uploaded. The stack's
     * later load()/resize() calls are then no-ops.
     */
    prepare(game: Game, w: number, h: number): void {
        this.game = game;
        this.build();
        this.resize(w, h);
        this.warmUp();
    }

    private build(): void {
        if (this.buildStarted) return;
        this.buildStarted = true;
        const g = this.game;
        this.userId = g.profile.currentId;
        const o = this.options;
        const mods = o.mods;
        this.mode = inputMode(mods);
        // The skins in effect: the map's own (its images under "Beatmap skins", its .osu
        // colours under "Beatmap colours"), then the selected skin, then kosu's default.
        const set = g.settings;
        const raw = o.data;
        const chain = g.skins.chain({
            skin: o.beatmapSkin ?? null,
            textures: set.beatmapSkin.value,
            samples: false, // the map's hitsounds follow osu!'s sample-index rules (HitsoundPlayer)
            config: {
                comboColours: raw.comboColors,
                sliderTrackOverride: raw.sliderTrackOverride ?? undefined,
                sliderBorder: raw.sliderBorder ?? undefined,
            },
            useConfig: set.beatmapColours.value,
        });
        const data = {
            ...raw,
            comboColors: chain.config("comboColours").slice(),
            sliderTrackOverride: chain.config("sliderTrackOverride") ?? null,
            sliderBorder: chain.config("sliderBorder") ?? null,
        };
        // A replay judges with the mechanics its score was set with.
        const mechanics = o.replay?.mechanics ?? g.settings.gameplayMechanics.value;
        const beatmap = buildPlayableBeatmap(data, mods, playableOptions(mechanics));
        const d = o.data.difficulty;
        const objectCount = beatmap.hitObjects.length;
        const breakTime = beatmap.breaks.reduce((t, b) => t + Math.max(0, b.endTime - b.startTime), 0);
        const score = new ScoreProcessor({
            difficultyMultiplier: difficultyMultiplier(
                { hp: d.hpDrainRate, cs: d.circleSize, od: d.overallDifficulty },
                objectCount,
                beatmap.endTime - beatmap.startTime - breakTime
            ),
            modMultiplier: scoreMultiplier(mods),
            mechanics,
        });
        const noFail = mods.has("NF") || this.mode === "autoplay" || this.mode === "relax" || this.mode === "autopilot";
        const health = new HealthProcessor({
            hpDifficulty: beatmap.difficulty.hp,
            breaks: beatmap.breaks,
            drainStart: beatmap.startTime,
            drainEnd: beatmap.endTime,
            lives: extraLives(mods),
            noFail,
            mechanics,
            objects: beatmap.hitObjects,
            od: beatmap.difficulty.od,
        });
        const rules = new GameplayRules(beatmap, mods, score, health, mechanics);
        const auto = this.mode === "autoplay" || this.mode === "autopilot" ? new AutoPlayer(beatmap) : null;
        this.auto = auto;
        const driver = new RulesDriver(rules, this.mode, auto);
        if (this.mode === "autoplay" && auto) {
            const autoplayKeys = new AutoplayKeys(auto.presses);
            this.autoplayKeys = autoplayKeys;
            driver.beforeStep = (time) =>
                autoplayKeys.advance(time, (autoPress) => rules.press(autoPress.time, autoPress.x, autoPress.y));
        } else if (o.replay) this.replay = new ReplayPlayback(o.replay.events);
        else this.recorder = new ReplayRecorder();

        const first = beatmap.hitObjects[0];
        if (!first) throw new Error("this difficulty has no hit objects");
        this.firstObjectTime = first.time;
        const preempt = beatmap.difficulty.preempt;
        const leadIn = Math.max(o.data.general.audioLeadIn, 0);
        // The map's countdown (stable): the intro makes room for it, and skipping lands just before it.
        const countdown = countdownSchedule(
            first.time,
            beatmap.controlPoints.at(first.time).beatLength,
            o.data.general.countdown,
            o.data.general.countdownOffset
        );
        const start = Math.min(
            0,
            -leadIn,
            first.time - preempt - INTRO_LEAD,
            countdown ? countdown.start - COUNTDOWN_INTRO_LEAD : 0
        );
        this.skipTarget = Math.min(
            first.time - preempt - SKIP_TARGET_LEAD,
            countdown ? countdown.start - SKIP_COUNTDOWN_LEAD : Infinity
        );
        this.playStart = first.time - preempt;
        const clock = new GameplayClock(o.track, start);

        const input = new GameplayInput(g.app, g.settings, () => clock.now, {
            x: g.input.pointer.x,
            y: g.input.pointer.y,
        });
        // Registered now, so a build that throws later still removes its window listeners.
        this.offs.push(() => input.dispose());
        input.relative = g.input.pointerLock;
        // Presses are judged at their event timestamps (a busy frame doesn't make them late).
        input.timing = clock;
        // Presses on these buttons are theirs (Pixi hit-tests a locked pointer at its virtual cursor too).
        input.ignorePointer = (x, y) => {
            const onHold = holdButton.containsPoint(x, y);
            const onSkip = skip.available && x >= skip.x && y >= skip.y && x <= skip.x + skip.w && y <= skip.y + skip.h;
            return onHold || onSkip;
        };
        const hitsounds = new HitsoundPlayer(g.samples, beatmap, o.beatmapSkin ?? null, g.skins.current.value);
        const timed = new TimedSounds(o.track, () => g.audio.context.currentTime);
        hitsounds.scheduled = timed;
        hitsounds.useBeatmapSamples = g.settings.beatmapHitsounds.value;
        hitsounds.spinnerFrequencyModulate = chain.config("spinnerFrequencyModulate");
        // Nightcore's beat comes from the selected skin only, never a beatmap's (osu! wiki, Skinning/Sounds);
        // kosu's default skin has no nightcore samples, so it stays silent there.
        const userSkin = g.skins.current.value;
        if (mods.has("NC") && userSkin) {
            this.nightcore = new NightcoreBeats(
                raw.timingPoints,
                nightcorePlaysHats(raw.difficulty.sliderTickRate),
                (name, at) => {
                    const buf = userSkin.sample(name);
                    if (buf) timed.play(`nc:${name}:${at}`, at, (when) => g.samples.playBuffer(buf, 1, { when }));
                }
            );
        }

        const playfield = new Playfield({
            renderer: g.app.renderer,
            skin: chain,
            beatmap,
            rules: rules,
            // HD's "Only fade approach circles" keeps the objects' normal fading.
            hidden: mods.has("HD") && !hiddenSettings(mods).onlyFadeApproachCircles,
            hideApproachCircles: mods.has("HD"),
            hideNumbers: g.settings.hideNumbers.value,
            hideFollowPoints: g.settings.hideFollowPoints.value,
            snakingIn: g.settings.snakingIn.value,
            snakingOut: g.settings.snakingOut.value,
            kiaiFlashes: g.settings.kiaiFlash.value,
            instafadeCircles: g.settings.instafadeCircles.value,
            instafadeSliders: g.settings.instafadeSliders.value,
        });
        playfield.judgements.hideGreat = g.settings.hideGreat.value;
        playfield.judgements.hitLighting = g.settings.hitLighting.value;
        const smoke = new SmokeLayer(chain);
        // SpinnerFadePlayfield's black sits under everything on the playfield's layer.
        this.fieldWrap.addChild(playfield.spinnerFade, smoke, playfield);

        if (mods.has("FL")) {
            this.flashlight = new Flashlight(flashlightSettings(mods));
            this.flashlightLayer.addChild(this.flashlight);
        }

        const hud = new HUDOverlay(chain, beatmap, g.settings, {
            canFail: !noFail,
            // lazer's legacy HUD layout comes with an imported skin; kosu's default keeps its own.
            legacyLayout: g.skins.current.value !== null,
            // lazer names Autoplay's score "Autoplay"; a replay shows its player.
            playerName:
                this.mode === "autoplay"
                    ? "Autoplay"
                    : o.replay
                      ? o.replay.player || DEFAULT_PLAYER_NAME
                      : g.profile.name.value,
            introStart: start,
            // The selected skin's saved layout (skin editor), and what its extra components show.
            skinId: g.skins.currentInfo.value?.id ?? "",
            mods,
            mechanics,
            beatmapInfo: () => ({
                artist: o.selection.set.artist,
                title: o.selection.set.title,
                version: o.selection.diff.version,
                creator: o.selection.set.creator,
                stars: this.playedStars(),
                mods: sortedMods(mods),
            }),
        });
        const stablePlay = new StablePlayOverlay(chain, countdown, beatmap.breaks);
        stablePlay.playSample = (names) => this.playSkinSample(names);
        // The gameplay leaderboard lists this difficulty's local scores (lazer's solo leaderboard provider).
        const { set: lbSet, diff: lbDiff } = o.selection;
        void g.scores
            .forBeatmap(
                beatmapKeyOf({
                    beatmapId: lbDiff.beatmapId,
                    title: lbSet.title,
                    version: lbDiff.version,
                    setId: lbSet.onlineSetId ?? 0,
                })
            )
            .then((list) => {
                if (!this.destroyed) hud.setLeaderboardScores(list);
            })
            .catch((e) => console.warn("[leaderboard] scores unavailable", e));
        // Local scores are all this device's player: their picture in the avatar tiles (not on Autoplay's entry).
        this.avatarOff = g.profile.avatar.bind((t) => hud.leaderboard.setAvatar(t, this.mode !== "autoplay"), true);
        const menu = LegacyGameplayMenu.available(chain)
            ? new LegacyGameplayMenu(chain, (names) => this.playSkinSample(names))
            : new GameplayMenu(g.skin.tex("hexagonOutline"));
        const skipFrames = chain.frames("play-skip");
        const skip = new SkipButton(
            skipFrames.length ? { frames: skipFrames, frameDuration: chain.frameDuration(skipFrames.length) } : null
        );
        skip.onActivate = () => this.doSkip();
        const resume = new ResumeOverlay();
        const holdButton = new HoldForMenuButton();
        this.offs.push(this.game.settings.holdToConfirmMs.bind((v) => (holdButton.holdMs = v), true));
        holdButton.onHeld = () => this.pause();
        this.retryFade.alpha = 0;
        this.failContent.addChild(
            this.failAnimation.backing,
            this.fieldWrap,
            this.flashlightLayer,
            stablePlay,
            hud,
            stablePlay.arrowLayer
        );
        // A beatmap's comboburst sounds play with "Beatmap hitsounds" on (like its other samples).
        const burstSounds = comboBurstSounds([
            set.beatmapHitsounds.value ? o.beatmapSkin : null,
            g.skins.current.value,
        ]);
        const bursts = new ComboBursts(chain, burstSounds, (buf) => g.samples.playBuffer(buf, 1));
        this.failContent.addChildAt(bursts, this.failContent.getChildIndex(this.fieldWrap));
        this.offs.push(set.comboBursts.bind((v) => (bursts.enabled = v), true));
        if (o.replay) {
            const { set, diff } = o.selection;
            const viewer = new ReplayViewer(
                {
                    clock: clock,
                    track: o.track,
                    mods,
                    endTime: beatmap.endTime,
                    watching: () => this.phase === "playing",
                    released: () => this.released,
                    stopSounds: () => hitsounds.stopAll(),
                    restartAt: (time) => this.restart(true, time),
                },
                {
                    settings: g.settings,
                    title: strings().player.replay.watching(
                        o.replay.player || DEFAULT_PLAYER_NAME,
                        `${set.artist} - ${set.title} [${diff.version}]`
                    ),
                    settingsKeyLabel: actionLabel(g.input.bindings, "toggleReplaySettings"),
                    restart: o.replayRestart,
                }
            );
            this.replayViewer = viewer;
            this.failContent.addChild(viewer.indicator);
        }
        this.root.addChild(this.failContent, this.failAnimation.flash, skip, holdButton, resume, menu, this.retryFade);
        if (this.replayViewer) this.root.addChildAt(this.replayViewer.overlay, this.root.getChildIndex(resume));
        this.addChild(this.root);
        this.eventMode = "passive";

        this.session = {
            beatmap,
            score,
            health,
            rules,
            driver,
            clock,
            input,
            hitsounds,
            timed,
            playfield,
            smoke,
            hud,
            stablePlay,
            menu,
            skip,
            resume,
            holdButton,
            bursts,
            skinChain: chain,
        };
        this.wireEvents();
        // Video and storyboard sit in the background layer (dimmed with it); the storyboard's
        // foreground goes just above the playfield.
        const background = new PlayBackground(g, o.selection.set.key, o.data, o.storyboard);
        this.background = background;
        if (background.storyboardFront)
            this.failContent.addChildAt(background.storyboardFront, this.failContent.getChildIndex(this.fieldWrap) + 1);
    }

    /** Ready to show: storyboard images (when shown) are decoded. The loader waits on this. */
    get assetsReady(): boolean {
        return this.background?.ready ?? false;
    }

    private wireEvents(): void {
        const rules = this.play.rules;
        const objects = this.play.beatmap.hitObjects;
        rules.objectJudged.add((info) => {
            const hitObject = elementAt(objects, info.index);
            this.lastJudgementTime = Math.max(this.lastJudgementTime, info.time);
            this.play.playfield.judgements.add(
                info.result,
                info.x,
                info.y,
                info.time,
                comboColor(this.play.playfield.ctx, hitObject),
                info.variant
            );
            const hit = info.result !== "miss" && !this.catchingUp;
            // Autoplay's circles were scheduled ahead (scheduleNested): kept on a hit, called off on a miss.
            if (this.play.timed.settle(`${info.index}:c`, hit) || !hit) return;
            // Autoplay's hits stay on the music (like the sounds below); the player's play at once.
            if (hitObject.kind === "circle" && this.mode === "autoplay")
                this.play.timed.play(`${info.index}:c`, hitObject.time, (when) =>
                    this.play.hitsounds.hit(hitObject, when)
                );
            else if (hitObject.kind === "circle" || hitObject.kind === "spinner") this.play.hitsounds.hit(hitObject);
        });
        rules.nestedJudged.add((index, event, hit) => {
            // lazer's slider end isn't an objectJudged (its judgement was the head's); its tail is the last.
            this.lastJudgementTime = Math.max(this.lastJudgementTime, event.time);
            const slider = elementAt(objects, index);
            if (slider.kind !== "slider") return;
            const key = `${index}:${slider.events.indexOf(event)}`;
            // A look-ahead sound (scheduleNested) stays on a hit and is called off on a miss.
            if (this.play.timed.settle(key, hit && !this.catchingUp) || !hit || this.catchingUp) return;
            // The head is the player's own hit: at once. The rest (and Autoplay's heads) at the
            // music's moment for them (lazer's tail is judged up to 36 ms early), or at once if past.
            if (event.kind === "head" && this.mode !== "autoplay") this.play.hitsounds.sliderEdge(slider, 0, slider.x);
            else
                this.play.timed.play(key, nestedSoundTime(slider, event), (when) =>
                    this.play.hitsounds.nested(slider, event, when)
                );
        });
        rules.headHit.add((_i, _t, error) => this.play.hud.onHit(error));
        // lazer's HealthDisplay flashes on every successful judgement (ticks and spins too).
        rules.objectJudged.add((info) => {
            if (info.result !== "miss") this.play.hud.onJudgement();
        });
        rules.nestedJudged.add((_i, _e, hit) => {
            if (hit) this.play.hud.onJudgement();
        });
        // A spin past the bonus limit has no judgement (lazer's tick is null), so no flash.
        rules.spun.add((_index, award) => {
            if (award !== "maxBonus") this.play.hud.onJudgement();
        });
        rules.spun.add((index, award) => {
            if (award !== "spin") this.play.hitsounds.spinnerBonus(elementAt(objects, index), award === "maxBonus");
        });
        this.play.score.comboBroken.add((previous) => {
            if (previous >= COMBO_BREAK_SOUND_MIN) this.play.hitsounds.comboBreak();
        });
        this.play.score.comboIncreased.add((combo) => this.play.bursts.onCombo(combo));
        this.play.health.failedSignal.add(() => this.startFail());
        this.play.input.pressed.add((time, x, y, button) => {
            // Only a real play takes presses: Autoplay and replays ignore the user's
            // (the driver also drops Relax's, but they're recorded for the key overlay).
            if (this.phase !== "playing" || !this.recorder) return;
            const p = this.toPlayfield(x, y);
            const e = this.recorder.press(time, p.x, p.y, button);
            this.play.driver.press(e.time, e.x, e.y);
        });
        this.play.input.anyPress.add((x, y) => {
            // Not a click on settings opened over the resume cursor.
            if (this.phase === "resuming" && this.play.resume.hits(x, y) && !this.game.overlays.anyOpen)
                this.finishResume();
        });

        const blur = () => {
            if (this.phase === "playing" && this.mode !== "autoplay" && !this.replay) this.pause();
            this.play.input.releaseAll();
            this.play.hud.holdingForHud = false;
        };
        const visibility = () => {
            if (document.visibilityState === "hidden") blur();
        };
        const wheel = (e: WheelEvent) => {
            if (e.altKey || !this.game.settings.wheelVolumeInGameplay.value) return;
            if (this.phase !== "playing" || this.game.volume.meterHovered) return;
            this.game.volume.adjust(wheelSteps(e));
        };
        // Esc (or the browser) took the pointer lock back: pause like Esc does.
        this.offs.push(
            this.game.input.pointerLock.lost.add(() => {
                if (this.phase === "playing" || this.phase === "resuming") this.pause();
            })
        );
        window.addEventListener("blur", blur);
        document.addEventListener("visibilitychange", visibility);
        window.addEventListener("wheel", wheel, { passive: true });
        this.offs.push(
            () => window.removeEventListener("blur", blur),
            () => document.removeEventListener("visibilitychange", visibility),
            () => window.removeEventListener("wheel", wheel)
        );
        const s = this.game.settings;
        this.offs.push(s.backgroundDim.bind(() => this.applyBackground(SETTING_BACKGROUND_FADE)));
        this.offs.push(s.backgroundBlur.bind(() => this.applyBackground(SETTING_BACKGROUND_FADE)));
        this.offs.push(s.kiaiFlash.bind((v) => (this.play.playfield.kiaiFlashes = v)));
        const instafade = () => this.play.playfield.setInstafade(s.instafadeCircles.value, s.instafadeSliders.value);
        this.offs.push(s.instafadeCircles.bind(instafade), s.instafadeSliders.bind(instafade));
        const hitObjects = () =>
            this.play.playfield.setHitObjectOptions({
                snakingIn: s.snakingIn.value,
                snakingOut: s.snakingOut.value,
                hideNumbers: s.hideNumbers.value,
                hideFollowPoints: s.hideFollowPoints.value,
            });
        this.offs.push(
            s.snakingIn.bind(hitObjects),
            s.snakingOut.bind(hitObjects),
            s.hideNumbers.bind(hitObjects),
            s.hideFollowPoints.bind(hitObjects)
        );
        this.offs.push(s.hitLighting.bind((v) => (this.play.playfield.judgements.hitLighting = v)));
        this.offs.push(s.hideGreat.bind((v) => (this.play.playfield.judgements.hideGreat = v)));
        // Switching skins silences the old skin's failsound and pause music (they'd otherwise play on).
        this.offs.push(
            this.game.skins.current.bind(() => {
                this.skinSoundsOff = true;
                this.stopFailSound();
                this.stopPauseLoop(LEAVE_FADE_MS);
            })
        );
        this.offs.push(s.beatmapHitsounds.bind((v) => (this.play.hitsounds.useBeatmapSamples = v)));
    }

    // ------------------------------------------------------------------
    // Layout
    // ------------------------------------------------------------------

    protected override onResize(w: number, h: number): void {
        if (!this.session) return;
        const { scale, x, y } = playfieldFrame(w, h);
        this.view = { scale, x, y };
        this.fieldWrap.scale.set(scale);
        this.fieldWrap.position.set(x, y);
        this.play.playfield.setPixelsPerUnit(scale * this.game.app.uiScale * this.game.app.renderer.resolution);
        this.play.hud.layout(w, h);
        this.play.bursts.layout(w, h);
        this.background?.layout(w, h);
        this.play.menu.resize(w, h);
        this.play.skip.layout(w, h);
        this.play.stablePlay.layout(w, h);
        this.play.holdButton.position.set(
            w - this.play.holdButton.w - HOLD_BUTTON_RIGHT_MARGIN,
            h - this.play.holdButton.h - HOLD_BUTTON_BOTTOM_MARGIN
        );
        this.failAnimation.layout(w, h);
        this.retryFade.clear().rect(0, 0, w, h).fill(Colors.black);
        this.flashlight?.resize(w, h);
        this.replayViewer?.layout(w, h);
    }

    private toPlayfield(x: number, y: number): { x: number; y: number } {
        return { x: (x - this.view.x) / this.view.scale, y: (y - this.view.y) / this.view.scale };
    }

    private toScreen(x: number, y: number): { x: number; y: number } {
        return { x: x * this.view.scale + this.view.x, y: y * this.view.scale + this.view.y };
    }

    // ------------------------------------------------------------------
    // Lifecycle
    // ------------------------------------------------------------------

    override onEntering(): void {
        // Gameplay keys must never be swallowed as text by a stray focused text box.
        this.game.textInput.blur();
        this.alpha = 0;
        this.fadeIn(ENTER_FADE_DURATION);
        // lazer's Player has no background parallax (the loader already turned it off).
        this.game.background.suppressParallax(this);
        this.background?.show();
        const cursor = this.game.cursor;
        // The gameplay cursor follows this play's skins (beatmap skin included).
        cursor.useSkin(this.play.skinChain);
        cursor.external = true;
        this.game.updateCursorVisibility();
        this.applyBackground(ENTER_BACKGROUND_FADE);
    }

    private applyBackground(duration: number): void {
        const s = this.game.settings;
        const bg = this.game.background;
        const breakLift = this.dimInBreak * BREAK_DIM_LIFT;
        bg.setDim(Math.max(0, s.backgroundDim.value * (1 - breakLift)), duration);
        bg.setBlur(s.backgroundBlur.value, duration);
    }

    private begin(): void {
        this.phase = "playing";
        this.play.input.enabled = this.mode !== "autoplay" && !this.replay;
        this.play.clock.start();
        this.playTimer.start();
        this.replayViewer?.start();
    }

    override onSuspending(): void {
        // Results are pushed on top: the music plays on, gameplay stops.
        this.releaseGameplay();
        this.fadeOut(SUSPEND_FADE_DURATION);
    }

    override onExiting(): number {
        // The loader offers "Calibrate using last play" from this (also after results → song select → play again).
        // Quit, retry or back: the attempt ends as left (a pass or fail already ended it).
        if (this.phase !== "loading") this.endAttempt("quit");
        const timing = this.playTiming;
        if (timing && this.phase !== "loading")
            beatmapOffsets().recordPlay(offsetKeyFor(this.options.selection.set, this.options.selection.diff), timing);
        this.releaseGameplay();
        if (this._exitReason?.kind !== "completed") this.play.clock.pause();
        this.fadeOut(EXIT_FADE_DURATION);
        return EXIT_FADE_DURATION;
    }

    /** Stop input, sounds and cursor control. Idempotent: suspend, exit and destroy all call it. */
    private releaseGameplay(): void {
        if (this.released) return;
        this.released = true;
        this.root.interactiveChildren = true;
        this.session?.hitsounds.stopAll();
        this.stopPauseLoop(LEAVE_FADE_MS);
        this.stopFailSound();
        for (const off of this.offs) off();
        this.offs.length = 0;
        this.game.background.releaseParallax(this);
        const cursor = this.game.cursor;
        cursor.external = false;
        cursor.useSkin(null);
        this.game.updateCursorVisibility();
        this.replayViewer?.dispose();
        this.background?.release();
    }

    // ------------------------------------------------------------------
    // Frame
    // ------------------------------------------------------------------

    override update(dt: number): void {
        if (!this.session || this.destroyed) return;
        this.sinceEnter += dt;
        if (this.phase === "loading" && this.sinceEnter > START_DELAY) this.begin();
        // Before the clock starts everything still draws, frozen at the start time.
        const time = this.phase === "loading" ? this.play.clock.frameTime : this.play.clock.tick(dt);
        const cursor = this.updateCursor(time, dt);
        this.updateCursorParticles(time, cursor.held);
        this.play.timed.sync();

        if (this.phase === "playing") {
            this.updateHorizon(time, dt);
            this.scheduleNested(time);
            this.feedRules(time, cursor);
            this.updateLoops(time);
            this.play.bursts.update(dt);
            this.nightcore?.update(this.horizon.song);
            this.sampleHealth(time);
            if (
                this.play.rules.finished &&
                time >= this.lastJudgementTime + RESULTS_DELAY &&
                time >= this.play.beatmap.endTime
            )
                this.complete();
        }
        this.updateSmoke(time, cursor);
        this.renderState(time, dt);
        this.updateSkip(time, dt);
        this.play.holdButton.visible = this.phase === "playing" || this.phase === "resuming";
        if (this.play.holdButton.visible)
            this.play.holdButton.update(dt, this.play.input, this.game.input.lastPointerKind.value === "touch");
        this.updateFlashlight(cursor, time);
        this.replayViewer?.update(
            dt,
            time,
            this.phase === "playing" || this.phase === "loading",
            this.game.input.pointer
        );
        this.play.resume.update(dt, this._w, this._h, this.play.input.x, this.play.input.y);
        if (this.restartPending) {
            // Outside the judgement loop that raised the fail.
            this.restartPending = false;
            this.retry(true);
            return;
        }
        if (this.phase === "failed") this.updateFail(dt);
        this.updatePauseLoop(dt);
        this.updateQuickRetry(dt);
    }

    /** Playfield, background, break dim and HUD for song time `time`. */
    private renderState(time: number, dt: number): void {
        // A fail holds the playfield, storyboard and stable's overlay at the moment of the fail.
        const shownTime = this.phase === "failed" ? this.failedAtTime : time;
        this.play.playfield.update(shownTime);
        this.background?.update({
            time,
            storyboardTime: shownTime,
            videoRunning: this.phase === "playing" || this.phase === "completed",
            playing: this.phase === "playing",
            rate: this.play.clock.rate,
            sounds: { timed: this.play.timed, until: this.horizon.song },
        });
        this.updateBreakDim(time);
        this.play.hud.update(dt, {
            time,
            // The mods' rate: a replay's playback speed doesn't change the song's length.
            rate: playbackRate(this.options.mods),
            score: this.play.score.score,
            accuracy: this.play.score.accuracy,
            combo: this.play.score.combo,
            maxCombo: this.play.score.maxCombo,
            hp: this.play.health.hp,
            grade: this.play.score.grade(this.options.mods.has("HD") || this.options.mods.has("FL")),
            down: this.keysDown,
            counts: this.keyCounts,
            // lazer's localUserPlaying (breaks and the intro count as "not playing").
            playing:
                this.phase === "playing" &&
                time >= this.playStart &&
                !this.play.hud.isBreak(time) &&
                !this.play.rules.finished,
            stats: this.liveStats(),
            hitErrors: this.play.rules.hitErrors,
        });
        this.play.stablePlay.update(shownTime, this.play.health.hp);
    }

    /**
     * Draw the player once offscreen (see prepare): HUD and playfield at
     * the start time, plus one object of each kind and every judgement,
     * so text, glyph atlases, textures and shader pipelines exist before
     * the first visible frame.
     */
    private warmUp(): void {
        const r = this.game.app.renderer;
        this.renderState(this.play.clock.frameTime, 0);
        this.play.skip.update(0);
        const restoreHud = this.play.hud.revealForWarmUp();
        // Drawn into the screen's own target, not a texture: WebGPU pipelines are
        // per target (format, MSAA, stencil), so only these are the ones gameplay
        // uses. The loader's frame, drawn after this in the same tick, replaces it.
        const render = (container: Container): void => r.render({ container, clear: true });
        try {
            this.play.playfield.warmUp(() => render(this.root));
            this.warmUpParticles(render);
        } catch (e) {
            console.warn("player warm-up failed", e);
        } finally {
            restoreHud();
        }
        // Back to the real start state.
        this.renderState(this.play.clock.frameTime, 0);
    }

    /**
     * Particle layers that stay empty (draw nothing, compile nothing) until
     * the cursor moves or the smoke key is held: draw a throwaway of each,
     * built like the real ones, so their pipelines exist too.
     */
    private warmUpParticles(render: (c: Container) => void): void {
        // Under a parent: a render's root container doesn't apply its own blend mode.
        const holder = new Container();
        const smoke = new SmokeLayer(this.play.skinChain);
        smoke.input(0, true, 0, 0);
        smoke.input(WARM_UP_SMOKE_TIME, true, WARM_UP_SMOKE_POSITION, WARM_UP_SMOKE_POSITION);
        smoke.draw(WARM_UP_SMOKE_TIME);
        holder.addChild(smoke);
        const trailSkin = resolveCursorSkin(this.play.skinChain, this.game.skins.default).trail;
        if (trailSkin) {
            const trail = new CursorTrail(trailSkin);
            trail.addPosition(0, 0);
            trail.addPosition(WARM_UP_TRAIL_POSITION, WARM_UP_TRAIL_POSITION);
            trail.tick(0);
            holder.addChild(trail);
        }
        render(holder);
        holder.destroy({ children: true });
    }

    /**
     * The player aims (lazer's LocalUserPlaying): not paused, failed or
     * finished, nor while autoplay, autopilot or a replay moves the cursor.
     * Confining the mouse "During gameplay" locks the pointer for this
     * (Game.syncPointerLock); high precision mouse locks it everywhere.
     */
    override get localUserPlaying(): boolean {
        const aiming = this.phase === "loading" || this.phase === "playing" || this.phase === "resuming";
        return !this.released && aiming && this.mode !== "autoplay" && this.mode !== "autopilot" && !this.replay;
    }

    /** Cursor in playfield coordinates; also drives the on-screen cursor. */
    private updateCursor(time: number, _dt: number): { x: number; y: number; held: boolean } {
        const c = this.game.cursor;
        // lazer swaps to the menu cursor once the pause / fail menu is up; autoplay keeps the user's cursor visible.
        c.gameplayActive = this.phase !== "paused" && !(this.phase === "failed" && this.play.menu.shown);
        c.replayLoaded = this.mode === "autoplay" || !!this.replay;
        c.playfieldScale = this.view.scale;
        c.circleSize = this.play.beatmap.difficulty.cs;
        const down = this.keysDown;
        c.setDownCount(+down.K1 + +down.K2 + +down.M1 + +down.M2);
        // A replay moves the gameplay cursor along its frames (the menus keep the user's).
        if (this.replay) {
            const r = this.replay.cursorAt(time);
            const sp = this.toScreen(r.x, r.y);
            c.moveTo(sp.x, sp.y);
            return { x: r.x, y: r.y, held: buttonMask(down) !== 0 };
        }
        // Autoplay/autopilot steer the cursor while playing; menus give it back to the pointer.
        if (this.auto && (this.phase === "playing" || this.phase === "completed")) {
            const a = this.auto.cursorAt(time);
            const sp = this.toScreen(a.x, a.y);
            c.moveTo(sp.x, sp.y);
            const held = this.mode === "autoplay" ? a.held : this.play.input.held;
            return { x: a.x, y: a.y, held };
        }
        c.moveTo(this.play.input.x, this.play.input.y, true);
        const p = this.toPlayfield(this.play.input.x, this.play.input.y);
        return { x: p.x, y: p.y, held: this.play.input.held };
    }

    /**
     * What the skin's star2 cursor particles show (lazer's LegacyCursorParticles):
     * break stars during breaks, kiai stars while a kiai slider is tracked or
     * a kiai spinner is spun.
     */
    private updateCursorParticles(time: number, held: boolean): void {
        const particles = this.game.cursor.gameplay.particles;
        const down = this.keysDown;
        const playing = this.phase === "playing";
        let kiai = false;
        const controlPoints = this.play.beatmap.controlPoints;
        if (playing && controlPoints.at(time).kiai) {
            const objects = this.play.beatmap.hitObjects;
            for (let index = this.loopStart; index < objects.length && !kiai; index++) {
                const hitObject = elementAt(objects, index);
                if (hitObject.time > time) break;
                if (time > hitObject.endTime || !controlPoints.at(hitObject.time).kiai) continue;
                const state = elementAt(this.play.rules.states, index);
                if (state.kind === "slider") kiai = state.tracking;
                else if (state.kind === "spinner") kiai = held && state.result === null;
            }
        }
        particles.state = {
            kiai,
            breakTime: playing && this.play.hud.isBreak(time),
            left: down.K1 || down.M1,
            right: down.K2 || down.M2,
            running: playing || this.phase === "completed",
            rate: this.play.clock.rate,
        };
    }

    /** Held gameplay buttons as shown (key overlay, cursor): Autoplay's, the replay's or the user's. */
    private get keysDown(): Readonly<Record<GameplayButton, boolean>> {
        if (this.autoplayKeys) return this.autoplayKeys.down;
        return this.replay ? this.replay.down : this.play.input.down;
    }

    /** Presses per gameplay button for the key overlay, from the same source as `keysDown`. */
    private get keyCounts(): Readonly<Record<GameplayButton, number>> {
        if (this.autoplayKeys) return this.autoplayKeys.counts;
        return this.replay ? this.replay.counts : this.play.input.counts;
    }

    /**
     * Judge up to `time`. A real play judges exactly the frames it records
     * (lazer's ReplayRecorder rate), a replay feeds back the recorded events
     * as the clock passes them, and Autoplay steps every frame.
     */
    private feedRules(time: number, cursor: CursorState): void {
        if (this.replay) {
            // A seek catches up many events in one frame: judge them without a burst of hitsounds.
            this.catchingUp = time - this.lastFedTime > CATCH_UP_MS;
            this.replay.advance(time, (e) => this.play.driver.apply(e));
            this.catchingUp = false;
            this.lastFedTime = time;
        } else if (this.recorder) {
            const f = this.recorder.frame(
                time,
                cursor.x,
                cursor.y,
                buttonMask(this.play.input.down) | (this.play.input.smoke ? SMOKE_BIT : 0)
            );
            if (f) this.play.driver.apply(f);
        } else {
            this.play.driver.step(time, cursor);
        }
    }

    /**
     * The smoke key draws along the cursor on the gameplay clock: the
     * player's own key, or the replay's recorded one. Autoplay has none.
     * A press also ripples the cursor, like every osu! action in lazer.
     */
    private updateSmoke(time: number, cursor: { x: number; y: number }): void {
        const on = this.replay ? this.replay.smoke : this.mode !== "autoplay" && this.play.input.smoke;
        if (this.play.smoke.input(time, on, cursor.x, cursor.y)) this.game.cursor.gameplay.ripple();
        this.play.smoke.draw(time);
    }

    /**
     * How far ahead this frame schedules music-locked sounds: a couple of
     * frames past the audio clock (TimedSounds.lookaheadMs), as context
     * time and as the music's song time (the clock plus the user's offset,
     * which moves judgement but not the music's own sounds).
     */
    private updateHorizon(time: number, dt: number): void {
        const ahead = lookaheadMs(dt);
        this.horizon.context = this.game.audio.context.currentTime + ahead / MILLISECONDS_PER_SECOND;
        this.horizon.song = time + (Number(this.options.track.userOffsetMs) || 0) + ahead * this.play.clock.rate;
    }

    /**
     * Look-ahead for slider tick, repeat and end sounds: while a slider is
     * tracked, each sound due before the horizon starts at the music's exact
     * moment for it (TimedSounds). Judgement keeps it on a hit and calls it
     * off on a miss (a slider let go in the last few ms may still tick).
     */
    private scheduleNested(time: number): void {
        const objects = this.play.beatmap.hitObjects;
        const autoplay = this.mode === "autoplay";
        for (let index = this.loopStart; index < objects.length; index++) {
            const hitObject = elementAt(objects, index);
            if (hitObject.time - SOUND_WINDOW_MS > time) break;
            const state = elementAt(this.play.rules.states, index);
            // Autoplay's own hits are certain, so they're scheduled too (its presses are frame-driven).
            if (autoplay && state.result === null && hitObject.time > time - SOUND_WINDOW_MS) {
                if (hitObject.kind === "circle")
                    this.play.timed.schedule(`${index}:c`, hitObject.time, this.horizon.context, (when) =>
                        this.play.hitsounds.hit(hitObject, when)
                    );
                else if (hitObject.kind === "slider" && state.kind === "slider" && state.headHit === null) {
                    this.play.timed.schedule(`${index}:0`, hitObject.time, this.horizon.context, (when) =>
                        this.play.hitsounds.sliderEdge(hitObject, 0, hitObject.x, when)
                    );
                }
            }
            if (hitObject.kind !== "slider" || state.kind !== "slider" || !state.tracking || state.result !== null)
                continue;
            for (let eventIndex = Math.max(1, state.nextEvent); eventIndex < hitObject.events.length; eventIndex++) {
                const event = elementAt(hitObject.events, eventIndex);
                if (event.time > time + SOUND_WINDOW_MS) break;
                this.play.timed.schedule(
                    `${index}:${eventIndex}`,
                    nestedSoundTime(hitObject, event),
                    this.horizon.context,
                    (when) => this.play.hitsounds.nested(hitObject, event, when)
                );
            }
        }
    }

    /** Slider slide and spinner spin loops follow the tracking state. */
    private updateLoops(time: number): void {
        const objects = this.play.beatmap.hitObjects;
        while (this.loopStart < objects.length && elementAt(objects, this.loopStart).endTime < time - SOUND_WINDOW_MS)
            this.loopStart++;
        for (let index = this.loopStart; index < objects.length; index++) {
            const hitObject = elementAt(objects, index);
            if (hitObject.time - SOUND_WINDOW_MS > time) break;
            const state = elementAt(this.play.rules.states, index);
            const during = time >= hitObject.time && time < hitObject.endTime;
            if (hitObject.kind === "slider" && state.kind === "slider") {
                this.play.hitsounds.setSliding(hitObject, state.tracking && during);
            } else if (state.kind === "spinner") {
                const spinning = during && state.rpm > SPIN_SOUND_MIN_RPM;
                this.play.hitsounds.setSpinning(
                    hitObject,
                    spinning,
                    state.required > 0 ? state.progress / state.required : 1
                );
            }
        }
    }

    private sampleHealth(time: number): void {
        if (time < this.play.beatmap.startTime || time < this.nextHealthSample) return;
        this.healthGraph.push([time, this.play.health.hp]);
        this.nextHealthSample = time + HEALTH_SAMPLE_MS;
    }

    private updateBreakDim(time: number): void {
        const target = this.play.hud.isBreak(time) && this.phase === "playing" ? 1 : 0;
        if (target !== this.dimInBreak) {
            this.dimInBreak = target;
            this.applyBackground(BREAK_BACKGROUND_FADE);
        }
    }

    private updateSkip(time: number, dt: number): void {
        const can = this.phase === "playing" && time < this.skipTarget - SKIP_CUTOFF;
        this.play.skip.available = can;
        if (can)
            this.play.skip.remaining = clamp01(
                (this.skipTarget - time) / Math.max(1, this.skipTarget - this.play.clock.startTime)
            );
        this.play.skip.update(dt);
    }

    private doSkip(): void {
        if (!this.play.skip.available) return;
        this.game.uiSounds.click();
        this.play.clock.seek(this.skipTarget);
        this.play.stablePlay.seeked();
    }

    // ------------------------------------------------------------------
    // Beatmap offset (lazer's IncreaseOffset / DecreaseOffset in gameplay)
    // ------------------------------------------------------------------

    /**
     * Nudge this difficulty's offset by `step` ms. Like lazer, only while
     * it can't affect a judgement already under way: before the first
     * object, in breaks, or paused.
     */
    private adjustBeatmapOffset(step: number): void {
        if (this.options.replay) return;
        const time = this.play.clock.frameTime;
        const quiet =
            this.phase === "paused" ||
            this.phase === "loading" ||
            (this.phase === "playing" && (time < this.playStart || this.play.hud.isBreak(time)));
        const store = beatmapOffsets();
        const key = offsetKeyFor(this.options.selection.set, this.options.selection.diff);
        if (quiet) store.set(key, store.get(key) + step);
        this.showOffsetToast(quiet ? null : strings().player.offset.adjustRefused);
    }

    private offsetToast: Text | null = null;

    private showOffsetToast(warning: string | null): void {
        if (!this.offsetToast) {
            this.offsetToast = label("", { size: 16, weight: "700", shadow: true });
            this.offsetToast.anchor.set(ANCHOR_CENTRE, 0);
            this.root.addChild(this.offsetToast);
        }
        const t = this.offsetToast;
        const v = beatmapOffsets().get(offsetKeyFor(this.options.selection.set, this.options.selection.diff));
        t.text = warning ?? strings().player.offset.adjusted(formatBeatmapOffset(v));
        t.tint = warning ? Colors.yellow : Colors.white;
        t.position.set(this._w / 2, OFFSET_TOAST_TOP);
        tweener.kill(t, ["alpha"]);
        t.alpha = 1;
        tween(t, { alpha: 0 }, { duration: 600, delay: 1400 });
    }

    /**
     * The Flashlight mod (see gameplay/Flashlight): it runs on song time like
     * lazer's (frozen while paused, faster under DT). lazer's IsBreakTime also
     * covers the intro until 2 s before the first object (its shrink delayed by
     * BREAK_FADE_DURATION, as when leaving a break) and everything after the
     * last judgement.
     */
    private updateFlashlight(cursor: { x: number; y: number }, time: number): void {
        const fl = this.flashlight;
        if (!fl) return;
        const dt = Number.isNaN(this.flashlightTime) ? 0 : time - this.flashlightTime;
        this.flashlightTime = time;
        const introBreakEnd = this.firstObjectTime - FLASHLIGHT_INTRO_LEAD_MS + BREAK_FADE_MS;
        const inBreak = this.play.hud.isBreak(time) || time < introBreakEnd || this.play.rules.finished;
        fl.update(
            dt,
            {
                cursorX: cursor.x,
                cursorY: cursor.y,
                combo: this.play.score.combo,
                inBreak,
                sliderTracking: this.sliderTracked(time),
            },
            this.view.scale,
            (x, y) => this.toScreen(x, y)
        );
    }

    /** A started slider is being held right now (OsuFlashlight.OnSliderTrackingChange). */
    private sliderTracked(time: number): boolean {
        const objects = this.play.beatmap.hitObjects;
        for (let index = this.loopStart; index < objects.length; index++) {
            const hitObject = elementAt(objects, index);
            if (hitObject.time > time) break;
            if (hitObject.kind !== "slider" || time >= hitObject.endTime) continue;
            const state = elementAt(this.play.rules.states, index);
            if (state.kind === "slider" && state.tracking) return true;
        }
        return false;
    }

    // ------------------------------------------------------------------
    // Pause / resume
    // ------------------------------------------------------------------

    pause(): void {
        if (this.phase !== "playing" && this.phase !== "resuming") return;
        this.phase = "paused";
        this.playTimer.pause();
        this.play.clock.pause();
        this.play.hitsounds.stopAll();
        this.play.input.enabled = false;
        this.play.input.releaseAll();
        this.play.resume.hide();
        this.pausedCursor = { x: this.play.input.x, y: this.play.input.y };
        this.allowOverlays = true;
        const text = strings().player.menu;
        this.play.menu.show({
            title: text.pausedTitle,
            description: text.pausedDescription,
            entries: [
                {
                    caption: text.continue,
                    color: KangaColors.strokeFrom,
                    action: () => this.continuePlay(),
                    element: "continue",
                },
                { caption: text.retry, color: KangaColors.strokeMid, action: () => this.retry(), element: "retry" },
                { caption: text.quit, color: KangaColors.strokeTo, action: () => this.quit(), element: "back" },
            ],
            back: "first",
            ...this.menuInfo(),
        });
    }

    /**
     * The skin's pause-loop while the pause menu is up (stable's pause
     * music; lazer fades it in and out with the menu). Only a skin's:
     * kosu's default skin has none.
     */
    private updatePauseLoop(dt: number): void {
        const want = this.phase === "paused" && this.play.menu.shown && !this.released && !this.skinSoundsOff;
        if (want && !this.pauseLoop) {
            const buf = this.skinSample("pause-loop");
            if (!buf) return;
            this.pauseLoop = this.game.samples.startLoopBuffer(buf, 0);
            this.pauseLoopVolume = 0;
        }
        const loop = this.pauseLoop;
        if (!loop) return;
        this.pauseLoopVolume = clamp01(this.pauseLoopVolume + (want ? dt : -dt) / PAUSE_LOOP_FADE);
        loop.setVolume(this.pauseLoopVolume);
        if (!want && this.pauseLoopVolume <= 0) this.stopPauseLoop();
    }

    private stopPauseLoop(fadeMs = 0): void {
        this.pauseLoop?.stop(fadeMs);
        this.pauseLoop = null;
    }

    private stopFailSound(): void {
        this.failSound?.stop(LEAVE_FADE_MS);
        this.failSound = null;
    }

    /** A skin sound: the map's own (with beatmap hitsounds on), else the skins in the chain. */
    private skinSample(name: string): AudioBuffer | null | undefined {
        const fromMap = this.game.settings.beatmapHitsounds.value ? this.options.beatmapSkin?.sample(name) : undefined;
        return fromMap !== undefined ? fromMap : this.play.skinChain.sample(name);
    }

    /** Play the first of `names` a skin has (a deliberately blank one stays silent); false when none has any. */
    private playSkinSample(names: readonly string[]): boolean {
        if (this.released) return false;
        for (const n of names) {
            const buf = this.skinSample(n);
            if (buf === undefined) continue;
            if (buf) this.game.samples.playBuffer(buf, 1);
            return true;
        }
        return false;
    }

    /** lazer's play info under the menu buttons. */
    private menuInfo(): { retries: number; progress: number; accuracy: number } {
        const b = this.play.beatmap;
        const span = b.endTime - b.startTime;
        const time = this.phase === "failed" ? this.failedAtTime : this.play.clock.frameTime;
        return {
            retries: this.options.retryCount,
            progress: span > 0 ? clamp01((time - b.startTime) / span) * PERCENT_PER_UNIT : 0,
            accuracy: this.play.score.accuracy,
        };
    }

    private continuePlay(): void {
        if (this.phase !== "paused") return;
        this.play.menu.hide();
        // Still paused until the cursor is clicked: overlays stay allowed until then.
        this.game.overlays.hideAll();
        const needsAim =
            this.mode !== "autoplay" &&
            this.mode !== "autopilot" &&
            !this.replay &&
            this.play.clock.frameTime > this.playStart;
        if (!needsAim) {
            this.finishResume();
            return;
        }
        this.phase = "resuming";
        this.play.resume.show(
            this.pausedCursor.x,
            this.pausedCursor.y,
            this.play.beatmap.difficulty.circleRadius * this.view.scale
        );
    }

    private finishResume(): void {
        this.play.resume.hide();
        this.phase = "playing";
        this.allowOverlays = false;
        this.game.overlays.hideAll();
        this.replayViewer?.resumed();
        // A replay's own pauses are among its events; pausing while watching changes nothing.
        if (this.recorder) this.play.driver.apply(this.recorder.resume(this.play.clock.frameTime));
        else if (!this.replay) this.play.driver.resume();
        this.play.input.enabled = this.mode !== "autoplay" && !this.replay;
        this.play.clock.resume();
        this.playTimer.resume();
    }

    // ------------------------------------------------------------------
    // Fail / complete / leave
    // ------------------------------------------------------------------

    private startFail(): void {
        if (this.phase === "failed" || this.phase === "completed") return;
        // At the fail itself, not when its animation ends (lazer submits the fail here too).
        this.endAttempt("failed");
        if (restartOnFail(this.options.mods)) {
            // lazer's Player.onFail: a fail override with RestartOnFail (SD / PF
            // "Restart on fail") restarts at once (quick restart), with no fail animation.
            this.phase = "failed";
            this.failedAtTime = this.play.clock.frameTime;
            this.play.input.enabled = false;
            this.play.hitsounds.stopAll();
            this.play.clock.freeze();
            this.restartPending = true;
            return;
        }
        this.phase = "failed";
        this.failedAtTime = this.play.clock.frameTime;
        this.game.overlays.hideAll();
        // Not playing any more: settings may be opened over the fail animation and menu.
        this.allowOverlays = true;
        this.play.menu.hide();
        this.play.input.enabled = false;
        this.play.hitsounds.stopAll();
        this.play.clock.freeze();
        this.options.track.failSlowdown(FAIL_DURATION);
        this.background?.fail();
        // A skin (or the map, with beatmap hitsounds on) may bring its own failsound.
        const fromMap = this.game.settings.beatmapHitsounds.value
            ? this.options.beatmapSkin?.sample("failsound")
            : undefined;
        const own = fromMap !== undefined ? fromMap : this.play.skinChain.sample("failsound");
        if (own) this.failSound = this.game.samples.playStoppable(own, 1);
        else if (own === undefined) this.failSound = this.game.uiSounds.playStoppable("Gameplay/failsound");
        this.play.menu.visible = false;
        // A red flash, then the gameplay becomes a black card that shrinks, tilts and
        // greys out over a background darkened to 30% (lazer's FailAnimationContainer).
        this.failAnimation.start(this._w, this._h);
        const s = this.game.settings;
        this.game.background.setDim(1 - (1 - s.backgroundDim.value) * FAIL_BACKGROUND_BRIGHTNESS, 60);
    }

    /** Back during the fail animation jumps to its end: the retry/quit menu at once (lazer). */
    private skipFailAnimation(): void {
        this.options.track.pause();
        this.failAnimation.skipToEnd();
        this.updateFail(0);
    }

    private updateFail(dt: number): void {
        // lazer's FailAnimation: objects drop away, everything fades to grey.
        const progress = this.failAnimation.update(dt);
        this.play.playfield.failDrop(progress);
        this.play.hud.alpha = 1 - progress;
        if (progress >= 1 && !this.play.menu.shown) {
            const text = strings().player.menu;
            this.play.menu.show({
                title: text.failedTitle,
                description: text.failedDescription,
                entries: [
                    { caption: text.retry, color: KangaColors.strokeMid, action: () => this.retry(), element: "retry" },
                    { caption: text.quit, color: KangaColors.strokeTo, action: () => this.quit(), element: "back" },
                ],
                // lazer's fail overlay: Back presses its last button (Quit).
                back: "last",
                ...this.menuInfo(),
            });
        }
    }

    private complete(): void {
        if (this.phase !== "playing") return;
        this.phase = "completed";
        this._exitReason = { kind: "completed" };
        this.endAttempt("passed");
        this.play.input.enabled = false;
        this.play.hitsounds.stopAll();
        // lazer: results of a replay show that score, and nothing new is saved.
        const watched = this.options.replay;
        this.healthGraph.push([this.play.beatmap.endTime, this.play.health.hp]);
        const result = scoreResultOf({
            set: this.options.selection.set,
            difficulty: this.options.selection.diff,
            mods: this.options.mods,
            beatmap: this.play.beatmap,
            score: this.play.score,
            hitErrors: this.play.rules.hitErrors,
            healthGraph: this.healthGraph,
            player: watched ? watched.player : this.game.profile.name.value,
            date: watched ? watched.date : Date.now(),
            stars: this.playedStars(),
            pp: this.finalPerformance(),
        });
        const recorded: ReplayInfo | null =
            !watched && this.recorder
                ? {
                      events: this.recorder.events,
                      mods: result.mods,
                      modSettings: result.modSettings,
                      mechanics: this.play.rules.mechanics,
                      player: result.player,
                      date: result.date,
                  }
                : null;
        if (recorded) void this.saveScore(result, recorded);
        const replay = watched ?? recorded;
        tween(this.root, { alpha: 0 }, { duration: 400 }).finished.then(() => {
            if (this.destroyed || !this.isCurrent) return;
            this.push(
                new ResultsScreen(result, this.options.selection, {
                    replay,
                    allowRetry: !watched,
                    // The skin's applause (a beatmap's with "Beatmap hitsounds" on), like osu!stable's.
                    applause: skinApplause(
                        [
                            this.game.settings.beatmapHitsounds.value ? this.options.beatmapSkin : null,
                            this.game.skins.current.value,
                        ],
                        result.grade
                    ),
                    // The play's skins: a skin's ranking screen and grade letters.
                    skin: this.play.skinChain,
                    // Back through the loader beneath (lazer's Player.Restart from results).
                    onRetry: (quick) => this.restartFromResults(quick),
                })
            );
        });
    }

    /** The judgements so far, as the pp calculator takes them. */
    private liveStats(): LiveScoreStats {
        const s = this.play.score;
        return {
            great: s.count300,
            ok: s.count100,
            meh: s.count50,
            miss: s.countMiss,
            maxCombo: s.maxCombo,
            accuracy: s.accuracy,
            sliderEndsJudged: s.sliderEndsTotal,
            sliderEndsHit: s.sliderEndsHit,
            tickMisses: s.sliderTicksTotal - s.sliderTicksHit,
        };
    }

    /** The play's pp (an estimate, see gameplay/performance), or null if it can't be worked out. */
    private finalPerformance(): number | null {
        try {
            const pp = this.play.hud.performance.pp(this.liveStats());
            return Number.isFinite(pp) ? pp : null;
        } catch (e) {
            console.warn("pp calculation failed", e);
            return null;
        }
    }

    /** The difficulty's rating scaled to the mods played (see select/modStars). */
    private playedStars(): number | null {
        const base = this.options.selection.diff.stars;
        const relevant = ratingMods(this.options.mods);
        if (base === null || !relevant) return base;
        try {
            // Built as song select's modAdjustedStars does (legacy tails), so the figures match.
            const nomod = calculateDifficulty(buildPlayableBeatmap(this.options.data, NO_MODS)).stars;
            const played = calculateDifficulty(
                buildPlayableBeatmap(this.options.data, relevant),
                playbackRate(relevant)
            ).stars;
            return nomod > 0 ? Math.round(base * (played / nomod) * STAR_ROUNDING_FACTOR) / STAR_ROUNDING_FACTOR : base;
        } catch {
            return base;
        }
    }

    private async saveScore(result: ScoreResult, replay: ReplayInfo): Promise<void> {
        try {
            if (!this.userId) throw new Error("the play was never built, so it has no user");
            await submitScore(this.game.scores, result, replay, this.userId);
        } catch (error) {
            console.warn("saving score failed", error);
            this.game.notifications.error(strings().player.scoreSaveFailed);
        }
    }

    /** `quick`: straight back into gameplay; otherwise through the loader's screen (lazer's Restart(quickRestart)). */
    private retry(quick = false): void {
        this.restart(quick, null);
    }

    private restart(quick: boolean, replayStartAt: number | null): void {
        if (this._exitReason) return;
        this._exitReason = { kind: "retry", quick, replay: this.replayViewer?.restartFrom(replayStartAt) ?? null };
        this.play.menu.hide();
        this.exit();
    }

    /** Results' Retry: the results screen goes with this Player, and the loader restarts. */
    private restartFromResults(quick: boolean): void {
        if (this._exitReason?.kind !== "completed" || this.destroyed) return;
        this._exitReason = { kind: "retry", quick, replay: this.replayViewer?.restartFrom(null) ?? null };
        this.exit();
    }

    /** The play's timing for the loader's offset calibration (null: not the player's own timed play). */
    get playTiming(): PlayTiming | null {
        const session = this.session;
        if (!session || this.options.replay || this.mode === "autoplay" || this.mode === "relax") return null;
        return {
            hitErrors: session.rules.hitErrors,
            rate: session.clock.rate,
            offset: beatmapOffsets().get(offsetKeyFor(this.options.selection.set, this.options.selection.diff)),
        };
    }

    /**
     * End this attempt once: stop its timer and log it, as lazer submits a
     * pass, a fail or a quit. Only the player's own plays count (not
     * autoplay or a watched replay), and an attempt without a hit or with a
     * zero score leaves no entry (lazer's no-hit rule).
     */
    private endAttempt(outcome: PlayOutcome): void {
        if (this.attemptEnded) return;
        this.attemptEnded = true;
        const playTimeMs = this.playTimer.stop();
        const userId = this.userId;
        if (this.options.replay || this.mode === "autoplay" || userId === null) return;
        const score = this.play.score;
        if (!isRecordableAttempt(score)) return;
        const entry = attemptEntryOf({
            set: this.options.selection.set,
            difficulty: this.options.selection.diff,
            beatmap: this.play.beatmap,
            mods: this.options.mods,
            score,
            userId,
            outcome,
            playTimeMs,
            date: Date.now(),
            pp: outcome === "passed" ? this.finalPerformance() : null,
        });
        this.game.plays.add(entry).catch((error) => console.error("[plays] saving the attempt failed", error));
    }

    private quit(): void {
        if (this._exitReason) return;
        this._exitReason = { kind: "quit" };
        this.play.menu.hide();
        this.game.uiSounds.back();
        this.exit();
    }

    // ------------------------------------------------------------------
    // Keys
    // ------------------------------------------------------------------

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        if (this.play.menu.shown && this.play.menu.onKey(e, action)) return true;
        if (this.phase === "resuming" || this.phase === "playing") {
            if (this.play.input.keyDown(e)) return true;
        }
        const is = (a: Action) => this.game.input.matches(e, a);
        if (is("quickRetry") || is("quickExit")) {
            if (!e.repeat && this.phase !== "completed")
                this.holdAction = is("quickRetry") ? "quickRetry" : "quickExit";
            return true;
        }
        if (is("toggleInGameInterface")) {
            // lazer's ToggleInGameInterface: cycles the (persisted) HUD visibility mode.
            const mode = this.play.hud.cycleVisibilityMode();
            const modeNames = strings().settings.gameplay.hudVisibility.options;
            this.game.notifications.info(strings().player.hudVisibility(modeNames[mode]));
            return true;
        }
        if (is("toggleInGameLeaderboard")) {
            // lazer's ToggleInGameLeaderboard (persisted, like the setting).
            if (!e.repeat) {
                const shown = this.play.hud.toggleLeaderboard();
                this.game.notifications.info(strings().player.gameplayLeaderboard(shown));
            }
            return true;
        }
        if (is("increaseOffset") || is("decreaseOffset")) {
            this.adjustBeatmapOffset(is("increaseOffset") ? 1 : -1);
            return true;
        }
        if (this.replayViewer?.onKey(e, is, this.play.skip.available)) return true;
        if (e.key === "Control") {
            // lazer's HoldForHUD.
            this.play.hud.holdingForHud = true;
            return false;
        }
        if (is("back")) {
            if (this.phase === "playing" || this.phase === "resuming") this.pause();
            else if (this.phase === "failed" && !this.play.menu.shown) this.skipFailAnimation();
            return true;
        }
        if (is("pauseGameplay")) {
            if (this.phase === "playing") this.pause();
            return true;
        }
        if (is("skip")) {
            this.doSkip();
            return true;
        }
        return false;
    }

    override onKeyUp(e: KeyboardEvent): void {
        this.play.input.keyUp(e);
        if (e.key === "Control") this.play.hud.holdingForHud = false;
        if (this.holdAction && this.game.input.releases(e, this.holdAction)) this.holdAction = null;
    }

    /**
     * Hold ` to retry or Ctrl+` to exit (lazer's HotkeyRetryOverlay /
     * HotkeyExitOverlay): the screen fades to black, release cancels.
     */
    private updateQuickRetry(dt: number): void {
        const action = this.holdAction;
        if (action) {
            if (action !== this.fadingFor) this.quickRetryHeld = 0;
            this.fadingFor = action;
            this.quickRetryHeld += dt;
        } else {
            this.quickRetryHeld = Math.max(0, this.quickRetryHeld - dt * 2);
        }
        const hold = this.game.settings.holdToConfirmMs.value;
        this.retryFade.alpha = hold > 0 ? clamp01(this.quickRetryHeld / hold) : 0;
        // Only while the key is down: with a 0 ms hold time, "held ≥ 0" is always true.
        if (action && this.quickRetryHeld >= hold && !this._exitReason) {
            this.holdAction = null;
            if (action === "quickRetry") this.retry(true);
            else this.quit();
        }
    }

    override destroy(): void {
        this.releaseGameplay();
        this.avatarOff?.();
        this.avatarOff = null;
        super.destroy({ children: true });
    }
}
