/**
 * A minimal LZMA ("alone" / .lzma format) encoder, enough for osu!'s .osr
 * replays. It codes every byte as a literal with LZMA's adaptive range
 * coder (no match finder), so the output is a valid stream any LZMA
 * decoder reads (osu!stable, lazer, xz), compressing text like replay
 * frames to roughly half, without pulling in a full LZMA library.
 */

import { UINT32_RANGE } from "@/core/math";

// lc = 3, lp = 0, pb = 2: the LZMA SDK defaults osu! uses too.
const LC = 3;
const PB = 2;
/** The props byte packs the three as (pb × 5 + lp) × 9 + lc: lp takes five values (0–4), lc nine (0–8). */
const LP_RADIX = 5;
const LC_RADIX = 9;
const PROPS = (PB * LP_RADIX + 0) * LC_RADIX + LC;
const DICT_SIZE = 1 << 21;
const PROB_INIT = 1024;
/** Probabilities are 11-bit fixed point: this is certainty (PROB_INIT is even odds). */
const PROBABILITY_SCALE = 2048;
const TOP = 2 ** 24;
/** Values per byte: multiplying by it shifts a byte out of the top of `low` / `range`. */
const BYTE_RANGE = 256;
const BITS_PER_BYTE = 8;
/** From here up (top byte 0xff), a later carry could still ripple into the cached byte, so it is held back. */
const CARRY_PENDING_LOW = 0xff000000;
/** Every byte held back after the cached one is 0xff (which is why it was held back). */
const HELD_BACK_BYTE = 0xff;
/** The encoder's starting buffer: at least this many bytes, and the input size plus this slack. */
const MIN_BUFFER_CAPACITY = 64;
const BUFFER_SLACK = 16;
/** shiftLow calls that flush the encoder: the cached byte and low's four bytes. */
const FLUSH_SHIFTS = 5;
/** Probabilities per literal coder (one coder per previous-byte context). */
const LITERAL_CODER_SIZE = 0x300;
/** .lzma header: props byte at 0, dictionary size (u32) at 1, uncompressed size (u64) at 5; 13 bytes in all. */
const UNCOMPRESSED_SIZE_OFFSET = 5;
const HEADER_BYTES = 13;

class RangeEncoder {
    private low = 0;
    private range = 0xffffffff;
    private cache = 0;
    private cacheSize = 1;
    private buf: Uint8Array;
    length = 0;

    constructor(capacity: number) {
        this.buf = new Uint8Array(Math.max(MIN_BUFFER_CAPACITY, capacity));
    }

    private write(b: number): void {
        if (this.length === this.buf.length) {
            const next = new Uint8Array(this.buf.length * 2);
            next.set(this.buf);
            this.buf = next;
        }
        this.buf[this.length++] = b;
    }

    private shiftLow(): void {
        // `low` is kept below 2^33: bit 32 is the carry into the cached byte.
        if (this.low < CARRY_PENDING_LOW || this.low >= UINT32_RANGE) {
            const carry = this.low >= UINT32_RANGE ? 1 : 0;
            let temp = this.cache;
            do {
                this.write((temp + carry) & 0xff);
                temp = HELD_BACK_BYTE;
            } while (--this.cacheSize !== 0);
            this.cache = (this.low >>> 24) & 0xff;
        }
        this.cacheSize++;
        this.low = (this.low % TOP) * BYTE_RANGE;
    }

    bit(probs: Uint16Array, index: number, bit: number): void {
        const probability = probs[index];
        // Checked inline, not with elementAt (a call per bit, nine per input byte): indexes stay in their tables.
        if (probability === undefined) throw new RangeError(`Probability ${index} is out of range.`);
        const bound = (this.range >>> 11) * probability;
        if (bit === 0) {
            this.range = bound;
            probs[index] = probability + ((PROBABILITY_SCALE - probability) >> 5);
        } else {
            this.low += bound;
            this.range -= bound;
            probs[index] = probability - (probability >> 5);
        }
        while (this.range < TOP) {
            this.range = (this.range * BYTE_RANGE) >>> 0;
            this.shiftLow();
        }
    }

    finish(): Uint8Array {
        for (let i = 0; i < FLUSH_SHIFTS; i++) this.shiftLow();
        return this.buf.subarray(0, this.length);
    }
}

/** Compress to the 13-byte-header .lzma format (props, dictionary size, uncompressed size). */
export function lzmaCompress(data: Uint8Array): Uint8Array {
    const rc = new RangeEncoder(data.length + BUFFER_SLACK);
    // Only literals are coded, so the LZMA state stays 0 and only its is-match bits are used.
    const isMatch = new Uint16Array(1 << PB).fill(PROB_INIT);
    const literals = new Uint16Array(LITERAL_CODER_SIZE << LC).fill(PROB_INIT);
    let prev = 0;
    for (let pos = 0; pos < data.length; pos++) {
        rc.bit(isMatch, pos & ((1 << PB) - 1), 0);
        const base = LITERAL_CODER_SIZE * (prev >> (BITS_PER_BYTE - LC));
        // pos < data.length, so never undefined; were it, the bit ops below would read it as 0 too.
        const byte = data[pos] ?? 0;
        let symbol = 1;
        for (let i = 7; i >= 0; i--) {
            const bit = (byte >> i) & 1;
            rc.bit(literals, base + symbol, bit);
            symbol = (symbol << 1) | bit;
        }
        prev = byte;
    }
    const body = rc.finish();
    const out = new Uint8Array(HEADER_BYTES + body.length);
    const view = new DataView(out.buffer);
    out[0] = PROPS;
    view.setUint32(1, DICT_SIZE, true);
    view.setBigUint64(UNCOMPRESSED_SIZE_OFFSET, BigInt(data.length), true);
    out.set(body, HEADER_BYTES);
    return out;
}
