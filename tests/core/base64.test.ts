import { afterEach, describe, expect, it, vi } from "vitest";
import { base64ToBytes, blobToDataUrl, bytesToBase64, dataUrlToBlob } from "@/core/base64";

/** Every byte value, twice over: more than one fallback chunk would hold if the chunk were tiny. */
const EVERY_BYTE = Uint8Array.from({ length: 512 }, (_unused, index) => index % 256);
/** Bigger than the fallback's 32 KiB chunk, so the chunk loop runs more than once. */
const LARGE_LENGTH = 100_000;

describe("bytesToBase64 / base64ToBytes", () => {
    it("round-trips every byte value", () => {
        expect(base64ToBytes(bytesToBase64(EVERY_BYTE))).toEqual(EVERY_BYTE);
    });

    it("writes RFC 4648 text with padding", () => {
        expect(bytesToBase64(new TextEncoder().encode("kosu"))).toBe("a29zdQ==");
    });

    it("refuses text that isn't base64 instead of throwing", () => {
        expect(base64ToBytes("not base64!")).toBeNull();
        expect(base64ToBytes("a29zdQ=x")).toBeNull();
    });
});

describe("the fallback for browsers without Uint8Array base64", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.resetModules();
    });

    it("encodes and decodes the same as the native methods, across several chunks", async () => {
        const large = Uint8Array.from({ length: LARGE_LENGTH }, (_unused, index) => (index * 7) % 256);
        const native = bytesToBase64(large);
        const nativeToBase64 = Object.getOwnPropertyDescriptor(Uint8Array.prototype, "toBase64");
        const nativeFromBase64 = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
        Reflect.deleteProperty(Uint8Array.prototype, "toBase64");
        Reflect.deleteProperty(Uint8Array, "fromBase64");
        try {
            vi.resetModules();
            const fallback = await import("@/core/base64");
            expect(fallback.bytesToBase64(large)).toBe(native);
            expect(fallback.base64ToBytes(native)).toEqual(large);
            expect(fallback.base64ToBytes("a29zdQ=x")).toBeNull();
        } finally {
            if (nativeToBase64) Object.defineProperty(Uint8Array.prototype, "toBase64", nativeToBase64);
            if (nativeFromBase64) Object.defineProperty(Uint8Array, "fromBase64", nativeFromBase64);
        }
    });
});

describe("data URLs", () => {
    it("carry a blob's type and bytes there and back", async () => {
        const blob = new Blob([EVERY_BYTE], { type: "image/png" });
        const url = await blobToDataUrl(blob);
        expect(url.startsWith("data:image/png;base64,")).toBe(true);
        const back = dataUrlToBlob(url);
        expect(back?.type).toBe("image/png");
        expect(new Uint8Array(await (back ?? new Blob()).arrayBuffer())).toEqual(EVERY_BYTE);
    });

    it("refuses anything that isn't a base64 data URL", () => {
        expect(dataUrlToBlob("https://example.com/a.png")).toBeNull();
        expect(dataUrlToBlob("data:image/png,plain")).toBeNull();
        expect(dataUrlToBlob("data:image/png;base64,***")).toBeNull();
    });
});
