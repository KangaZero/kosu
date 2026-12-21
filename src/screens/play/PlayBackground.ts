import { Container, Graphics } from "pixi.js";
import type { Game } from "@/app/Game";
import type { Storyboard } from "@/beatmap/storyboard";
import type { BeatmapData } from "@/beatmap/types";
import { Disposer } from "@/core/Signal";
import { BackgroundVideo } from "@/gameplay/BackgroundVideo";
import { StoryboardView } from "@/gameplay/StoryboardView";
import type { TimedSounds } from "@/gameplay/TimedSounds";
import { Colors } from "@/ui/theme";

/** What the background layers use of the game. */
export type PlayBackgroundHost = Pick<Game, "settings" | "library" | "audio" | "skins" | "background">;

type VideoEvent = NonNullable<BeatmapData["events"]["video"]>;

/** One frame of the background layers. */
export interface BackgroundFrame {
    /** Song time for the video. */
    readonly time: number;
    /** Song time for the storyboard (held at the moment of a fail). */
    readonly storyboardTime: number;
    /** The video plays on (while playing, and while the results fade in). */
    readonly videoRunning: boolean;
    /** Storyboard samples fire. */
    readonly playing: boolean;
    readonly rate: number;
    /** Schedules storyboard samples on the music, up to song time `until`. */
    readonly sounds: { readonly timed: TimedSounds; readonly until: number };
}

/** Where the video goes among the layers: above the black backing, below the storyboard. */
const VIDEO_LAYER_INDEX = 1;
const BACKING_COLOR = Colors.black;

/**
 * The play's background beyond the plain image, dimmed with it: a black
 * backing when the storyboard replaces the image, the video, and the
 * storyboard's back layers. Its front layers go above the playfield
 * (`storyboardFront`). Loads what the settings ask for and shows each
 * piece once it has loaded.
 */
export class PlayBackground {
    /** The storyboard's foreground layers, for the player to put above the playfield. */
    readonly storyboardFront: Container | null;
    private readonly layers = new Container();
    private readonly backing = new Graphics();
    private storyboard: StoryboardView | null;
    private storyboardLoad: Promise<void> | null = null;
    private storyboardLoaded = false;
    private video: BackgroundVideo | null = null;
    private videoReady = false;
    private shown = false;
    private released = false;
    private width = 0;
    private height = 0;
    private readonly disposer = new Disposer();

    constructor(
        private readonly host: PlayBackgroundHost,
        private readonly setKey: string,
        private readonly data: BeatmapData,
        storyboard: Storyboard | null
    ) {
        this.backing.visible = false;
        this.layers.addChild(this.backing);
        if (storyboard?.sprites.length || storyboard?.samples.length) {
            const view = new StoryboardView(storyboard, data.general.widescreenStoryboard);
            view.setMaskingBorder(host.skins.current.value?.texture("masking-border")?.texture ?? null);
            this.layers.addChild(view.back);
            this.storyboard = view;
            this.storyboardFront = view.front;
        } else {
            this.storyboard = null;
            this.storyboardFront = null;
        }
        const settings = host.settings;
        this.disposer.add(
            settings.storyboard.bind((enabled) => {
                if (enabled && this.storyboard && !this.storyboardLoad) this.storyboardLoad = this.loadStoryboard();
                this.updateVisibility();
            }, true)
        );
        this.disposer.add(
            settings.backgroundVideo.bind((enabled) => {
                const video = data.events.video;
                if (enabled && video && !this.video) void this.loadVideo(video);
                this.updateVisibility();
            }, true)
        );
    }

    /** Ready to show: storyboard images (when shown) are decoded. The loader waits on this. */
    get ready(): boolean {
        return !this.host.settings.storyboard.value || !this.storyboard || this.storyboardLoaded;
    }

    /** Gameplay is on screen: the game's background shows these layers from now on. */
    show(): void {
        this.shown = true;
        this.updateVisibility();
    }

    layout(width: number, height: number): void {
        this.width = width;
        this.height = height;
        this.video?.cover(width, height);
        this.storyboard?.layout(width, height);
        this.backing.clear().rect(0, 0, width, height).fill(BACKING_COLOR);
    }

    update(frame: BackgroundFrame): void {
        this.video?.sync(frame.time, frame.videoRunning, frame.rate);
        this.storyboard?.update(frame.storyboardTime, frame.playing, this.host.audio, frame.sounds);
    }

    /** The storyboard switches to its fail layer. */
    fail(): void {
        this.storyboard?.setFailed(true);
    }

    /** Hand the game's background back and free the video and storyboard. Idempotent. */
    release(): void {
        if (this.released) return;
        this.released = true;
        this.disposer.dispose();
        if (this.shown) this.host.background.setCustom(null);
        this.video?.dispose();
        this.video = null;
        this.storyboard?.destroy();
        this.storyboard = null;
    }

    private async loadStoryboard(): Promise<void> {
        const storyboard = this.storyboard;
        if (!storyboard) return;
        try {
            const archive = await this.host.library.openArchive(this.setKey);
            if (this.released) return;
            await storyboard.load(archive, this.host.audio);
        } catch (error) {
            console.warn("storyboard failed to load", error);
        }
        if (this.released) return;
        this.storyboardLoaded = true;
        this.updateVisibility();
    }

    private async loadVideo(event: VideoEvent): Promise<void> {
        const video = new BackgroundVideo(event.offset);
        this.video = video;
        try {
            const archive = await this.host.library.openArchive(this.setKey);
            if (!(await video.load(archive, event.filename)) || this.released) return;
            video.cover(this.width, this.height);
            this.videoReady = true;
            this.layers.addChildAt(video.sprite, VIDEO_LAYER_INDEX);
            this.updateVisibility();
        } catch (error) {
            console.warn("background video failed", error);
        }
    }

    /** Which pieces show, from the settings and what has loaded. */
    private updateVisibility(): void {
        if (this.released) return;
        const settings = this.host.settings;
        const showVideo = !!this.video && this.videoReady && settings.backgroundVideo.value;
        if (this.video) this.video.sprite.renderable = showVideo;
        const storyboard = this.storyboard;
        const showStoryboard = !!storyboard && this.storyboardLoaded && settings.storyboard.value;
        if (storyboard) storyboard.back.visible = storyboard.front.visible = showStoryboard;
        // osu! hides the plain background when the storyboard draws that image
        // itself, and shows black (not our default art) when the map has none.
        const backgroundFile = this.data.events.backgroundFile;
        this.backing.visible =
            showStoryboard && !showVideo && (!backgroundFile || storyboard.usesImage(backgroundFile));
        // Prepared behind the loader: these appear once gameplay is shown.
        if (this.shown) this.host.background.setCustom(showVideo || showStoryboard ? this.layers : null);
    }
}
