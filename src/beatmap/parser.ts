/**
 * .osu file decoder.
 *
 * Produces a faithful BeatmapData: every field is normalized to a sane
 * value (osu! defaults for missing data, clamped ranges, NaN rows
 * dropped) but nothing is derived — slider paths, stacking and combo
 * numbering live in processing.ts so they can be recomputed per mod set.
 */

import { DEFAULT_METER, INHERITED_BEAT_LENGTH_SCALE } from "@/beatmap/controlPoints";
import type {
    BeatmapData,
    BeatmapDifficulty,
    BeatmapEvents,
    BeatmapGeneral,
    BeatmapMetadata,
    BreakPeriod,
    CurveType,
    HitObjectData,
    HitSampleInfo,
    SampleSet,
    TimingPoint,
} from "@/beatmap/types";
import { SampleSetIndex } from "@/beatmap/types";
import { parseRgbTriplet } from "@/core/color";
import { clamp, type Vec2 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";

const LATEST_FORMAT = 14;

/** Coordinates beyond this are treated as corrupt (lazer's MAX_COORDINATE_VALUE). */
const MAX_COORDINATE = 131072;

/** U+FEFF byte order mark: some editors prefix .osu files with it, which would hide the format line. */
const BOM = "\uFEFF";

/** osu!'s defaults for a missing stack leniency, and for a missing OD, HP or CS. */
const DEFAULT_STACK_LENIENCY = 0.7;
const DEFAULT_DIFFICULTY_SETTING = 5;
/** Slider multiplier: the default when missing or 0, and the accepted range. */
const DEFAULT_SLIDER_MULTIPLIER = 1.4;
const MIN_SLIDER_MULTIPLIER = 0.4;
const MAX_SLIDER_MULTIPLIER = 3.6;
/** Accepted slider tick rate range (ticks per beat). */
const MIN_SLIDER_TICK_RATE = 0.5;
const MAX_SLIDER_TICK_RATE = 8;
/** Background, video and break event rows need at least this many fields. */
const MIN_EVENT_FIELDS = 3;
/** The timing row field (0-based) that says whether a point is uninherited; older rows stop before it. */
const UNINHERITED_FIELD = 6;
/** lazer's clamp on a red line's beat length (ms). */
const MIN_BEAT_LENGTH = 6;
const MAX_BEAT_LENGTH = 60000;
/** Sample volumes are percentages, 0–100; a timing point without one plays at full volume. */
const MAX_VOLUME = 100;
/** Fields a hit object row needs (x, y, time, type), and a slider row (through its curve). */
const MIN_HIT_OBJECT_FIELDS = 4;
const MIN_SLIDER_FIELDS = 6;
/** The most slides (repeats + 1) a slider keeps: absurd counts freeze event generation. */
const MAX_SLIDER_SLIDES = 9000;
/** Characters of a dropped row quoted in its warning. */
const LOGGED_ROW_LENGTH = 80;

export function parseOsu(raw: string): BeatmapData {
    const text = raw.startsWith(BOM) ? raw.slice(1) : raw;
    const lines = text.split(/\r\n|\r|\n/);

    let formatVersion = LATEST_FORMAT;
    let section = "";
    const general: Record<string, string> = {};
    const metadata: Record<string, string> = {};
    const difficulty: Record<string, string> = {};
    const eventRows: string[] = [];
    const timingRows: string[] = [];
    const colourRows: [string, string][] = [];
    const objectRows: string[] = [];

    let sawHeader = false;
    for (const raw of lines) {
        // Storyboard commands are indented; trimming the start would turn
        // them into events, but they never match the rows we care about.
        const line = raw.trim();
        if (!line || line.startsWith("//")) continue;
        if (!sawHeader) {
            sawHeader = true;
            const m = /^osu file format v(\d+)/i.exec(line);
            if (m) {
                formatVersion = Number(m[1]);
                continue;
            }
        }
        if (line.startsWith("[") && line.endsWith("]")) {
            section = line.slice(1, -1);
            continue;
        }
        switch (section) {
            case "General":
                readKeyValue(line, general);
                break;
            case "Metadata":
                readKeyValue(line, metadata);
                break;
            case "Difficulty":
                readKeyValue(line, difficulty);
                break;
            case "Events":
                eventRows.push(line);
                break;
            case "TimingPoints":
                timingRows.push(line);
                break;
            case "Colours": {
                const i = line.indexOf(":");
                if (i > 0) colourRows.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
                break;
            }
            case "HitObjects":
                objectRows.push(line);
                break;
            default:
                break; // [Editor] and unknown sections
        }
    }

    const gen = parseGeneral(general);
    const colours = parseColours(colourRows);
    const timingPoints: TimingPoint[] = [];
    for (const row of timingRows) {
        const tp = parseTimingPoint(row);
        if (tp) timingPoints.push(tp);
    }
    const hitObjects: HitObjectData[] = [];
    for (const row of objectRows) {
        const ho = parseHitObject(row);
        if (ho) hitObjects.push(ho);
    }
    // Some editors emit objects out of order; gameplay assumes sorted.
    if (!isSortedByTime(hitObjects)) hitObjects.sort((a, b) => a.time - b.time);

    return {
        formatVersion,
        general: gen,
        metadata: parseMetadata(metadata),
        difficulty: parseDifficulty(difficulty),
        events: parseEvents(eventRows),
        timingPoints,
        comboColors: colours.combo,
        sliderTrackOverride: colours.trackOverride,
        sliderBorder: colours.border,
        hitObjects,
    };
}

function readKeyValue(line: string, into: Record<string, string>): void {
    const i = line.indexOf(":");
    if (i <= 0) return;
    into[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

function num(v: string | undefined, fallback: number): number {
    if (v === undefined || v.trim() === "") return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
}

function toSampleSet(n: number): SampleSet {
    return n >= SampleSetIndex.Inherit && n <= SampleSetIndex.Drum
        ? (Math.trunc(n) as SampleSet)
        : SampleSetIndex.Inherit;
}

function parseGeneral(g: Record<string, string>): BeatmapGeneral {
    const set = (g.SampleSet ?? "").toLowerCase();
    const sampleSet: SampleSet =
        set === "soft" ? SampleSetIndex.Soft : set === "drum" ? SampleSetIndex.Drum : SampleSetIndex.Normal;
    const leniency = num(g.StackLeniency, DEFAULT_STACK_LENIENCY);
    return {
        audioFilename: g.AudioFilename ?? "",
        audioLeadIn: Math.max(0, num(g.AudioLeadIn, 0)),
        previewTime: num(g.PreviewTime, -1),
        countdown: num(g.Countdown, 1),
        countdownOffset: Math.trunc(num(g.CountdownOffset, 0)),
        sampleSet,
        stackLeniency: clamp(leniency, 0, 1),
        mode: Math.trunc(num(g.Mode, 0)),
        letterboxInBreaks: g.LetterboxInBreaks === "1",
        widescreenStoryboard: g.WidescreenStoryboard === "1",
    };
}

function parseMetadata(m: Record<string, string>): BeatmapMetadata {
    const title = m.Title ?? "";
    const artist = m.Artist ?? "";
    return {
        title,
        titleUnicode: m.TitleUnicode || title,
        artist,
        artistUnicode: m.ArtistUnicode || artist,
        creator: m.Creator ?? "",
        version: m.Version ?? "",
        source: m.Source ?? "",
        tags: m.Tags ?? "",
        beatmapId: Math.trunc(num(m.BeatmapID, 0)),
        beatmapSetId: Math.trunc(num(m.BeatmapSetID, -1)),
    };
}

function parseDifficulty(d: Record<string, string>): BeatmapDifficulty {
    const od = clamp(num(d.OverallDifficulty, DEFAULT_DIFFICULTY_SETTING), 0, 10);
    // Very old maps only define OD; stable derived the rest from it.
    const hasOd = d.OverallDifficulty !== undefined;
    return {
        overallDifficulty: od,
        approachRate: clamp(num(d.ApproachRate, od), 0, 10),
        hpDrainRate: clamp(num(d.HPDrainRate, hasOd ? od : DEFAULT_DIFFICULTY_SETTING), 0, 10),
        circleSize: clamp(num(d.CircleSize, hasOd ? od : DEFAULT_DIFFICULTY_SETTING), 0, 10),
        sliderMultiplier: clamp(
            num(d.SliderMultiplier, DEFAULT_SLIDER_MULTIPLIER) || DEFAULT_SLIDER_MULTIPLIER,
            MIN_SLIDER_MULTIPLIER,
            MAX_SLIDER_MULTIPLIER
        ),
        sliderTickRate: clamp(num(d.SliderTickRate, 1) || 1, MIN_SLIDER_TICK_RATE, MAX_SLIDER_TICK_RATE),
    };
}

/** CSV split that keeps quoted fields (event filenames may hold commas). */
function splitCsv(line: string): string[] {
    if (line.indexOf('"') === -1) return line.split(",");
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
            quoted = !quoted;
            cur += ch;
        } else if (ch === "," && !quoted) {
            out.push(cur);
            cur = "";
        } else {
            cur += ch;
        }
    }
    out.push(cur);
    return out;
}

function unquote(raw: string): string {
    const s = raw.trim();
    const inner = s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s;
    return inner.replace(/\\/g, "/");
}

function parseEvents(rows: string[]): BeatmapEvents {
    let backgroundFile: string | null = null;
    let video: { filename: string; offset: number } | null = null;
    const breaks: BreakPeriod[] = [];
    for (const row of rows) {
        const f = splitCsv(row);
        const type = elementAt(f, 0).trim();
        if ((type === "0" || type === "Background") && backgroundFile === null && f.length >= MIN_EVENT_FIELDS) {
            const file = unquote(elementAt(f, 2));
            if (file) backgroundFile = file;
        } else if ((type === "1" || type === "Video") && video === null && f.length >= MIN_EVENT_FIELDS) {
            const file = unquote(elementAt(f, 2));
            if (file) video = { filename: file, offset: num(f[1], 0) };
        } else if ((type === "2" || type === "Break") && f.length >= MIN_EVENT_FIELDS) {
            const start = Number(f[1]);
            const end = Number(f[2]);
            if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
                breaks.push({ startTime: start, endTime: end });
            }
        }
    }
    breaks.sort((a, b) => a.startTime - b.startTime);
    return { backgroundFile, video, breaks };
}

function parseColours(rows: [string, string][]): {
    combo: number[];
    trackOverride: number | null;
    border: number | null;
} {
    const combos: { n: number; color: number }[] = [];
    let trackOverride: number | null = null;
    let border: number | null = null;
    for (const [key, value] of rows) {
        const color = parseRgbTriplet(value);
        if (color === null) continue;
        if (key === "SliderTrackOverride") trackOverride = color;
        else if (key === "SliderBorder") border = color;
        else {
            const m = /^Combo(\d+)$/i.exec(key);
            if (m) combos.push({ n: Number(m[1]), color });
        }
    }
    combos.sort((a, b) => a.n - b.n);
    return { combo: combos.map((c) => c.color), trackOverride, border };
}

function parseTimingPoint(row: string): TimingPoint | null {
    const p = row.split(",");
    if (p.length < 2) return null;
    const time = Number(p[0]);
    let beatLength = Number(p[1]);
    // Column 7 decides; old two-column maps are always uninherited. A
    // negative beat length can only mean an inherited (SV) point.
    let uninherited = p.length > UNINHERITED_FIELD ? elementAt(p, UNINHERITED_FIELD).trim() !== "0" : true;
    // lazer: a NaN inherited point keeps SV 1 but turns slider ticks off
    // (a mapping trick); a NaN red line is rejected.
    const noTicks = Number.isNaN(beatLength) && !uninherited;
    if (noTicks) beatLength = INHERITED_BEAT_LENGTH_SCALE;
    if (!Number.isFinite(time) || !Number.isFinite(beatLength)) return null;
    if (beatLength < 0) uninherited = false;
    const effects = Math.trunc(num(p[7], 0));
    const clamped = uninherited ? clamp(beatLength, MIN_BEAT_LENGTH, MAX_BEAT_LENGTH) : beatLength;
    return {
        time,
        beatLength: clamped,
        // Aspire maps use e.g. 1E-298 for instant sliders: stable takes it as is.
        ...(clamped !== beatLength && beatLength > 0 ? { rawBeatLength: beatLength } : {}),
        meter: Math.max(1, Math.trunc(num(p[2], DEFAULT_METER)) || DEFAULT_METER),
        sampleSet: toSampleSet(num(p[3], 0)),
        sampleIndex: Math.trunc(num(p[4], 0)),
        volume: clamp(num(p[5], MAX_VOLUME), 0, MAX_VOLUME),
        uninherited,
        kiai: (effects & 1) !== 0,
        omitFirstBarLine: (effects & 8) !== 0,
        ...(noTicks ? { generateTicks: false } : {}),
    };
}

function parseHitSample(s: string | undefined): HitSampleInfo {
    const p = (s ?? "").split(":");
    return {
        normalSet: toSampleSet(num(p[0], 0)),
        additionSet: toSampleSet(num(p[1], 0)),
        index: Math.trunc(num(p[2], 0)),
        volume: clamp(num(p[3], 0), 0, MAX_VOLUME),
        filename: (p[4] ?? "").trim(),
    };
}

const TYPE_CIRCLE = 1;
const TYPE_SLIDER = 2;
const TYPE_NEW_COMBO = 4;
const TYPE_SPINNER = 8;
const TYPE_HOLD = 128;

function parseHitObject(row: string): HitObjectData | null {
    const p = row.split(",");
    if (p.length < MIN_HIT_OBJECT_FIELDS) return null;
    const x = Number(p[0]);
    const y = Number(p[1]);
    const time = Number(p[2]);
    const type = Math.trunc(num(p[3], 0));
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(time)) {
        console.warn("[parse] dropping hit object with non-finite x/y/time:", row);
        return null;
    }
    if (Math.abs(x) > MAX_COORDINATE || Math.abs(y) > MAX_COORDINATE) {
        console.warn("[parse] dropping hit object with out-of-range position:", row);
        return null;
    }
    const base = {
        x,
        y,
        time,
        newCombo: (type & TYPE_NEW_COMBO) !== 0,
        comboSkip: (type >> 4) & 7,
        hitSound: Math.trunc(num(p[4], 0)) & 15,
    };

    if (type & TYPE_CIRCLE) {
        return { kind: "circle", ...base, hitSample: parseHitSample(p[5]) };
    }

    if (type & TYPE_SLIDER) {
        if (p.length < MIN_SLIDER_FIELDS) return null;
        const pathParts = (p[5] ?? "").split("|");
        let curveType: CurveType = "B";
        const controlPoints: Vec2[] = [];
        for (let i = 0; i < pathParts.length; i++) {
            const part = elementAt(pathParts, i).trim();
            if (!part) continue;
            if (i === 0 && /^[BLPC]$/i.test(part)) {
                curveType = part.toUpperCase() as CurveType;
                continue;
            }
            const xy = part.split(":");
            const px = Number(xy[0]);
            const py = Number(xy[1]);
            if (Number.isFinite(px) && Number.isFinite(py)) controlPoints.push({ x: px, y: py });
        }
        let slides = Math.trunc(num(p[6], 1));
        if (!(slides >= 1)) {
            console.warn("[parse] clamping bad slider repeat:", row);
            slides = 1;
        }
        // Absurd repeat counts freeze event generation; stable caps too.
        slides = Math.min(slides, MAX_SLIDER_SLIDES);
        let pixelLength = num(p[7], 0);
        if (pixelLength > MAX_COORDINATE) {
            // lazer's length parse limit: the line fails and the object is
            // dropped (Aspire maps use such sliders as instant decorations).
            console.warn("[parse] dropping slider with out-of-range length:", row.slice(0, LOGGED_ROW_LENGTH));
            return null;
        }
        if (!(pixelLength >= 0)) {
            console.warn("[parse] clamping bad slider length:", row);
            pixelLength = 0;
        }
        const hitSample = parseHitSample(p[10]);
        const nodes = slides + 1;
        const edgeSounds: number[] = [];
        const soundParts = p[8] ? p[8].split("|") : [];
        for (let i = 0; i < nodes; i++) {
            edgeSounds.push(i < soundParts.length ? Math.trunc(num(soundParts[i], 0)) & 15 : base.hitSound);
        }
        const edgeSets: { normalSet: SampleSet; additionSet: SampleSet }[] = [];
        const setParts = p[9] ? p[9].split("|") : [];
        for (let i = 0; i < nodes; i++) {
            if (i < setParts.length) {
                const s = elementAt(setParts, i).split(":");
                edgeSets.push({ normalSet: toSampleSet(num(s[0], 0)), additionSet: toSampleSet(num(s[1], 0)) });
            } else {
                edgeSets.push({ normalSet: hitSample.normalSet, additionSet: hitSample.additionSet });
            }
        }
        return {
            kind: "slider",
            ...base,
            hitSample,
            curveType,
            controlPoints,
            slides,
            pixelLength,
            edgeSounds,
            edgeSets,
        };
    }

    if (type & TYPE_SPINNER) {
        let endTime = Number(p[5]);
        if (!Number.isFinite(endTime)) {
            console.warn("[parse] dropping spinner with bad endTime:", row);
            return null;
        }
        if (endTime < time) endTime = time + 1;
        return { kind: "spinner", ...base, endTime, hitSample: parseHitSample(p[6]) };
    }

    if (!(type & TYPE_HOLD)) console.warn("[parse] unknown hit object type", type, row);
    return null;
}

function isSortedByTime(list: HitObjectData[]): boolean {
    for (let i = 1; i < list.length; i++) if (elementAt(list, i).time < elementAt(list, i - 1).time) return false;
    return true;
}
