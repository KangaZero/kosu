import { zlibSync } from "fflate";
import type { Raster } from "@/skin/kosu/raster";

/** The 8-byte PNG file signature. */
// biome-ignore lint/style/noMagicNumbers: fixed bytes from the PNG specification (section 5.2).
const PNG_SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** The CRC-32 table folds in one bit per step, over a byte's bits. */
const BITS_PER_BYTE = 8;
/** CRC-32 table entries: one per byte value. */
const CRC_TABLE_SIZE = 256;
/** A chunk is its data length (u32), a 4-byte type, the data, then a CRC (u32) over type and data. */
const CHUNK_TYPE_OFFSET = 4;
const CHUNK_TYPE_LENGTH = 4;
const CHUNK_CRC_LENGTH = 4;
const CHUNK_DATA_OFFSET = CHUNK_TYPE_OFFSET + CHUNK_TYPE_LENGTH;
const CHUNK_OVERHEAD = CHUNK_DATA_OFFSET + CHUNK_CRC_LENGTH;
/** Pixels are RGBA, one byte per channel. */
const BYTES_PER_PIXEL = 4;
/** IHDR: width (u32) at 0, height (u32) at 4, then bit depth and colour type (6 = RGBA) bytes; 13 bytes in all. */
const IHDR_LENGTH = 13;
const IHDR_HEIGHT_OFFSET = 4;
const IHDR_BIT_DEPTH = 8;
const IHDR_COLOR_TYPE_RGBA = 6;

/** CRC-32 (PNG chunk checksums). */
const CRC_TABLE = (() => {
    const t = new Uint32Array(CRC_TABLE_SIZE);
    for (let n = 0; n < CRC_TABLE_SIZE; n++) {
        let c = n;
        for (let k = 0; k < BITS_PER_BYTE; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    // `?? 0` only satisfies the checker: the index is masked to the table's 256 entries.
    for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(CHUNK_OVERHEAD + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    for (let i = 0; i < CHUNK_TYPE_LENGTH; i++) out[CHUNK_TYPE_OFFSET + i] = type.charCodeAt(i);
    out.set(data, CHUNK_DATA_OFFSET);
    view.setUint32(
        CHUNK_DATA_OFFSET + data.length,
        crc32(out.subarray(CHUNK_TYPE_OFFSET, CHUNK_DATA_OFFSET + data.length))
    );
    return out;
}

/**
 * An RGBA PNG of a raster (straight alpha, as image files have). Rows use
 * the Sub filter, which suits these smooth shapes; output is deterministic.
 */
export function encodePng(r: Raster): Uint8Array {
    const { width: w, height: h } = r;
    const px = r.rgba8(false);
    const rowBytes = w * BYTES_PER_PIXEL;
    const raw = new Uint8Array(h * (rowBytes + 1));
    for (let y = 0; y < h; y++) {
        const o = y * (rowBytes + 1);
        raw[o] = 1; // Sub
        for (let i = 0; i < rowBytes; i++) {
            const value = px[y * rowBytes + i];
            const leftValue = i >= BYTES_PER_PIXEL ? px[y * rowBytes + i - BYTES_PER_PIXEL] : 0;
            // Checked inline, not with elementAt (a call per byte): rgba8 returns exactly w × h × 4 bytes.
            if (value === undefined || leftValue === undefined)
                throw new RangeError(`Byte ${i} of row ${y} is out of range.`);
            raw[o + 1 + i] = (value - leftValue) & 0xff;
        }
    }
    const ihdr = new Uint8Array(IHDR_LENGTH);
    const v = new DataView(ihdr.buffer);
    v.setUint32(0, w);
    v.setUint32(IHDR_HEIGHT_OFFSET, h);
    ihdr[8] = IHDR_BIT_DEPTH;
    ihdr[9] = IHDR_COLOR_TYPE_RGBA;
    const parts = [
        PNG_SIGNATURE,
        chunk("IHDR", ihdr),
        chunk("IDAT", zlibSync(raw, { level: 9 })),
        chunk("IEND", new Uint8Array(0)),
    ];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) {
        out.set(p, o);
        o += p.length;
    }
    return out;
}
