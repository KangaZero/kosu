/**
 * Text files from osu! archives (skin.ini, .osu), decoded as lazer's
 * LineBufferedReader decodes them: `new StreamReader(stream, Encoding.UTF8,
 * detectEncodingFromByteOrderMarks: true)`. The files carry no encoding
 * setting, so only a byte order mark (U+FEFF as the first character) can
 * say otherwise: UTF-16 when its two bytes read as U+FEFF in either byte
 * order, else UTF-8, which also drops a UTF-8 BOM (EF BB BF).
 *
 * .NET also recognises UTF-32 marks; TextDecoder has no UTF-32, and no
 * osu! file is known to use it, so those read as UTF-16 (little-endian
 * FF FE 00 00 starts like UTF-16's FF FE) and come out garbled.
 * Legacy code pages (Shift-JIS, CP1251…) have no mark and read as UTF-8
 * with replacement characters, as in lazer.
 */

/** The byte order mark's code point (U+FEFF). */
const BYTE_ORDER_MARK = "﻿".charCodeAt(0);
/** A UTF-16 BOM is one 16-bit unit. */
const UTF16_BOM_BYTES = Uint16Array.BYTES_PER_ELEMENT;

/** The encoding a file's byte order mark names, UTF-8 without one. */
export function textFileEncoding(bytes: Uint8Array): "utf-8" | "utf-16le" | "utf-16be" {
    if (bytes.byteLength < UTF16_BOM_BYTES) return "utf-8";
    const firstUnit = new DataView(bytes.buffer, bytes.byteOffset, UTF16_BOM_BYTES);
    if (firstUnit.getUint16(0, true) === BYTE_ORDER_MARK) return "utf-16le";
    if (firstUnit.getUint16(0, false) === BYTE_ORDER_MARK) return "utf-16be";
    return "utf-8";
}

/** Decodes an osu! text file; TextDecoder drops the BOM it was told about. */
export function decodeTextFile(bytes: Uint8Array): string {
    return new TextDecoder(textFileEncoding(bytes)).decode(bytes);
}
