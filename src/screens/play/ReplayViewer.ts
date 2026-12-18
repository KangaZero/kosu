import type { MusicTrack } from "@/audio/MusicTrack";
import { Disposer } from "@/core/Signal";
import type { GameplayClock } from "@/gameplay/GameplayClock";
import { audioPitch, type ModSet, playbackRate, preservesPitch } from "@/gameplay/mods";
import { clampReplaySpeed, REPLAY_SPEED_DEFAULT, replayTrackRate } from "@/gameplay/replay/playbackSpeed";
import type { Action } from "@/input/bindings";
import { ReplayIndicator } from "@/screens/play/ReplayIndicator";
import { ReplaySettingsOverlay } from "@/screens/play/ReplaySettingsOverlay";
import type { GameSettings } from "@/settings/Settings";

/** lazer's replay keyboard seek amount. */
const REPLAY_SEEK_MS = 5000;
/** A seek backwards by less than this is ignored: a rebuild isn't worth it. */
const MIN_BACKWARD_SEEK_MS = 50;
/** Speeds closer than this count as applied. */
const SPEED_EPSILON = 1e-6;

/** The replay viewer's own controls (lazer keeps them on the ReplayPlayer). */
export interface ReplayViewState {
    readonly speed: number;
    readonly settingsPinned: boolean;
    readonly paused: boolean;
}

/** Where a rebuilt replay viewer picks up, with the viewer's controls as they were. */
export interface ReplayRestart {
    /** Song time to start watching from (a backward seek); null starts at the beginning. */
    readonly startAt: number | null;
    readonly view: ReplayViewState;
}

/** What the viewer drives in the player. */
export interface ReplayViewerHost {
    readonly clock: Pick<GameplayClock, "frameTime" | "startTime" | "paused" | "pause" | "resume" | "seek">;
    readonly track: Pick<MusicTrack, "playbackRate" | "setRate">;
    readonly mods: ModSet;
    /** The end of the seekable range (song time). */
    readonly endTime: number;
    /** The replay runs: not on the pause or fail menu, not finished. */
    watching(): boolean;
    /** The player has let go of gameplay (left, or covered by results). */
    released(): boolean;
    stopSounds(): void;
    /** Rebuild the player from song time `time`: judgement can't run backwards. */
    restartAt(time: number): void;
}

export interface ReplayViewerOptions {
    readonly settings: GameSettings;
    /** The indicator's text ("Watching … play …"). */
    readonly title: string;
    /** The key that pins the settings panel, for its hint. */
    readonly settingsKeyLabel: string;
    /** A rebuild's position and controls, from the previous viewer. */
    readonly restart: ReplayRestart | null;
}

/**
 * lazer's ReplayPlayer controls: pause, seek (forward on the clock,
 * backward by rebuilding the player) and playback speed, with the replay
 * settings panel and the "watching" indicator.
 */
export class ReplayViewer {
    readonly indicator: ReplayIndicator;
    readonly overlay: ReplaySettingsOverlay;
    private paused = false;
    /** The playback speed the track runs at (see applySpeed). */
    private speedApplied: number;
    private speedApplying = false;
    private readonly restart: ReplayRestart | null;
    private readonly disposer = new Disposer();

    constructor(
        private readonly host: ReplayViewerHost,
        options: ReplayViewerOptions
    ) {
        this.restart = options.restart;
        this.indicator = new ReplayIndicator(options.title);
        const overlay = new ReplaySettingsOverlay(options.settings, REPLAY_SEEK_MS, options.settingsKeyLabel);
        this.overlay = overlay;
        const view = options.restart?.view;
        overlay.speed.value = view?.speed ?? REPLAY_SPEED_DEFAULT;
        overlay.pinned.value = view?.settingsPinned ?? false;
        overlay.onTogglePause = () => this.togglePause();
        overlay.onSeek = (time) => this.seekTo(time);
        overlay.onSeekBy = (delta) => this.seekBy(delta);
        // A rebuild (backward seek) gets the track still running at the previous Player's speed.
        this.speedApplied = host.track.playbackRate / playbackRate(host.mods);
        this.disposer.add(overlay.speed.bind(() => void this.applySpeed(), true));
    }

    /** The clock started: pick up a rebuild's position and pause. */
    start(): void {
        const restart = this.restart;
        if (!restart) return;
        const clock = this.host.clock;
        if (restart.startAt !== null && restart.startAt > clock.frameTime) clock.seek(restart.startAt);
        if (restart.view.paused) this.togglePause();
    }

    /** Where a rebuilt viewer picks up, with the controls as they are now. */
    restartFrom(startAt: number | null): ReplayRestart {
        return {
            startAt,
            view: { speed: this.overlay.speed.value, settingsPinned: this.overlay.pinned.value, paused: this.paused },
        };
    }

    /** The player resumed from its pause menu: the viewer's own pause is over too. */
    resumed(): void {
        this.paused = false;
    }

    togglePause(): void {
        if (!this.host.watching()) return;
        this.paused = !this.paused;
        if (this.paused) {
            this.host.clock.pause();
            this.host.stopSounds();
        } else {
            this.host.clock.resume();
        }
    }

    seekBy(delta: number): void {
        if (!this.host.watching()) return;
        this.seekTo(this.host.clock.frameTime + delta);
    }

    /** Seek to song time `time` (the keys and the settings' seek bar). */
    seekTo(time: number): void {
        if (!this.host.watching()) return;
        const clock = this.host.clock;
        const now = clock.frameTime;
        const target = Math.max(clock.startTime, Math.min(this.host.endTime, time));
        if (target >= now) {
            // Forward: the replay's events catch up (silently) on the next frame.
            if (target > now) clock.seek(target);
            return;
        }
        if (now - target < MIN_BACKWARD_SEEK_MS) return;
        this.host.restartAt(target);
    }

    layout(width: number, height: number): void {
        this.indicator.layout(width, height);
        this.overlay.resize(width, height);
    }

    /** `visible`: not over the pause or fail menus, nor after the end. */
    update(deltaMs: number, time: number, visible: boolean, pointer: { x: number; y: number }): void {
        this.overlay.visible = visible;
        if (!visible) return;
        this.overlay.update(deltaMs, {
            time,
            start: this.host.clock.startTime,
            end: this.host.endTime,
            paused: this.paused,
            pointer,
        });
    }

    /** lazer's ReplayPlayer keys: pause (Space doubles as skip while the intro can be skipped) and seek. */
    onKey(event: KeyboardEvent, matches: (action: Action) => boolean, skipAvailable: boolean): boolean {
        if (matches("toggleReplaySettings")) {
            if (!event.repeat) this.overlay.toggle();
            return true;
        }
        if (matches("togglePauseReplay") && !(matches("skip") && skipAvailable)) {
            if (!event.repeat) this.togglePause();
            return true;
        }
        if (matches("seekReplayForward") || matches("seekReplayBackward")) {
            this.seekBy(matches("seekReplayForward") ? REPLAY_SEEK_MS : -REPLAY_SEEK_MS);
            return true;
        }
        return false;
    }

    dispose(): void {
        this.disposer.dispose();
    }

    /**
     * Run the track at the settings' speed (lazer's UserPlaybackRate: tempo
     * on top of the mods' rate, pitch kept). Only the clock's rate changes;
     * the replay's events still apply at their own times, so judgement
     * doesn't depend on it. Slider drags coalesce into one change at a
     * time, with the clock held while the track restarts.
     */
    private async applySpeed(): Promise<void> {
        if (this.speedApplying) return;
        this.speedApplying = true;
        const { clock, track, mods } = this.host;
        try {
            while (
                !this.host.released() &&
                Math.abs(clampReplaySpeed(this.overlay.speed.value) - this.speedApplied) > SPEED_EPSILON
            ) {
                const speed = clampReplaySpeed(this.overlay.speed.value);
                const hold = this.host.watching() && !clock.paused;
                if (hold) clock.pause();
                await track.setRate(replayTrackRate(playbackRate(mods), speed), preservesPitch(mods), audioPitch(mods));
                this.speedApplied = speed;
                if (hold && !this.host.released() && this.host.watching() && !this.paused) clock.resume();
            }
        } catch (error) {
            console.warn("[replay] playback speed change failed", error);
        } finally {
            this.speedApplying = false;
        }
    }
}
