import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, describe, expect, it } from "vitest";
import type { SampleBank } from "@/audio/SampleBank";
import { parseOsu } from "@/beatmap/parser";
import { buildPlayableBeatmap } from "@/beatmap/processing";
import type { PlayableSlider, SampleSet } from "@/beatmap/types";
import { elementAt } from "@/core/typeHelpers";
import { HitsoundPlayer, spinnerSpinRate } from "@/gameplay/HitsoundPlayer";
import { NO_MODS } from "@/gameplay/mods";
import type { LegacySkin } from "@/skin/LegacySkin";

const FIXDIR = join(__dirname, "..", "fixtures", "map1");
const osuFile = readdirSync(FIXDIR).find((f) => f.endsWith(".osu"))!;
const data = parseOsu(readFileSync(join(FIXDIR, osuFile), "utf8"));

interface Call {
    fn: string;
    args: unknown[];
}

/** Records what the player asks the sample bank to do. */
function fakeBank() {
    const calls: Call[] = [];
    const loops: { name: string; stopped: boolean; volume: number; rate: number }[] = [];
    const loop = (name: string, volume: number) => {
        const l = { name, stopped: false, volume, rate: 1 };
        loops.push(l);
        return {
            setVolume: (v: number) => (l.volume = v),
            setRate: (r: number) => (l.rate = r),
            stop: () => (l.stopped = true),
        };
    };
    const bank = {
        play: (...args: unknown[]) => calls.push({ fn: "play", args }),
        playBuffer: (...args: unknown[]) => calls.push({ fn: "playBuffer", args }),
        startLoop: loop,
        startLoopBuffer: (buf: { name: string } | null, volume: number) =>
            loop(buf ? `buffer:${buf.name}` : "silent", volume),
    };
    return { bank: bank as unknown as SampleBank, calls, loops };
}

/** A beatmap skin with the given sample overrides (null = silenced). */
function fakeSkin(samples: Record<string, { name: string } | null>) {
    return {
        sample: (name: string, index = 1) => samples[index > 1 ? `${name}${index}` : name],
        file: (f: string) => samples[f],
    } as unknown as LegacySkin;
}

describe("HitsoundPlayer", () => {
    const beatmap = buildPlayableBeatmap(data, NO_MODS);
    const setName = (n: number) => (n === 2 ? "soft" : n === 3 ? "drum" : "normal");

    it("inherits the timing point sample set and volume when the object says 0", () => {
        const { bank, calls } = fakeBank();
        const player = new HitsoundPlayer(bank, beatmap, null, null);
        const circle = beatmap.hitObjects.find((h) => h.kind === "circle" && h.hitSample.normalSet === 0)!;
        player.hit(circle);
        const cp = beatmap.controlPoints.at(circle.time);
        const [name, volume] = elementAt(calls, 0).args as [string, number];
        expect(name).toBe(`${setName(cp.sampleSet)}-hitnormal`);
        expect(volume).toBeCloseTo((circle.hitSample.volume || cp.volume) / 100);
        expect(calls).toHaveLength(1 + [2, 4, 8].filter((b) => circle.hitSound & b).length);
    });

    it("plays the map's own sample for a custom index, and silence for a blank file", () => {
        const circle = { ...beatmap.hitObjects.find((h) => h.kind === "circle")!, hitSound: 8 };
        const cp = beatmap.controlPoints.at(circle.time);
        const set = setName(circle.hitSample.normalSet || cp.sampleSet);
        const add = setName(circle.hitSample.additionSet || circle.hitSample.normalSet || cp.sampleSet);
        const withIndex = { ...circle, hitSample: { ...circle.hitSample, index: 2 } };
        const { bank, calls } = fakeBank();
        const player = new HitsoundPlayer(
            bank,
            beatmap,
            fakeSkin({ [`${set}-hitnormal2`]: { name: "mine" }, [`${add}-hitclap2`]: null }),
            null
        );
        player.hit(withIndex);
        expect(calls).toEqual([{ fn: "playBuffer", args: [{ name: "mine" }, expect.any(Number), expect.anything()] }]);
    });

    it("ignores the map's samples at index 0 or when beatmap hitsounds are off", () => {
        // The fixture's timing points all use custom index 1: reset them to 0 (the skin's samples).
        const timingPoints = data.timingPoints.map((timingPoint) => ({ ...timingPoint, sampleIndex: 0 }));
        const defaultIndexBeatmap = buildPlayableBeatmap({ ...data, timingPoints }, NO_MODS);
        const circle = defaultIndexBeatmap.hitObjects.find((hitObject) => hitObject.kind === "circle");
        assert.isDefined(circle, "the fixture has a circle");
        const controlPoint = defaultIndexBeatmap.controlPoints.at(circle.time);
        const sampleSet = setName(circle.hitSample.normalSet || controlPoint.sampleSet);
        const skin = fakeSkin({
            [`${sampleSet}-hitnormal`]: { name: "mine" },
            [`${sampleSet}-hitnormal2`]: { name: "mine2" },
        });
        const { bank, calls } = fakeBank();
        const player = new HitsoundPlayer(bank, defaultIndexBeatmap, skin, null);
        player.hit({ ...circle, hitSample: { ...circle.hitSample, index: 0 } });
        expect(calls.at(0)?.fn).toBe("play");
        calls.length = 0;
        player.useBeatmapSamples = false;
        player.hit({ ...circle, hitSample: { ...circle.hitSample, index: 2 } });
        expect(calls.at(0)?.fn).toBe("play");
    });

    it("layers hit sounds like osu!: normal from the normal set, additions from the addition set", () => {
        const WHISTLE = 2;
        const CLAP = 8;
        const SOFT: SampleSet = 2;
        const DRUM: SampleSet = 3;
        const circle = beatmap.hitObjects.find((hitObject) => hitObject.kind === "circle");
        assert.isDefined(circle, "the fixture has a circle");
        const { bank, calls } = fakeBank();
        const player = new HitsoundPlayer(bank, beatmap, null, null);
        player.hit({
            ...circle,
            hitSound: WHISTLE | CLAP,
            hitSample: { ...circle.hitSample, normalSet: SOFT, additionSet: DRUM, filename: "" },
        });
        expect(calls.map((call) => call.args[0])).toEqual(["soft-hitnormal", "drum-hitwhistle", "drum-hitclap"]);
    });

    it("silences only the layered hitnormal when the skin says LayeredHitSounds: 0 (lazer's LegacySkinTransformer)", () => {
        const NORMAL = 1;
        const CLAP = 8;
        const circle = beatmap.hitObjects.find((hitObject) => hitObject.kind === "circle");
        assert.isDefined(circle, "the fixture has a circle");
        const defaultIndex = { ...circle.hitSample, index: 0, filename: "" };
        const unlayeredSkin = { ...fakeSkin({}), config: { layeredHitSounds: false } } as unknown as LegacySkin;
        const played = (hitSound: number, skin: LegacySkin | null) => {
            const { bank, calls } = fakeBank();
            new HitsoundPlayer(bank, beatmap, null, skin).hit({ ...circle, hitSound, hitSample: defaultIndex });
            return calls.map((call) => String(call.args[0]).split("-")[1]);
        };
        // Additions without the Normal flag: osu! adds a layered hitnormal, which this skin drops.
        expect(played(CLAP, unlayeredSkin)).toEqual(["hitclap"]);
        expect(played(CLAP, null)).toEqual(["hitnormal", "hitclap"]);
        // A hitnormal the map asks for (Normal flag), or the only sound (no flags), isn't layered.
        expect(played(NORMAL | CLAP, unlayeredSkin)).toEqual(["hitnormal", "hitclap"]);
        expect(played(0, unlayeredSkin)).toEqual(["hitnormal"]);
    });

    it("still plays a beatmap's own hitnormal under LayeredHitSounds: 0", () => {
        const CLAP = 8;
        const CUSTOM_INDEX = 2;
        const circle = beatmap.hitObjects.find((hitObject) => hitObject.kind === "circle");
        assert.isDefined(circle, "the fixture has a circle");
        const set = setName(circle.hitSample.normalSet || beatmap.controlPoints.at(circle.time).sampleSet);
        const mapSkin = fakeSkin({ [`${set}-hitnormal${CUSTOM_INDEX}`]: { name: "map" } });
        const unlayeredSkin = { ...fakeSkin({}), config: { layeredHitSounds: false } } as unknown as LegacySkin;
        const { bank, calls } = fakeBank();
        new HitsoundPlayer(bank, beatmap, mapSkin, unlayeredSkin).hit({
            ...circle,
            hitSound: CLAP,
            hitSample: { ...circle.hitSample, index: CUSTOM_INDEX, filename: "" },
        });
        expect(calls.at(0)).toEqual({
            fn: "playBuffer",
            args: [{ name: "map" }, expect.any(Number), expect.anything()],
        });
    });

    it("plays spinnerbonus-max past the bonus limit, falling back to spinnerbonus (lazer's SpinnerBonusMaxSampleInfo)", () => {
        const spinner = beatmap.hitObjects.find((hitObject) => hitObject.kind === "spinner");
        assert.isDefined(spinner, "the fixture has a spinner");
        const atDefaultIndex = { ...spinner, hitSample: { ...spinner.hitSample, index: 0 } };
        const bonusSound = (skin: LegacySkin | null, max: boolean) => {
            const { bank, calls } = fakeBank();
            new HitsoundPlayer(bank, beatmap, null, skin).spinnerBonus(atDefaultIndex, max);
            const [first] = calls;
            return first?.fn === "playBuffer" ? (first.args[0] as { name: string }).name : String(first?.args[0]);
        };
        const both = fakeSkin({ "spinnerbonus-max": { name: "max" }, spinnerbonus: { name: "plain" } });
        expect(bonusSound(both, true)).toBe("max");
        expect(bonusSound(both, false)).toBe("plain");
        expect(bonusSound(fakeSkin({ spinnerbonus: { name: "plain" } }), true)).toBe("plain");
        // No skin sound: kosu's own spinnerbonus (it has no max variant).
        expect(bonusSound(null, true)).toMatch(/-spinnerbonus$/);
    });

    it("pans by horizontal position", () => {
        const { bank, calls } = fakeBank();
        const player = new HitsoundPlayer(bank, beatmap, null, null);
        const firstObject = elementAt(beatmap.hitObjects, 0);
        const left = { ...firstObject, x: 0 };
        const right = { ...firstObject, x: 512 };
        player.hit(left);
        const first = calls.length;
        player.hit(right);
        expect((elementAt(calls, 0).args[2] as { pan: number }).pan).toBeCloseTo(-0.4);
        expect((elementAt(calls, first).args[2] as { pan: number }).pan).toBeCloseTo(0.4);
    });

    it("starts one slide loop per slider and stops it", () => {
        const { bank, loops } = fakeBank();
        const player = new HitsoundPlayer(bank, beatmap, null, null);
        const slider = beatmap.hitObjects.find((h) => h.kind === "slider") as PlayableSlider;
        player.setSliding(slider, true);
        player.setSliding(slider, true);
        expect(loops.filter((l) => l.name.endsWith("sliderslide"))).toHaveLength(1);
        player.setSliding(slider, false);
        expect(loops.every((l) => l.stopped)).toBe(true);
    });

    it("stopAll silences every loop", () => {
        const { bank, loops } = fakeBank();
        const player = new HitsoundPlayer(bank, beatmap, null, null);
        const sliders = beatmap.hitObjects.filter((h) => h.kind === "slider").slice(0, 3) as PlayableSlider[];
        for (const s of sliders) player.setSliding(s, true);
        player.setSpinning(elementAt(beatmap.hitObjects, 0), true, 0.5);
        player.stopAll();
        expect(loops.length).toBeGreaterThan(0);
        expect(loops.every((l) => l.stopped)).toBe(true);
    });

    it("raises the spinnerspin pitch with spin progress (SpinnerFrequencyModulate)", () => {
        const { bank, loops } = fakeBank();
        const player = new HitsoundPlayer(bank, beatmap, null, null);
        const hitObject = elementAt(beatmap.hitObjects, 0);
        player.setSpinning(hitObject, true, 0);
        expect(elementAt(loops, 0).rate).toBeCloseTo(20_000 / 44_100);
        player.setSpinning(hitObject, true, 0.5);
        expect(elementAt(loops, 0).rate).toBeCloseTo(40_000 / 44_100);
        player.setSpinning(hitObject, true, 1);
        expect(elementAt(loops, 0).rate).toBeCloseTo(60_000 / 44_100);
        player.spinnerFrequencyModulate = false;
        player.setSpinning(hitObject, true, 0.7);
        expect(elementAt(loops, 0).rate).toBe(1);
        expect(loops).toHaveLength(1);
    });
});

describe("spinnerSpinRate", () => {
    it("follows stable's 20 kHz + 40 kHz × progress, capped at 100 kHz", () => {
        expect(spinnerSpinRate(0, true)).toBeCloseTo(0.4535, 3);
        expect(spinnerSpinRate(1.5, true)).toBeCloseTo(80_000 / 44_100);
        expect(spinnerSpinRate(2, true)).toBeCloseTo(100_000 / 44_100);
        expect(spinnerSpinRate(5, true)).toBeCloseTo(100_000 / 44_100);
        expect(spinnerSpinRate(-1, true)).toBeCloseTo(20_000 / 44_100);
        expect(spinnerSpinRate(0.3, false)).toBe(1);
    });
});
