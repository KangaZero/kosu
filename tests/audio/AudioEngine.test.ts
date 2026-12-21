import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { AudioEngine } from "@/audio/AudioEngine";
import { PreviewPlayer } from "@/audio/PreviewPlayer";
import { LATER_UI_SAMPLES, UI_SAMPLES, UISounds } from "@/audio/UISounds";
import { elementAt } from "@/core/typeHelpers";
import {
    type ContextStub,
    createFakeAudioElement,
    FakeAudioElement,
    makeContext,
    makeEngine,
    NodeStub,
    stretchModuleStub,
    tick,
} from "./stubs";

describe("AudioEngine", () => {
    it("routes music through the analyser (before its volume) and both buses into master", () => {
        const { engine, ctx } = makeEngine();
        const music = engine.musicBus as unknown as { connections: unknown[] };
        expect(music.connections).toContain(engine.musicVolume);
        expect(music.connections).toContain(engine.analyser);
        expect((engine.musicVolume as unknown as { connections: unknown[] }).connections).toContain(engine.master);
        expect((engine.effectsBus as unknown as { connections: unknown[] }).connections).toContain(engine.master);
        expect((engine.master as unknown as { connections: unknown[] }).connections).toContain(ctx.destination);
    });

    it("clamps and applies volumes", () => {
        const { engine } = makeEngine();
        engine.setVolumes({ master: 1.5, music: -1, effects: 0.25 });
        expect(engine.getVolumes()).toEqual({ master: 1, music: 0, effects: 0.25 });
        expect(engine.master.gain.value).toBe(1);
        expect(engine.musicVolume.gain.value).toBe(0);
        expect(engine.effectsBus.gain.value).toBe(0.25);
        engine.setVolumes({ music: Number.NaN });
        expect(engine.getVolumes().music).toBe(0);
    });

    it("computes band levels allocation-free", () => {
        const { engine } = makeEngine();
        const data = (engine.analyser as unknown as { data: Uint8Array }).data;
        data.fill(0);
        data.fill(255, 0, 11); // bass bins only (48 kHz / 2048 ≈ 23 Hz per bin, 20–250 Hz)
        const a = engine.getLevels();
        expect(a.bass).toBeGreaterThan(0.9);
        expect(a.treble).toBe(0);
        const b = engine.getLevels();
        expect(b).toBe(a); // same object reused
        for (const v of [b.bass, b.mid, b.treble, b.overall]) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
        }
    });

    it("reports output latency with sane clamping", () => {
        expect(makeEngine({ outputLatency: 0.02, baseLatency: 0.005 }).engine.outputLatencyMs).toBeCloseTo(25, 6);
        expect(makeEngine({ outputLatency: 5 }).engine.outputLatencyMs).toBe(0);
        expect(makeEngine({}).engine.outputLatencyMs).toBe(0);
    });

    it("unlock resumes a suspended context once", async () => {
        const { engine, ctx } = makeEngine({ state: "suspended" });
        expect(engine.unlocked).toBe(false);
        const p1 = engine.unlock();
        const p2 = engine.unlock();
        expect(p1).toBe(p2);
        await p1;
        expect(engine.unlocked).toBe(true);
        expect(ctx.resumed).toBe(1);
        await engine.unlock();
        expect(ctx.resumed).toBe(1);
    });
});

describe("AudioEngine context creation", () => {
    afterEach(() => vi.unstubAllGlobals());

    function stubContext(): ContextStub[] {
        const made: ContextStub[] = [];
        // A function declaration, not an arrow: AudioEngine calls `new AudioContext()`.
        function AudioContextStub(): ContextStub {
            const ctx = makeContext({ state: "suspended" });
            made.push(ctx);
            return ctx;
        }
        vi.stubGlobal("AudioContext", AudioContextStub);
        return made;
    }

    it("opens the audio output on first use, not when constructed", () => {
        const made = stubContext();
        const engine = new AudioEngine();
        expect(made).toHaveLength(0);
        expect(engine.started).toBe(false);
        expect(engine.unlocked).toBe(false);
        // Volumes and the visualiser work before it exists.
        engine.setVolumes({ master: 0.5, effects: 0.25 });
        expect(engine.getLevels().overall).toBe(0);
        const fft = new Uint8Array(8).fill(9);
        engine.getFrequencyData(fft);
        expect([...fft]).toEqual(new Array(8).fill(0));
        expect(made).toHaveLength(0);
        engine.start();
        engine.start();
        expect(made).toHaveLength(1);
        expect(engine.context).toBe(made[0]);
        // Volumes set earlier apply to the new graph.
        expect(engine.master.gain.value).toBe(0.5);
        expect(engine.effectsBus.gain.value).toBe(0.25);
        expect(engine.musicVolume.gain.value).toBe(1);
    });

    it("creates the context when something needs it (an unlock in a gesture)", async () => {
        const made = stubContext();
        const engine = new AudioEngine();
        await engine.unlock();
        expect(made).toHaveLength(1);
        expect(elementAt(made, 0).resumed).toBe(1);
        expect(engine.unlocked).toBe(true);
    });
});

describe("PreviewPlayer", () => {
    function makePlayer() {
        const { engine } = makeEngine();
        const player = new PreviewPlayer(engine);
        player.createElement = createFakeAudioElement;
        return player;
    }

    it("routes CORS-enabled clips through the music bus", async () => {
        FakeAudioElement.created = [];
        FakeAudioElement.corsBlocked = false;
        const player = makePlayer();
        await player.play("https://cdn.example/preview/1.mp3", { fadeInMs: 0 });
        expect(player.playing).toBe(true);
        expect(FakeAudioElement.created.length).toBe(1);
        const element = elementAt(FakeAudioElement.created, 0);
        expect(element.crossOrigin).toBe("anonymous");
        player.stop(0);
        expect(player.playing).toBe(false);
        await tick(50);
        expect(element.paused).toBe(true);
        expect(element.removed).toBe(true);
    });

    it("retries unrouted when the host has no CORS headers", async () => {
        FakeAudioElement.created = [];
        FakeAudioElement.corsBlocked = true;
        const player = makePlayer();
        await player.play("https://b.example/preview/1.mp3", { fadeInMs: 0 });
        expect(FakeAudioElement.created.length).toBe(2);
        const retry = elementAt(FakeAudioElement.created, 1);
        expect(retry.crossOrigin).toBeNull();
        expect(player.playing).toBe(true);
        expect(retry.volume).toBeGreaterThan(0);
        player.dispose();
        expect(retry.paused).toBe(true);
        FakeAudioElement.corsBlocked = false;
    });

    it("plays a Blob from an object URL of its own, from startMs, and revokes the URL with the clip", async () => {
        FakeAudioElement.created = [];
        const revoke = vi.spyOn(URL, "revokeObjectURL");
        const player = makePlayer();
        await player.play(new Blob([new Uint8Array([1, 2, 3])], { type: "audio/mpeg" }), {
            fadeInMs: 0,
            startMs: 1500,
        });
        const element = elementAt(FakeAudioElement.created, 0);
        const objectUrl = element.src;
        expect(objectUrl).toMatch(/^blob:/);
        expect(element.currentTime).toBe(1.5);
        expect(player.playing).toBe(true);
        player.stop(0);
        await tick(50);
        expect(revoke).toHaveBeenCalledWith(objectUrl);
        revoke.mockRestore();
    });

    it("plays a clip at its rate, which loading the source would otherwise reset", async () => {
        FakeAudioElement.created = [];
        const nightcore = { rate: 1.5, pitch: 1.5 };
        const doubleTime = { rate: 1.5, pitch: 1 };
        const player = makePlayer();
        await player.play("a.mp3", { fadeInMs: 0, musicRate: nightcore });
        const element = elementAt(FakeAudioElement.created, 0);
        expect(element.playbackRate).toBe(nightcore.rate);
        expect(element.preservesPitch).toBe(false);

        player.setRate(doubleTime);
        expect(element.playbackRate).toBe(doubleTime.rate);
        expect(element.preservesPitch).toBe(true);
        player.dispose();
    });

    it("plays rates whose pitch follows the speed or is kept, and no other pitch", () => {
        const player = makePlayer();
        expect(player.canPlayAt({ rate: 1.5, pitch: 1.5 })).toBe(true);
        expect(player.canPlayAt({ rate: 0.75, pitch: 1 })).toBe(true);
        expect(player.canPlayAt({ rate: 1.2, pitch: 1.5 })).toBe(false);
    });

    it("a new clip replaces the old one and ended fires once", async () => {
        FakeAudioElement.created = [];
        const player = makePlayer();
        let ended = 0;
        player.ended.add(() => ended++);
        await player.play("a.mp3", { fadeInMs: 0 });
        await player.play("b.mp3", { fadeInMs: 0 });
        await tick(300);
        expect(elementAt(FakeAudioElement.created, 0).paused).toBe(true);
        expect(player.url).toBe("b.mp3");
        elementAt(FakeAudioElement.created, 1).emit("ended");
        expect(ended).toBe(1);
        expect(player.url).toBeNull();
    });
});

describe("PreviewPlayer through the live time-stretch", () => {
    /** The stub worklet's latency (s), and what that puts the heard position behind a 1.5x element (ms). */
    const LATENCY_SECONDS = 0.12;
    const LAG_AT_ONE_AND_A_HALF_MS = 180;
    const DOUBLE_TIME = { rate: 1.5, pitch: 1 };
    const NIGHTCORE = { rate: 1.5, pitch: 1.5 };
    const CUSTOM_SPEED_NIGHTCORE = { rate: 1.2, pitch: 1.5 };
    /** DT's resampled clip is a fifth (log2 1.5 octaves) high; NC at 1.2x is a major third low of NC's pitch. */
    const DOUBLE_TIME_SEMITONES = -12 * Math.log2(1.5);
    const CUSTOM_SPEED_NIGHTCORE_SEMITONES = 12 * Math.log2(1.5 / 1.2);
    const ELEMENT_AT_SECONDS = 10;
    const originalLoader = PreviewPlayer.loadStretch;
    let stretchModule = stretchModuleStub(LATENCY_SECONDS);

    beforeEach(() => {
        FakeAudioElement.created = [];
        stretchModule = stretchModuleStub(LATENCY_SECONDS);
        PreviewPlayer.loadStretch = stretchModule.load;
        // The worklet's availability check; the stub module never constructs one.
        vi.stubGlobal("AudioWorkletNode", class {});
    });
    afterEach(() => {
        PreviewPlayer.loadStretch = originalLoader;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    /** A player whose live stretch is ready, and a spy that sees each clip's element source. */
    async function readyPlayer(): Promise<{
        player: PreviewPlayer;
        engine: ReturnType<typeof makeEngine>["engine"];
        makeSource: Mock<() => NodeStub>;
    }> {
        const { engine, ctx: context } = makeEngine();
        const player = new PreviewPlayer(engine);
        player.createElement = createFakeAudioElement;
        const makeSource = vi.spyOn(context, "createMediaElementSource");
        player.prepareRate(DOUBLE_TIME);
        await vi.waitFor(() => expect(player.canPlayAt(CUSTOM_SPEED_NIGHTCORE)).toBe(true));
        return { player, engine, makeSource };
    }

    /** Where the first clip's gain sends its sound. */
    function clipOutput(makeSource: Mock<() => NodeStub>): unknown {
        const gain = makeSource.mock.results[0]?.value.connections[0];
        return gain instanceof NodeStub ? gain.connections[0] : undefined;
    }

    it("plays DT resampled through the stretch, transposed back down to the song's pitch", async () => {
        const { player, engine, makeSource } = await readyPlayer();
        await player.play("song.mp3", { fadeInMs: 0, musicRate: DOUBLE_TIME });
        const element = elementAt(FakeAudioElement.created, 0);
        const node = elementAt(stretchModule.created, 0);
        expect(element.playbackRate).toBe(DOUBLE_TIME.rate);
        expect(element.preservesPitch).toBe(false);
        expect(clipOutput(makeSource)).toBe(node);
        expect(node.connections).toEqual([engine.musicBus]);
        expect(node.segments.at(-1)?.semitones).toBeCloseTo(DOUBLE_TIME_SEMITONES);
    });

    it("reports the position heard: the element's, less the stretch's latency covered at the clip's speed", async () => {
        const { player } = await readyPlayer();
        await player.play("song.mp3", { fadeInMs: 0, musicRate: DOUBLE_TIME });
        elementAt(FakeAudioElement.created, 0).currentTime = ELEMENT_AT_SECONDS;
        expect(player.outputLagMs).toBeCloseTo(LATENCY_SECONDS * 1000);
        expect(player.currentTime).toBeCloseTo(ELEMENT_AT_SECONDS * 1000 - LAG_AT_ONE_AND_A_HALF_MS);
    });

    it("plays NC straight to the bus: the resample already gives its pitch, with no latency", async () => {
        const { player, engine, makeSource } = await readyPlayer();
        await player.play("song.mp3", { fadeInMs: 0, musicRate: NIGHTCORE });
        expect(clipOutput(makeSource)).toBe(engine.musicBus);
        expect(player.outputLagMs).toBe(0);
    });

    it("streams a custom-speed Nightcore at NC's pitch once the stretch is ready", async () => {
        const { player } = await readyPlayer();
        await player.play("song.mp3", { fadeInMs: 0, musicRate: CUSTOM_SPEED_NIGHTCORE });
        expect(elementAt(stretchModule.created, 0).segments.at(-1)?.semitones).toBeCloseTo(
            CUSTOM_SPEED_NIGHTCORE_SEMITONES
        );
    });

    it("frees the stretch for a rate that doesn't need it, keeping a clip still on it playing", async () => {
        const { player, engine, makeSource } = await readyPlayer();
        await player.play("song.mp3", { fadeInMs: 0, musicRate: DOUBLE_TIME });
        player.prepareRate(NIGHTCORE);
        expect(elementAt(stretchModule.created, 0).released).toBe(true);
        // On the bus now, its pitch kept by the browser's own time-stretch.
        expect(clipOutput(makeSource)).toBe(engine.musicBus);
        expect(elementAt(FakeAudioElement.created, 0).preservesPitch).toBe(true);
        expect(player.outputLagMs).toBe(0);
        expect(player.canPlayAt(CUSTOM_SPEED_NIGHTCORE)).toBe(false);
    });

    it("keeps the pitch with the browser's own time-stretch where there is no AudioWorklet", async () => {
        vi.unstubAllGlobals();
        const { engine } = makeEngine();
        const player = new PreviewPlayer(engine);
        player.createElement = createFakeAudioElement;
        player.prepareRate(DOUBLE_TIME);
        await player.play("song.mp3", { fadeInMs: 0, musicRate: DOUBLE_TIME });
        expect(stretchModule.created).toHaveLength(0);
        expect(elementAt(FakeAudioElement.created, 0).preservesPitch).toBe(true);
        expect(player.canPlayAt(CUSTOM_SPEED_NIGHTCORE)).toBe(false);
    });
});

describe("UISounds", () => {
    it("is silent and safe when the context is not running or disabled", () => {
        const { engine } = makeEngine({ state: "suspended" });
        const ui = new UISounds(engine, () => Promise.reject(new Error("this test never loads samples")));
        expect(() => {
            ui.hover();
            ui.click();
            ui.select();
            ui.back();
            ui.notify();
            ui.error();
        }).not.toThrow();
        ui.enabled = false;
        expect(() => ui.toggleOn()).not.toThrow();
    });

    it("loads the menus' sounds first and the rest later, each once", async () => {
        const { engine, ctx } = makeEngine();
        // UISounds decodes with the promise form.
        (ctx as unknown as { decodeAudioData: () => Promise<unknown> }).decodeAudioData = async () => ({});
        const fetched: string[] = [];
        const ui = new UISounds(engine, async (url) => {
            fetched.push(url);
            return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) } as Response;
        });
        await ui.load("x/", (name) => !LATER_UI_SAMPLES.test(name));
        expect(fetched.length).toBeGreaterThan(0);
        expect(fetched.some((u) => /Results|Gameplay/.test(u))).toBe(false);
        const first = fetched.length;
        await ui.load("x/");
        expect(fetched.length).toBe(UI_SAMPLES.length);
        expect(fetched.slice(first).every((u) => /^x\/(Results|Gameplay)\//.test(u))).toBe(true);
    });
});
