import type { BeatState } from "@/app/MusicController";
import { pulseScale, tabIconHref, tabIconMayPulse } from "@/app/tabIconArt";
import type { ReadonlyBindable } from "@/core/Bindable";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import type { GameSettings } from "@/settings/Settings";

/**
 * Redraws a second (10 Hz). A timer, not the frame loop: the icon shows in
 * the tab strip, which matters most while the tab is hidden, and browsers
 * stop requestAnimationFrame in hidden tabs. Timers there slow to about
 * once a second, except in tabs playing audio (MDN, Page Visibility API),
 * which is the only time the icon pulses. A 350 ms dip gets 3–4 frames.
 */
const TICKS_PER_SECOND = 10;
const TICK_MS = MILLISECONDS_PER_SECOND / TICKS_PER_SECOND;

/** The page's SVG favicon link (index.html); browsers without SVG favicons use the PNG one beside it. */
export const TAB_ICON_SELECTOR = 'link[rel="icon"][type="image/svg+xml"]';

/** What the icon reads from the music: whether it plays, and where the beat is. */
export interface TabIconMusic {
    readonly isPlaying: boolean;
    beat(): BeatState;
}

/** The timer functions (a seam: tests drive the ticks by hand). */
export interface TabIconTimers {
    setInterval(handler: () => void, delayMs: number): ReturnType<typeof setInterval>;
    clearInterval(id: ReturnType<typeof setInterval>): void;
}

/**
 * Plays the favicon's beat pulse (tabIconArt.ts) on the page's SVG
 * `<link rel="icon">`: once every four beats while the song plays, audible,
 * with "Animated tab icon" on and motion not reduced. Gameplay borrows the
 * music's track, so `isPlaying` is false there and the icon rests.
 *
 * At rest the link points at its own file again (public/favicon.svg), and
 * nothing redraws until the music plays.
 */
export class TabIcon {
    private readonly restingHref: string;
    private timer: ReturnType<typeof setInterval> | null = null;
    private readonly unbinds: (() => void)[];

    constructor(
        private readonly link: Pick<HTMLLinkElement, "href">,
        private readonly music: TabIconMusic,
        private readonly settings: Pick<GameSettings, "animatedTabIcon" | "masterVolume" | "musicVolume">,
        private readonly reducedMotion: ReadonlyBindable<boolean>,
        private readonly timers: TabIconTimers = globalThis
    ) {
        this.restingHref = link.href;
        const update = (): void => this.update();
        this.unbinds = [
            settings.animatedTabIcon.bind(update),
            settings.masterVolume.bind(update),
            settings.musicVolume.bind(update),
            reducedMotion.bind(update, true),
        ];
    }

    /** Stop the timer, put the file's icon back and unsubscribe. */
    dispose(): void {
        for (const unbind of this.unbinds) unbind();
        this.stop();
    }

    private update(): void {
        const allowed = tabIconMayPulse({
            animated: this.settings.animatedTabIcon.value,
            reducedMotion: this.reducedMotion.value,
            musicVolume: this.settings.masterVolume.value * this.settings.musicVolume.value,
        });
        if (!allowed) this.stop();
        else this.timer ??= this.timers.setInterval(() => this.tick(), TICK_MS);
    }

    private tick(): void {
        const scale = this.music.isPlaying ? pulseScale(this.music.beat()) : 1;
        this.show(scale === 1 ? this.restingHref : tabIconHref(scale));
    }

    private stop(): void {
        if (this.timer !== null) this.timers.clearInterval(this.timer);
        this.timer = null;
        this.show(this.restingHref);
    }

    /** Write the link only when the picture changes: at rest, a tick writes nothing. */
    private show(href: string): void {
        if (this.link.href !== href) this.link.href = href;
    }
}
