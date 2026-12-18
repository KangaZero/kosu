/**
 * Benchmark cases. bench/run.ts bundles this file once per git ref with
 * Vite (the game's bundler, so the timings describe shipped code, not
 * Vitest's module wrappers) and runs each case in a fresh node process:
 *
 *     node cases.mjs <case> <map.osu>
 *
 * It prints one JSON `CaseReport` line. Only APIs with the same shape on
 * main and refactor are imported, so this one file measures both refs.
 */
import { existsSync, readFileSync } from "node:fs";
import { argv, cpuUsage, resourceUsage, stdout } from "node:process";
import { calculateDifficulty, calculateTimedAttributes } from "@/beatmap/difficulty";
import { parseOsu } from "@/beatmap/parser";
import { buildPlayableBeatmap } from "@/beatmap/processing";
import type { PlayableBeatmap } from "@/beatmap/types";
import { NO_MODS } from "@/gameplay/mods";
import { generateWosuSkin } from "@/skin/wosu/elements";
import { wosuSkinFiles } from "@/skin/wosu/export";
import { drawText } from "@/skin/wosu/font";
import { DEFAULT_WOSU_SKIN } from "@/skin/wosu/options";
import { Raster } from "@/skin/wosu/raster";
import { CASE_NAMES, type CaseName, type CaseReport, isCaseName } from "./report.ts";

/** Untimed samples first, so the JIT has compiled the hot paths before timing starts. */
const WARMUP_SAMPLES = 1;
/** Timed samples per process; run.ts takes the median and minimum across them. */
const TIMED_SAMPLES = 5;
/** `process.cpuUsage()` counts microseconds. */
const MICROSECONDS_PER_MILLISECOND = 1000;
/** `/proc/self/status` and `process.resourceUsage().maxRSS` both count kibibytes. */
const BYTES_PER_KIBIBYTE = 1024;
/** The peak resident set line of `/proc/self/status` (Linux). */
const PROC_STATUS = "/proc/self/status";
const PEAK_RESIDENT_LINE = /^VmHWM:\s+(\d+) kB$/m;

/** Every glyph the score and combo fonts draw: the text case is strokes and nothing else. */
const BENCH_TEXT = "0123456789x%.,";
/** White glyphs with a half-transparent black outline, like the score font. */
const TEXT_FILL = 0xffffff;
/** Big enough for BENCH_TEXT at the size below. */
const TEXT_RASTER_WIDTH = 1024;
const TEXT_RASTER_HEIGHT = 128;

/** A case's timed call. Its number is a checksum: both refs should return the same one. */
type TimedCall = () => number;

interface BenchCase {
    /** Calls per timed sample, so one sample runs long enough (≥ ~50 ms) to time reliably. */
    readonly callsPerSample: number;
    /** Builds the inputs (untimed) and returns the call to time. */
    readonly prepare: (mapText: string) => TimedCall;
}

const playableBeatmapOf = (mapText: string): PlayableBeatmap => buildPlayableBeatmap(parseOsu(mapText), NO_MODS);

const totalBytes = (files: Record<string, Uint8Array>): number =>
    Object.values(files).reduce((sum, file) => sum + file.byteLength, 0);

const CASES: Record<CaseName, BenchCase> = {
    parse: {
        callsPerSample: 100,
        prepare: (mapText) => () => parseOsu(mapText).hitObjects.length,
    },
    playable: {
        callsPerSample: 100,
        prepare: (mapText) => {
            const beatmapData = parseOsu(mapText);
            return () => buildPlayableBeatmap(beatmapData, NO_MODS).hitObjects.length;
        },
    },
    difficulty: {
        callsPerSample: 50,
        prepare: (mapText) => {
            const beatmap = playableBeatmapOf(mapText);
            return () => calculateDifficulty(beatmap).stars;
        },
    },
    "timed-attributes": {
        callsPerSample: 5,
        prepare: (mapText) => {
            const beatmap = playableBeatmapOf(mapText);
            return () => calculateTimedAttributes(beatmap, {}).length;
        },
    },
    "skin-images": {
        callsPerSample: 1,
        // A fresh cache each call: the game draws the skin once per options change.
        prepare: () => () => generateWosuSkin(DEFAULT_WOSU_SKIN, new Map()).images.size,
    },
    "skin-files": {
        callsPerSample: 1,
        prepare: () => () => totalBytes(wosuSkinFiles(DEFAULT_WOSU_SKIN)),
    },
    text: {
        callsPerSample: 5,
        prepare: () => () => {
            const raster = new Raster(TEXT_RASTER_WIDTH, TEXT_RASTER_HEIGHT);
            drawText(raster, BENCH_TEXT, 0, 0, { size: 96, weight: 12 }, TEXT_FILL, 1, {
                width: 4,
                colour: 0,
                alpha: 0.5,
            });
            return raster.data.reduce((sum, value) => sum + value, 0);
        },
    },
};

/**
 * Peak resident memory of this process. On Linux it's VmHWM, which starts
 * fresh at exec. getrusage's maxRSS would also count the parent's memory at
 * fork (run.ts with Vite loaded, ~290 MB), the same for every case. Other
 * systems fall back to maxRSS, which may carry that floor.
 */
function peakResidentBytes(): number {
    const status = existsSync(PROC_STATUS) ? readFileSync(PROC_STATUS, "utf8") : "";
    const peakKibibytes = PEAK_RESIDENT_LINE.exec(status)?.[1];
    return (peakKibibytes === undefined ? resourceUsage().maxRSS : Number(peakKibibytes)) * BYTES_PER_KIBIBYTE;
}

function runCase(caseName: CaseName, mapText: string): CaseReport {
    const { callsPerSample, prepare } = CASES[caseName];
    const timedCall = prepare(mapText);
    let checksum = Number.NaN;
    const sampleMillisecondsPerCall = (): number => {
        const start = performance.now();
        for (let callIndex = 0; callIndex < callsPerSample; callIndex++) checksum = timedCall();
        return (performance.now() - start) / callsPerSample;
    };

    for (let sampleIndex = 0; sampleIndex < WARMUP_SAMPLES; sampleIndex++) sampleMillisecondsPerCall();
    const cpuBefore = cpuUsage();
    const millisecondsPerCall: number[] = [];
    for (let sampleIndex = 0; sampleIndex < TIMED_SAMPLES; sampleIndex++) {
        millisecondsPerCall.push(sampleMillisecondsPerCall());
    }
    const cpuSpent = cpuUsage(cpuBefore);
    const timedCalls = TIMED_SAMPLES * callsPerSample;

    return {
        caseName,
        millisecondsPerCall,
        cpuMillisecondsPerCall: (cpuSpent.user + cpuSpent.system) / MICROSECONDS_PER_MILLISECOND / timedCalls,
        peakResidentBytes: peakResidentBytes(),
        checksum,
    };
}

const [, , caseArgument, mapPath] = argv;
if (!isCaseName(caseArgument) || mapPath === undefined) {
    throw new Error(`usage: node cases.mjs <${CASE_NAMES.join("|")}> <map.osu>`);
}
stdout.write(`${JSON.stringify(runCase(caseArgument, readFileSync(mapPath, "utf8")))}\n`);
