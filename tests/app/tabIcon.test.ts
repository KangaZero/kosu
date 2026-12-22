import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BeatState } from "@/app/MusicController";
import { TabIcon, type TabIconMusic, type TabIconTimers } from "@/app/TabIcon";
import {
    BEATS_PER_PULSE,
    PULSE_DEPTH,
    PULSE_MS,
    pulseScale,
    tabIconHref,
    tabIconMayPulse,
    tabIconSvg,
} from "@/app/tabIconArt";
import { Bindable, BindableNumber } from "@/core/Bindable";

/** 120 BPM: a beat every 500 ms, so a group of four lasts 2 s. */
const BEAT_MS = 500;
const beatAt = (beatIndex: number, sinceBeatMs: number, beatLength = BEAT_MS): BeatState => ({
    beatLength,
    phase: sinceBeatMs / beatLength,
    beatIndex,
    kiai: false,
});
const MID_DIP_MS = PULSE_MS / 2;

describe("pulseScale: once every four beats", () => {
    it("dips on beat 0, not on beats 1–3, and again on beat 4", () => {
        expect(pulseScale(beatAt(0, MID_DIP_MS))).toBeCloseTo(1 - PULSE_DEPTH);
        for (const beat of [1, 2, 3]) expect(pulseScale(beatAt(beat, MID_DIP_MS))).toBe(1);
        expect(pulseScale(beatAt(BEATS_PER_PULSE, MID_DIP_MS))).toBeCloseTo(1 - PULSE_DEPTH);
    });

    it("rests once the dip is over, and starts each dip from full size", () => {
        expect(pulseScale(beatAt(0, 0))).toBe(1);
        expect(pulseScale(beatAt(0, PULSE_MS))).toBe(1);
        expect(pulseScale(beatAt(0, PULSE_MS / 4))).toBeGreaterThan(1 - PULSE_DEPTH);
        expect(pulseScale(beatAt(0, PULSE_MS / 4))).toBeLessThan(1);
    });

    it("keeps the bar's downbeats before the first timing point (negative beats)", () => {
        expect(pulseScale(beatAt(-BEATS_PER_PULSE, MID_DIP_MS))).toBeCloseTo(1 - PULSE_DEPTH);
        expect(pulseScale(beatAt(-1, MID_DIP_MS))).toBe(1);
    });

    it("stays still while the beat is unknown (online previews have no timing points)", () => {
        expect(pulseScale(beatAt(0, MID_DIP_MS, 0))).toBe(1);
    });

    it("spans the bar at a fast tempo too: a short beat still leaves beats 1–3 still", () => {
        const fastBeatMs = 150;
        // 350 ms reaches into beat 2 at 150 ms a beat: the dip runs over, but only from beat 0.
        expect(pulseScale(beatAt(2, 40, fastBeatMs))).toBeLessThan(1);
        expect(pulseScale(beatAt(3, 40, fastBeatMs))).toBe(1);
    });
});

describe("tabIconMayPulse", () => {
    const allowed = { animated: true, reducedMotion: false, musicVolume: 0.8 };
    it("needs the setting on, motion allowed and the music audible", () => {
        expect(tabIconMayPulse(allowed)).toBe(true);
        expect(tabIconMayPulse({ ...allowed, animated: false })).toBe(false);
        expect(tabIconMayPulse({ ...allowed, reducedMotion: true })).toBe(false);
        expect(tabIconMayPulse({ ...allowed, musicVolume: 0 })).toBe(false);
    });
});

describe("tabIconSvg", () => {
    it("is what public/favicon.svg holds (run `just favicon` after changing the icon or theme)", () => {
        expect(readFileSync("public/favicon.svg", "utf8").trim()).toBe(tabIconSvg(1));
    });

    it("draws the brand colours from the theme, and a tile background only for the home screen", () => {
        const favicon = tabIconSvg(1);
        expect(favicon).toContain('stop-color="#1db8c3"');
        expect(favicon).toContain('stop-color="#f570ae"');
        expect(favicon).not.toContain("<rect");
        expect(tabIconSvg(1, { tile: true })).toContain('<rect fill="#1e1e2e" height="100" width="100"/>');
    });
});

/** A hand-driven interval: `tick()` runs the handler, as one timer firing would. */
function fakeTimers(): TabIconTimers & { tick(): void; running: boolean } {
    let handler: (() => void) | null = null;
    const id = setTimeout(() => undefined, 0);
    clearTimeout(id);
    return {
        setInterval(next) {
            handler = next;
            return id;
        },
        clearInterval() {
            handler = null;
        },
        tick() {
            handler?.();
        },
        get running() {
            return handler !== null;
        },
    };
}

const FILE_HREF = "https://kangazero.github.io/kosu/favicon.svg";

function harness() {
    const link = { href: FILE_HREF };
    const music: TabIconMusic & { isPlaying: boolean; current: BeatState } = {
        isPlaying: true,
        current: beatAt(0, MID_DIP_MS),
        beat() {
            return this.current;
        },
    };
    const settings = {
        animatedTabIcon: new Bindable(true),
        masterVolume: new BindableNumber(1, 0, 1, 0.01),
        musicVolume: new BindableNumber(1, 0, 1, 0.01),
    };
    const reduced = new Bindable(false);
    const timers = fakeTimers();
    const icon = new TabIcon(link, music, settings, reduced, timers);
    return { link, music, settings, reduced, timers, icon };
}

describe("TabIcon", () => {
    it("shows the pulsed icon on the downbeat and the file's icon between pulses", () => {
        const { link, music, timers } = harness();
        timers.tick();
        expect(link.href).toBe(tabIconHref(1 - PULSE_DEPTH));
        music.current = beatAt(1, MID_DIP_MS);
        timers.tick();
        expect(link.href).toBe(FILE_HREF);
    });

    it("rests while the music is paused, or lent to gameplay (isPlaying false)", () => {
        const { link, music, timers } = harness();
        music.isPlaying = false;
        timers.tick();
        expect(link.href).toBe(FILE_HREF);
    });

    it("stops its timer and rests when muted, with reduced motion, or with the setting off", () => {
        for (const silence of [
            (rig: ReturnType<typeof harness>) => (rig.settings.masterVolume.value = 0),
            (rig: ReturnType<typeof harness>) => (rig.settings.musicVolume.value = 0),
            (rig: ReturnType<typeof harness>) => (rig.reduced.value = true),
            (rig: ReturnType<typeof harness>) => (rig.settings.animatedTabIcon.value = false),
        ]) {
            const rig = harness();
            rig.timers.tick();
            expect(rig.link.href).not.toBe(FILE_HREF);
            silence(rig);
            expect(rig.timers.running).toBe(false);
            expect(rig.link.href).toBe(FILE_HREF);
        }
    });

    it("starts again when the music is audible once more, and stops for good on dispose", () => {
        const rig = harness();
        rig.settings.masterVolume.value = 0;
        expect(rig.timers.running).toBe(false);
        rig.settings.masterVolume.value = 1;
        expect(rig.timers.running).toBe(true);
        rig.icon.dispose();
        expect(rig.timers.running).toBe(false);
        rig.settings.masterVolume.value = 0.5;
        expect(rig.timers.running).toBe(false);
        expect(rig.link.href).toBe(FILE_HREF);
    });
});
