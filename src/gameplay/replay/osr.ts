import { lzmaCompress } from "@/core/lzma";
import { clamp } from "@/core/math";
import { md5Hex } from "@/core/md5";
import type { ModAcronym } from "@/gameplay/mods";
import { BUTTON_BITS, type ReplayEvent, SMOKE_BIT } from "@/gameplay/replay/Replay";

/**
 * Export to osu!'s .osr replay format (lazer's LegacyScoreEncoder, as a
 * stable-version replay so both clients open it): the score header, then
 * LZMA-compressed "w|x|y|z" frames. Custom mod settings (e.g. DT's speed)
 * have no place in the legacy format and are dropped.
 */

/** A stable client version (yyyymmdd); lazer reads anything below its own 30000000 range as stable. */
const OSR_VERSION = 20240411;
/** Decimal places kept for a frame's cursor coordinates. */
const FRAME_COORDINATE_DECIMALS = 4;
/** Byte sizes of the .NET integers the format writes: short, int, long. */
const SHORT_BYTES = 2;
const INT_BYTES = 4;
const LONG_BYTES = 8;
/** The largest .NET ushort and int: shorts and the score saturate there. */
const USHORT_MAX = 0xffff;
const INT_MAX = 0x7fffffff;
/** .NET BinaryWriter's marker for a non-empty string. */
const STRING_PRESENT_MARKER = 0x0b;
/** ms from .NET's epoch (0001-01-01) to JS's (1970-01-01), and .NET DateTime ticks (100 ns) per ms. */
const DOTNET_EPOCH_OFFSET_MS = 62135596800000n;
const TICKS_PER_MILLISECOND = 10000n;

/** osu!stable's mod bits (lazer's LegacyMods). Daycore has none and exports as Half Time, like lazer. */
const LEGACY_MODS: Record<ModAcronym, number> = {
    NF: 1,
    EZ: 2,
    HD: 8,
    HR: 16,
    SD: 32,
    DT: 64,
    RX: 128,
    HT: 256,
    DC: 256,
    NC: 64 | 512,
    FL: 1024,
    AT: 2048,
    SO: 4096,
    AP: 8192,
    PF: 32 | 16384,
    // lazer-only mods have no stable bit.
    DA: 0,
};

export function legacyModBits(mods: readonly ModAcronym[]): number {
    return mods.reduce((bits, mod) => bits | LEGACY_MODS[mod], 0);
}

/** osu!'s ReplayButtonState: M1 = 1, M2 = 2, K1 / K2 set their mouse bit too (5 / 10), Smoke = 16. */
function legacyButtons(buttons: number): number {
    let z = 0;
    if (buttons & BUTTON_BITS.M1) z |= 1;
    if (buttons & BUTTON_BITS.M2) z |= 2;
    if (buttons & BUTTON_BITS.K1) z |= 4 | 1;
    if (buttons & BUTTON_BITS.K2) z |= 8 | 2;
    if (buttons & SMOKE_BIT) z |= 16;
    return z;
}

/**
 * The replay as stable frames: every recorded frame from the song's start,
 * plus one at each press time with that button already down (a tap
 * shorter than a frame still shows up), in time order with whole-ms deltas.
 */
export function legacyFrames(events: readonly ReplayEvent[]): string {
    const frames: { time: number; x: number; y: number; z: number }[] = [];
    let held = 0;
    for (const e of events) {
        if (e.kind === "frame") {
            held = e.buttons;
            frames.push({ time: e.time, x: e.x, y: e.y, z: legacyButtons(held) });
        } else if (e.kind === "press") {
            frames.push({ time: e.time, x: e.x, y: e.y, z: legacyButtons(held | BUTTON_BITS[e.button]) });
        }
    }
    frames.sort((a, b) => a.time - b.time);
    // stable opens every replay with two placeholder frames (lazer skips them when reading).
    const parts = ["0|256|-500|0", "-1|256|-500|0"];
    let last = -1;
    for (const f of frames) {
        const t = Math.round(f.time);
        // Lead-in before the song starts: nothing to judge, and readers skip negative deltas.
        if (t < 0) continue;
        parts.push(
            `${t - last}|${+f.x.toFixed(FRAME_COORDINATE_DECIMALS)}|${+f.y.toFixed(FRAME_COORDINATE_DECIMALS)}|${f.z}`
        );
        last = t;
    }
    // The RNG seed frame stable writes last.
    parts.push("-12345|0|0|0");
    return `${parts.join(",")},`;
}

export interface OsrScore {
    beatmapMd5: string;
    player: string;
    count300: number;
    count100: number;
    count50: number;
    countMiss: number;
    /** osu!stable's combo-end counts (0 when unknown). */
    countGeki?: number | undefined;
    countKatu?: number | undefined;
    score: number;
    maxCombo: number;
    perfect: boolean;
    mods: readonly ModAcronym[];
    /** ms since the epoch. */
    date: number;
    events: readonly ReplayEvent[];
}

class OsrWriter {
    private readonly chunks: Uint8Array[] = [];

    private push(bytes: Uint8Array): void {
        this.chunks.push(bytes);
    }

    private sized(n: number, fn: (v: DataView) => void): void {
        const b = new Uint8Array(n);
        fn(new DataView(b.buffer));
        this.push(b);
    }

    byte(v: number): void {
        this.push(new Uint8Array([v & 0xff]));
    }

    short(v: number): void {
        this.sized(SHORT_BYTES, (d) => d.setUint16(0, clamp(v, 0, USHORT_MAX), true));
    }

    int(v: number): void {
        this.sized(INT_BYTES, (d) => d.setInt32(0, v, true));
    }

    long(v: bigint): void {
        this.sized(LONG_BYTES, (d) => d.setBigInt64(0, v, true));
    }

    /** .NET BinaryWriter string as osu! writes it: 0x0b, ULEB128 length, UTF-8 (0x00 when empty). */
    string(s: string): void {
        if (!s) {
            this.byte(0);
            return;
        }
        const utf8 = new TextEncoder().encode(s);
        this.byte(STRING_PRESENT_MARKER);
        let n = utf8.length;
        do {
            let b = n & 0x7f;
            n >>>= 7;
            if (n) b |= 0x80;
            this.byte(b);
        } while (n);
        this.push(utf8);
    }

    bytes(data: Uint8Array): void {
        this.int(data.length);
        this.push(data);
    }

    finish(): Uint8Array<ArrayBuffer> {
        const out = new Uint8Array(this.chunks.reduce((n, c) => n + c.length, 0));
        let o = 0;
        for (const c of this.chunks) {
            out.set(c, o);
            o += c.length;
        }
        return out;
    }
}

/** .NET DateTime ticks (100 ns since 0001-01-01) for a JS time. */
function dotNetTicks(ms: number): bigint {
    return (BigInt(Math.round(ms)) + DOTNET_EPOCH_OFFSET_MS) * TICKS_PER_MILLISECOND;
}

export function encodeOsr(s: OsrScore): Uint8Array<ArrayBuffer> {
    const w = new OsrWriter();
    const mods = legacyModBits(s.mods);
    w.byte(0); // osu!standard
    w.int(OSR_VERSION);
    w.string(s.beatmapMd5);
    w.string(s.player);
    // stable's replay hash; nothing checks it for local replays, so any summary of the score does.
    const geki = s.countGeki ?? 0,
        katu = s.countKatu ?? 0;
    w.string(
        md5Hex(
            `${s.count100 + s.count300}p${s.count50}o${geki}o${katu}t${s.countMiss}a${s.beatmapMd5}r${s.maxCombo}e${s.perfect}y${s.player}o${s.score}u${mods}`
        )
    );
    w.short(s.count300);
    w.short(s.count100);
    w.short(s.count50);
    w.short(geki);
    w.short(katu);
    w.short(s.countMiss);
    w.int(Math.min(INT_MAX, Math.round(s.score)));
    w.short(s.maxCombo);
    w.byte(s.perfect ? 1 : 0);
    w.int(mods);
    w.string(""); // life bar graph
    w.long(dotNetTicks(s.date));
    w.bytes(lzmaCompress(new TextEncoder().encode(legacyFrames(s.events))));
    w.long(0n); // online score id
    return w.finish();
}
