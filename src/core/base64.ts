/**
 * Base64 for binary data, and `data:` URLs built from it: how a picture
 * travels inside a JSON file.
 *
 * `Uint8Array.prototype.toBase64` / `Uint8Array.fromBase64` (TC39
 * "Uint8Array to/from base64") are Baseline newly available (Chrome 140,
 * Firefox 133, Safari 18.2), so each is feature-detected; older browsers
 * take `btoa` / `atob` over a binary string built in chunks (one
 * `String.fromCharCode` call per chunk stays under the engine's argument limit).
 */

/** Bytes per `String.fromCharCode` call in the fallback encoder (well under every engine's argument cap). */
const ENCODE_CHUNK_BYTES = 0x8000;

/** The native codecs, typed as optional because older browsers lack them. */
const nativeToBase64: ((this: Uint8Array) => string) | undefined = Uint8Array.prototype.toBase64;
const nativeFromBase64: ((text: string) => Uint8Array<ArrayBuffer>) | undefined =
    Uint8Array.fromBase64?.bind(Uint8Array);

/** The base64 alphabet with `=` padding (RFC 4648 §4), whole string. */
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

/** `bytes` as base64 text (RFC 4648 §4, padded). */
export function bytesToBase64(bytes: Uint8Array): string {
    if (nativeToBase64) return nativeToBase64.call(bytes);
    let binary = "";
    for (let start = 0; start < bytes.length; start += ENCODE_CHUNK_BYTES) {
        binary += String.fromCharCode(...bytes.subarray(start, start + ENCODE_CHUNK_BYTES));
    }
    return btoa(binary);
}

/** The bytes `text` encodes, or null when it isn't base64. */
export function base64ToBytes(text: string): Uint8Array<ArrayBuffer> | null {
    if (!BASE64_PATTERN.test(text)) return null;
    try {
        if (nativeFromBase64) return nativeFromBase64(text);
        return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
    } catch {
        // Wrong length or misplaced padding: both decoders throw a SyntaxError.
        return null;
    }
}

/** `blob` as a `data:<type>;base64,…` URL. */
export async function blobToDataUrl(blob: Blob): Promise<string> {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return `data:${blob.type};base64,${bytesToBase64(bytes)}`;
}

/** A base64 `data:` URL's media type and payload. */
const BASE64_DATA_URL_PATTERN = /^data:([a-z]+\/[a-z0-9.+-]+);base64,(.*)$/s;

/** The blob a base64 `data:` URL holds, or null when it isn't one. */
export function dataUrlToBlob(url: string): Blob | null {
    const match = BASE64_DATA_URL_PATTERN.exec(url);
    const [, type, payload] = match ?? [];
    if (type === undefined || payload === undefined) return null;
    const bytes = base64ToBytes(payload);
    return bytes ? new Blob([bytes], { type }) : null;
}
