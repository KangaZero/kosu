/** Bundle size of a built dist/: every shipped code file raw, gzipped and brotli'd at maximum settings. */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

/** Code the browser downloads and parses. Source maps and the zipped asset packs are left out. */
const CODE_FILE = /\.(?:js|css|html)$/;
/** Rolldown's content hash (`index-BIoHCHqu.js`), dropped so the same chunk lines up across refs. */
const CONTENT_HASH = /-[\w-]{8}(?=\.(?:js|css)$)/;

export interface CompressedSize {
    readonly raw: number;
    readonly gzip: number;
    readonly brotli: number;
}

const compressedSize = (bytes: Buffer): CompressedSize => ({
    raw: bytes.byteLength,
    gzip: gzipSync(bytes, { level: constants.Z_BEST_COMPRESSION }).byteLength,
    brotli: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY } })
        .byteLength,
});

const addSizes = (first: CompressedSize, second: CompressedSize): CompressedSize => ({
    raw: first.raw + second.raw,
    gzip: first.gzip + second.gzip,
    brotli: first.brotli + second.brotli,
});

export const ZERO_SIZE: CompressedSize = { raw: 0, gzip: 0, brotli: 0 };

/**
 * Sizes keyed by path inside dist/ with the content hash removed. Chunks
 * that share a name once the hash is gone are summed under that name.
 */
export function measureDist(distDirectory: string): Map<string, CompressedSize> {
    const sizes = new Map<string, CompressedSize>();
    for (const entry of readdirSync(distDirectory, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile() || !CODE_FILE.test(entry.name)) continue;
        const path = join(entry.parentPath, entry.name);
        const label = relative(distDirectory, path).replace(CONTENT_HASH, "");
        sizes.set(label, addSizes(sizes.get(label) ?? ZERO_SIZE, compressedSize(readFileSync(path))));
    }
    return sizes;
}

export const totalSize = (sizes: ReadonlyMap<string, CompressedSize>): CompressedSize =>
    [...sizes.values()].reduce(addSizes, ZERO_SIZE);
