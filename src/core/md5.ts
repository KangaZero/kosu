/**
 * MD5 (RFC 1321) as lowercase hex. Web Crypto has no MD5, and osu!
 * identifies beatmaps in replays by the .osu file's MD5.
 */
import { UINT32_RANGE } from "@/core/math";

/** Block layout: 64-byte blocks read as sixteen little-endian 32-bit words. */
const BLOCK_BYTES = 64;
const WORDS_PER_BLOCK = 16;
const WORD_BYTES = 4;
const WORD_BITS = 32;
const BITS_PER_BYTE = 8;
/** Padding: a single 1 bit (this byte) after the message, and its bit length in the block's last 8 bytes. */
const PADDING_START_BYTE = 0x80;
const LENGTH_FIELD_BYTES = 8;
/** Each block runs 64 operations in four rounds of 16; these are where rounds two to four start. */
const OPERATIONS_PER_BLOCK = 64;
const SECOND_ROUND_START = 16;
const THIRD_ROUND_START = 32;
const FOURTH_ROUND_START = 48;
/** Which message word operation `i` reads: (5i + 1), (3i + 5) and 7i, mod 16, in rounds two to four. */
const SECOND_ROUND_WORD_STEP = 5;
const THIRD_ROUND_WORD_STEP = 3;
const THIRD_ROUND_WORD_OFFSET = 5;
const FOURTH_ROUND_WORD_STEP = 7;
/** Each round cycles through four of ROTATE_AMOUNTS. */
const SHIFTS_PER_ROUND = 4;
/** The digest is written as hex text. */
const HEX_RADIX = 16;

// biome-ignore lint/style/noMagicNumbers: RFC 1321's per-round rotate amounts, a table from the spec.
const ROTATE_AMOUNTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const K = Array.from(
    { length: OPERATIONS_PER_BLOCK },
    (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * UINT32_RANGE) >>> 0
);

export function md5Hex(data: Uint8Array | string): string {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    // Pad: 0x80, zeros to 56 mod 64, then the bit length (64-bit little endian).
    const padded = new Uint8Array(((bytes.length + LENGTH_FIELD_BYTES) >> 6) * BLOCK_BYTES + BLOCK_BYTES);
    padded.set(bytes);
    padded[bytes.length] = PADDING_START_BYTE;
    const view = new DataView(padded.buffer);
    const bits = bytes.length * BITS_PER_BYTE;
    view.setUint32(padded.length - LENGTH_FIELD_BYTES, bits >>> 0, true);
    view.setUint32(padded.length - WORD_BYTES, Math.floor(bits / UINT32_RANGE), true);
    let a0 = 0x67452301,
        b0 = 0xefcdab89,
        c0 = 0x98badcfe,
        d0 = 0x10325476;
    const m = new Uint32Array(WORDS_PER_BLOCK);
    for (let off = 0; off < padded.length; off += BLOCK_BYTES) {
        for (let i = 0; i < WORDS_PER_BLOCK; i++) m[i] = view.getUint32(off + i * WORD_BYTES, true);
        let a = a0,
            b = b0,
            c = c0,
            d = d0;
        for (let i = 0; i < OPERATIONS_PER_BLOCK; i++) {
            let f: number, g: number;
            if (i < SECOND_ROUND_START) {
                f = (b & c) | (~b & d);
                g = i;
            } else if (i < THIRD_ROUND_START) {
                f = (d & b) | (~d & c);
                g = (SECOND_ROUND_WORD_STEP * i + 1) % WORDS_PER_BLOCK;
            } else if (i < FOURTH_ROUND_START) {
                f = b ^ c ^ d;
                g = (THIRD_ROUND_WORD_STEP * i + THIRD_ROUND_WORD_OFFSET) % WORDS_PER_BLOCK;
            } else {
                f = c ^ (b | ~d);
                g = (FOURTH_ROUND_WORD_STEP * i) % WORDS_PER_BLOCK;
            }
            const roundConstant = K[i];
            const messageWord = m[g];
            const shift = ROTATE_AMOUNTS[(i >> 4) * SHIFTS_PER_ROUND + (i % SHIFTS_PER_ROUND)];
            // Checked inline, not with elementAt (a call per round): the indexes never leave their tables.
            if (roundConstant === undefined || messageWord === undefined || shift === undefined) {
                throw new RangeError(`MD5 round ${i} read past its tables.`);
            }
            const sum = (a + f + roundConstant + messageWord) >>> 0;
            a = d;
            d = c;
            c = b;
            b = (b + ((sum << shift) | (sum >>> (WORD_BITS - shift)))) >>> 0;
        }
        a0 = (a0 + a) >>> 0;
        b0 = (b0 + b) >>> 0;
        c0 = (c0 + c) >>> 0;
        d0 = (d0 + d) >>> 0;
    }
    let hex = "";
    for (const v of [a0, b0, c0, d0]) {
        for (let i = 0; i < WORD_BYTES; i++) {
            hex += ((v >>> (i * BITS_PER_BYTE)) & 0xff).toString(HEX_RADIX).padStart(2, "0");
        }
    }
    return hex;
}
