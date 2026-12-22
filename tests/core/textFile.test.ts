import { describe, expect, it } from "vitest";
import { decodeTextFile, textFileEncoding } from "@/core/textFile";

const SKIN_INI = "[General]\r\nName: 蜜柑\r\n";

/** UTF-16 bytes of `text`, with its byte order mark first. */
function utf16(text: string, littleEndian: boolean): Uint8Array {
    const withMark = `﻿${text}`;
    const view = new DataView(new ArrayBuffer(withMark.length * 2));
    for (let unit = 0; unit < withMark.length; unit++)
        view.setUint16(unit * 2, withMark.charCodeAt(unit), littleEndian);
    return new Uint8Array(view.buffer);
}

describe("osu! text files (lazer's LineBufferedReader)", () => {
    it("reads UTF-16 when a byte order mark says so, in either byte order", () => {
        expect(textFileEncoding(utf16(SKIN_INI, true))).toBe("utf-16le");
        expect(textFileEncoding(utf16(SKIN_INI, false))).toBe("utf-16be");
        expect(decodeTextFile(utf16(SKIN_INI, true))).toBe(SKIN_INI);
        expect(decodeTextFile(utf16(SKIN_INI, false))).toBe(SKIN_INI);
    });

    it("reads UTF-8 otherwise, dropping a UTF-8 byte order mark", () => {
        const plain = new TextEncoder().encode(SKIN_INI);
        const withMark = new TextEncoder().encode(`﻿${SKIN_INI}`);
        expect(textFileEncoding(plain)).toBe("utf-8");
        expect(decodeTextFile(plain)).toBe(SKIN_INI);
        expect(decodeTextFile(withMark)).toBe(SKIN_INI);
    });

    it("reads an empty or one-byte file as UTF-8", () => {
        expect(decodeTextFile(new Uint8Array())).toBe("");
        expect(decodeTextFile(new TextEncoder().encode("x"))).toBe("x");
    });

    it("finds the mark in a view into a larger buffer", () => {
        const padded = new Uint8Array(3 + utf16(SKIN_INI, true).byteLength);
        padded.set(utf16(SKIN_INI, true), 3);
        expect(decodeTextFile(padded.subarray(3))).toBe(SKIN_INI);
    });
});
