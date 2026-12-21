import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MusicController } from "@/app/MusicController";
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
    return { music: new MusicController(engine, preview, library), set, context };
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

    it("decodes first when streaming is off (song select with rate mods)", async () => {
        const { music, set, context } = await setUp();
        music.streamWhileDecoding = false;
        await music.playSet(set, { fromPreview: true });
        expect(FakeAudioElement.created).toHaveLength(0);
        expect(startedFromMs(context)).toBeCloseTo(PREVIEW_TIME_MS);
    });

    it("decodes first when the map has no preview time (its fallback point needs the song's length)", async () => {
        const { music, set } = await setUp({}, FIXTURE_OSU.replace(/^PreviewTime:.*$/m, "PreviewTime: -1"));
        await music.playSet(set, { fromPreview: true });
        expect(FakeAudioElement.created).toHaveLength(0);
        expect(music.currentTrack).not.toBeNull();
    });
});
