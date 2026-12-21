import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicController, previewPointMs } from "@/app/MusicController";
import { MusicTrack } from "@/audio/MusicTrack";
import type { MusicRate } from "@/audio/musicRate";
import { PreviewPlayer } from "@/audio/PreviewPlayer";
import { BeatmapLibrary, type LibrarySet } from "@/beatmap/Library";
import { elementAt } from "@/core/typeHelpers";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import { createMemoryAppDatabase } from "@/storage/idb";
import type { LegacyData } from "@/storage/legacy";
import {
    type BufferStub,
    type ContextStub,
    type ContextStubOptions,
    createFakeAudioElement,
    FakeAudioElement,
    lastSource,
    makeEngine,
    stretchModuleStub,
} from "../audio/stubs";

/** The fixture with an .ogg song: the stub context then decodes it once (no mp3 decoder-delay probe). */
const FIXTURE_OSU = readFileSync(
    join(__dirname, "../fixtures/map1", "CHiCO with HoneyWorks - Gamushara (TV size) (sanairrt) [Erisu's Normal].osu"),
    "utf8"
).replace(/^AudioFilename:.*$/m, "AudioFilename: audio.ogg");
/** The fixture's PreviewTime. */
const PREVIEW_TIME_MS = 56_222;
/** Where the stream has got to when the decode finishes. */
const STREAMED_TO_MS = 56_722;
/** A seek target inside the song. */
const SEEK_TO_MS = 30_000;
/** The stub song's length (s), and a PreviewTime past its end (ms). */
const SONG_SECONDS = 90;
const PAST_THE_END_MS = 120_000;
/** Rate mods: NC (pitch follows the speed), DT (pitch kept), and NC at a custom speed (keeps NC's pitch). */
const NIGHTCORE: MusicRate = { rate: 1.5, pitch: 1.5 };
const DOUBLE_TIME: MusicRate = { rate: 1.5, pitch: 1 };
const CUSTOM_SPEED_NIGHTCORE: MusicRate = { rate: 1.2, pitch: 1.5 };
/** The stub live time-stretch's latency (s). */
const STRETCH_LATENCY_SECONDS = 0.12;
const originalStretchLoader = PreviewPlayer.loadStretch;
const SONG_SIZE = 4096;

const noLegacyData = async (): Promise<LegacyData> => ({
    ok: true,
    liked: [],
    knownVideos: [],
    history: [],
    beatmapFileNames: [],
    readBeatmapFile: async () => null,
});

/** Holds the stub context's decodes until `release`, so a test decides when the decode finishes. */
function holdDecodes(context: ContextStub): { release: () => void } {
    const decode = context.decodeAudioData.bind(context);
    const held: (() => void)[] = [];
    context.decodeAudioData = (
        data: ArrayBuffer,
        onDecoded: (buffer: BufferStub) => void,
        onError: (error: Error) => void
    ) => {
        held.push(() => decode(data, onDecoded, onError));
    };
    return {
        release: () => {
            for (const decodeNow of held.splice(0)) decodeNow();
        },
    };
}

async function setUp(
    contextOptions: ContextStubOptions = {},
    osuText: string = FIXTURE_OSU
): Promise<{
    music: MusicController;
    set: LibrarySet;
    context: ContextStub;
    library: BeatmapLibrary;
    preview: PreviewPlayer;
}> {
    const { engine, ctx: context } = makeEngine(contextOptions);
    const preview = new PreviewPlayer(engine);
    preview.createElement = createFakeAudioElement;
    const library = new BeatmapLibrary(createMemoryAppDatabase(), {
        legacy: noLegacyData,
        makeThumbnail: async () => null,
    });
    await library.init();
    const song = new Uint8Array(SONG_SIZE).map((_, index) => index % 200);
    const osz = new Uint8Array(zipSync({ "map.osu": strToU8(osuText), "audio.ogg": song }));
    const set = await library.importOsz(new Blob([osz]), { filename: "fixture.osz" });
    return { music: new MusicController(engine, preview, library), set, context, library, preview };
}

/** The song's position (ms) the decoded track last started from. */
function startedFromMs(context: ContextStub): number | undefined {
    const offset = lastSource(context).started?.offset;
    return offset === undefined ? undefined : offset * MILLISECONDS_PER_SECOND;
}

describe("MusicController streaming while decoding", () => {
    beforeEach(() => {
        FakeAudioElement.created = [];
        FakeAudioElement.playGate = null;
    });
    afterEach(() => {
        FakeAudioElement.playGate = null;
        PreviewPlayer.loadStretch = originalStretchLoader;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("streams the song from its preview point, then the decoded track takes over where the stream got to", async () => {
        const { music, set, context } = await setUp();
        const decodes = holdDecodes(context);
        const playing = music.playSet(set, { fromPreview: true });
        await vi.waitFor(() => expect(music.isPlaying).toBe(true));
        const stream = elementAt(FakeAudioElement.created, 0);
        expect(stream.src).toMatch(/^blob:/);
        expect(stream.currentTime * MILLISECONDS_PER_SECOND).toBeCloseTo(PREVIEW_TIME_MS);
        expect(music.currentTrack).toBeNull();

        stream.currentTime = STREAMED_TO_MS / MILLISECONDS_PER_SECOND;
        decodes.release();
        await playing;
        expect(music.currentTrack).not.toBeNull();
        expect(startedFromMs(context)).toBeCloseTo(STREAMED_TO_MS);
        await vi.waitFor(() => expect(stream.removed).toBe(true));
    });

    it("plays the decoded track from the preview point when the decode wins", async () => {
        const { music, set, context } = await setUp();
        let startStream = (): void => undefined;
        FakeAudioElement.playGate = new Promise((resolve) => {
            startStream = resolve;
        });
        await music.playSet(set, { fromPreview: true });
        expect(startedFromMs(context)).toBeCloseTo(PREVIEW_TIME_MS);
        const track = music.currentTrack;

        startStream();
        const stream = elementAt(FakeAudioElement.created, 0);
        await vi.waitFor(() => expect(stream.removed).toBe(true));
        expect(stream.paused).toBe(true);
        expect(music.currentTrack).toBe(track);
        expect(lastSource(context).stopped).toBe(false);
    });

    it("a pause stops the stream and drops the song still decoding", async () => {
        const { music, set, context } = await setUp();
        const decodes = holdDecodes(context);
        const playing = music.playSet(set, { fromPreview: true });
        await vi.waitFor(() => expect(music.isPlaying).toBe(true));
        const stream = elementAt(FakeAudioElement.created, 0);

        music.pause();
        decodes.release();
        await playing;
        await vi.waitFor(() => expect(stream.removed).toBe(true));
        expect(context.sources).toHaveLength(0);
        expect(music.currentTrack).toBeNull();
    });

    it("stops the stream when the song can't be decoded", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const { music, set, context } = await setUp({ decodeOk: () => false });
        const decodes = holdDecodes(context);
        const playing = music.playSet(set, { fromPreview: true });
        await vi.waitFor(() => expect(music.isPlaying).toBe(true));
        const stream = elementAt(FakeAudioElement.created, 0);

        decodes.release();
        await playing;
        await vi.waitFor(() => expect(stream.removed).toBe(true));
        expect(music.isPlaying).toBe(false);
        expect(music.playingState.value).toBe(false);
    });

    it("streams a restart (next, previous, random) from the start of the song", async () => {
        const { music, set, context } = await setUp();
        const decodes = holdDecodes(context);
        const playing = music.playSet(set, { restart: true });
        await vi.waitFor(() => expect(music.isPlaying).toBe(true));
        const stream = elementAt(FakeAudioElement.created, 0);
        expect(stream.currentTime).toBe(0);

        stream.currentTime = STREAMED_TO_MS / MILLISECONDS_PER_SECOND;
        decodes.release();
        await playing;
        expect(startedFromMs(context)).toBeCloseTo(STREAMED_TO_MS);
    });

    it("streams at the music's rate: NC resamples, DT keeps the pitch", async () => {
        const { music, set, context } = await setUp();
        holdDecodes(context);
        music.setRate(NIGHTCORE);
        void music.playSet(set, { fromPreview: true });
        await vi.waitFor(() => expect(music.isPlaying).toBe(true));
        const stream = elementAt(FakeAudioElement.created, 0);
        expect(stream.playbackRate).toBe(NIGHTCORE.rate);
        expect(stream.preservesPitch).toBe(false);

        music.setRate(DOUBLE_TIME);
        expect(stream.playbackRate).toBe(DOUBLE_TIME.rate);
        expect(stream.preservesPitch).toBe(true);
    });

    it("the decoded track takes over at the music's rate, never a moment at normal speed", async () => {
        const { music, set, context } = await setUp();
        const decodes = holdDecodes(context);
        music.setRate(NIGHTCORE);
        const playing = music.playSet(set, { fromPreview: true });
        await vi.waitFor(() => expect(music.isPlaying).toBe(true));

        decodes.release();
        await playing;
        expect(music.currentTrack?.playbackRate).toBe(NIGHTCORE.rate);
        expect(context.sources.map((source) => source.playbackRate.value)).toEqual([NIGHTCORE.rate]);
    });

    it("hands a DT stream over where it is heard, fading the track in as the stream's fade-out is heard", async () => {
        // The stub context has no AudioWorklet: the decoded track's own time-stretch falls back (and warns).
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        vi.stubGlobal("AudioWorkletNode", class {});
        PreviewPlayer.loadStretch = stretchModuleStub(STRETCH_LATENCY_SECONDS).load;
        const { music, set, context, preview } = await setUp();
        music.setRate(DOUBLE_TIME);
        await vi.waitFor(() => expect(preview.canPlayAt(CUSTOM_SPEED_NIGHTCORE)).toBe(true));
        const playFrom = vi.spyOn(MusicTrack.prototype, "playFrom");
        const decodes = holdDecodes(context);
        const playing = music.playSet(set, { fromPreview: true });
        await vi.waitFor(() => expect(music.isPlaying).toBe(true));
        elementAt(FakeAudioElement.created, 0).currentTime = STREAMED_TO_MS / MILLISECONDS_PER_SECOND;

        decodes.release();
        await playing;
        const lagMs = STRETCH_LATENCY_SECONDS * MILLISECONDS_PER_SECOND;
        expect(startedFromMs(context)).toBeCloseTo(STREAMED_TO_MS - lagMs * DOUBLE_TIME.rate);
        expect(playFrom.mock.lastCall?.[2]).toBeCloseTo(lagMs);
    });

    it("decodes first at a rate the stream can't play (a custom-speed Nightcore's pitch)", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const { music, set } = await setUp();
        music.setRate(CUSTOM_SPEED_NIGHTCORE);
        await music.playSet(set, { fromPreview: true });
        expect(FakeAudioElement.created).toHaveLength(0);
        expect(music.currentTrack?.playbackRate).toBe(CUSTOM_SPEED_NIGHTCORE.rate);
    });

    it("plays the track gameplay hands back at the music's rate", async () => {
        const { music, set } = await setUp();
        FakeAudioElement.playGate = new Promise(() => undefined);
        await music.playSet(set, { fromPreview: true });
        music.setRate(NIGHTCORE);
        const lent = music.lend(set.key);
        expect(lent).not.toBeNull();
        await lent?.setRate(DOUBLE_TIME.rate, true, DOUBLE_TIME.pitch);

        music.reclaim(lent ?? null, set.key);
        await vi.waitFor(() => expect(music.currentTrack?.playbackRate).toBe(NIGHTCORE.rate));
    });

    it("decodes first when the map has no preview time (its fallback point needs the song's length)", async () => {
        const { music, set } = await setUp({}, FIXTURE_OSU.replace(/^PreviewTime:.*$/m, "PreviewTime: -1"));
        await music.playSet(set, { fromPreview: true });
        expect(FakeAudioElement.created).toHaveLength(0);
        expect(music.currentTrack).not.toBeNull();
    });

    it("starts the decoded track at lazer's fallback point when the stream started past the end", async () => {
        const { music, set, context } = await setUp(
            { duration: SONG_SECONDS },
            FIXTURE_OSU.replace(/^PreviewTime:.*$/m, `PreviewTime: ${PAST_THE_END_MS}`)
        );
        const decodes = holdDecodes(context);
        const playing = music.playSet(set, { fromPreview: true });
        await vi.waitFor(() => expect(FakeAudioElement.created).toHaveLength(1));
        const stream = elementAt(FakeAudioElement.created, 0);
        await vi.waitFor(() => expect(stream.paused).toBe(false));
        // Like a browser: started past the end, it plays straight into the end.
        stream.ended = true;
        stream.emit("ended");

        decodes.release();
        await playing;
        expect(startedFromMs(context)).toBeCloseTo(previewPointMs(-1, SONG_SECONDS * MILLISECONDS_PER_SECOND));
    });
});

describe("MusicController while the stream stands in for the track", () => {
    beforeEach(() => {
        FakeAudioElement.created = [];
        FakeAudioElement.playGate = null;
    });
    afterEach(() => {
        FakeAudioElement.playGate = null;
        vi.restoreAllMocks();
    });

    /** A song streaming (heard) with its decode held back, the stream at STREAMED_TO_MS. */
    async function streaming(): Promise<{
        music: MusicController;
        set: LibrarySet;
        context: ContextStub;
        library: BeatmapLibrary;
        stream: FakeAudioElement;
        playing: Promise<void>;
        decodes: { release: () => void };
    }> {
        const { music, set, context, library } = await setUp();
        const decodes = holdDecodes(context);
        const playing = music.playSet(set, { fromPreview: true });
        await vi.waitFor(() => expect(music.playingState.value).toBe(true));
        const stream = elementAt(FakeAudioElement.created, 0);
        stream.currentTime = STREAMED_TO_MS / MILLISECONDS_PER_SECOND;
        return { music, set, context, library, stream, playing, decodes };
    }

    it("can seek while it streams, before the decoded track exists", async () => {
        const { music, playing, decodes } = await streaming();
        expect(music.currentTrack).toBeNull();
        expect(music.seekable).toBe(true);

        decodes.release();
        await playing;
        expect(music.seekable).toBe(true);
    });

    it("playing the same song again while it streams carries on instead of reading it again", async () => {
        const { music, set, context, library, stream, playing, decodes } = await streaming();
        const openArchive = vi.spyOn(library, "openArchive");
        const again = music.playSet(set, { fromPreview: true });
        expect(openArchive).not.toHaveBeenCalled();
        expect(stream.removed).toBe(false);

        decodes.release();
        await Promise.all([playing, again]);
        expect(startedFromMs(context)).toBeCloseTo(STREAMED_TO_MS);
    });

    it("pausing stops the stream, and the decoded track waits paused where it stopped", async () => {
        const { music, context, stream, playing, decodes } = await streaming();
        music.togglePause();
        expect(music.isPlaying).toBe(false);
        expect(music.playingState.value).toBe(false);
        expect(music.position).toBeCloseTo(STREAMED_TO_MS);
        await vi.waitFor(() => expect(stream.removed).toBe(true));

        decodes.release();
        await playing;
        expect(music.isPlaying).toBe(false);
        expect(music.currentTrack?.currentTime).toBeCloseTo(STREAMED_TO_MS);
        expect(context.sources).toHaveLength(0);
    });

    it("resuming starts the stream again where it paused", async () => {
        const { music, context, playing, decodes } = await streaming();
        music.togglePause();
        music.togglePause();
        expect(music.isPlaying).toBe(true);
        await vi.waitFor(() => expect(FakeAudioElement.created).toHaveLength(2));
        const resumed = elementAt(FakeAudioElement.created, 1);
        expect(resumed.currentTime * MILLISECONDS_PER_SECOND).toBeCloseTo(STREAMED_TO_MS);

        decodes.release();
        await playing;
        expect(startedFromMs(context)).toBeCloseTo(STREAMED_TO_MS);
    });

    it("seeking moves the stream, and the decoded track takes over from there", async () => {
        const { music, context, stream, playing, decodes } = await streaming();
        music.seek(SEEK_TO_MS);
        expect(stream.currentTime * MILLISECONDS_PER_SECOND).toBeCloseTo(SEEK_TO_MS);
        expect(music.position).toBeCloseTo(SEEK_TO_MS);

        decodes.release();
        await playing;
        expect(startedFromMs(context)).toBeCloseTo(SEEK_TO_MS);
    });

    it("previous restarts the stream once it is a few seconds in", async () => {
        const { music, context, stream, playing, decodes } = await streaming();
        await music.prev();
        expect(stream.currentTime).toBe(0);

        decodes.release();
        await playing;
        expect(startedFromMs(context)).toBeCloseTo(0);
    });

    it("syncs beats to the stream, and stops them while it is paused", async () => {
        const { music, playing, decodes } = await streaming();
        await vi.waitFor(() => expect(music.beat().beatLength).toBeGreaterThan(0));
        music.togglePause();
        expect(music.beat().beatLength).toBe(0);
        decodes.release();
        await playing;
    });

    it("pausing before the stream is heard also stops the song it replaces", async () => {
        const { music, set, context } = await setUp();
        // No stream ever starts, so the first song's decoded track plays.
        FakeAudioElement.playGate = new Promise(() => undefined);
        await music.playSet(set, { fromPreview: true });
        const replaced = lastSource(context);
        const decodes = holdDecodes(context);
        const playing = music.playSet(set, { fromPreview: true, restart: true });
        await vi.waitFor(() => expect(FakeAudioElement.created).toHaveLength(2));
        expect(replaced.stopped).toBe(false);

        music.togglePause();
        expect(music.isPlaying).toBe(false);
        await vi.waitFor(() => expect(replaced.stopped).toBe(true));
        decodes.release();
        await playing;
        expect(music.isPlaying).toBe(false);
    });
});

describe("previewPointMs (lazer's WorkingBeatmap.PrepareTrackForPreview)", () => {
    const SONG_LENGTH_MS = 90_000;
    const FALLBACK_POINT_MS = 36_000;

    it("starts at the map's PreviewTime", () => {
        expect(previewPointMs(PREVIEW_TIME_MS, SONG_LENGTH_MS)).toBe(PREVIEW_TIME_MS);
    });

    it("starts at the song's start for a PreviewTime of 0", () => {
        expect(previewPointMs(0, SONG_LENGTH_MS)).toBe(0);
    });

    it("falls back to 40 % in without a PreviewTime (-1)", () => {
        expect(previewPointMs(-1, SONG_LENGTH_MS)).toBeCloseTo(FALLBACK_POINT_MS);
    });

    it("falls back to 40 % in when the PreviewTime lies past the end", () => {
        expect(previewPointMs(SONG_LENGTH_MS + 1, SONG_LENGTH_MS)).toBeCloseTo(FALLBACK_POINT_MS);
    });
});
