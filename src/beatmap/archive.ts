/**
 * Read-only .osz (zip) access backed by fflate.
 *
 * Opening only walks the central directory; entries are inflated one at a
 * time on demand, so pulling a .osu file out of a 20 MB set with a video
 * never touches the video bytes. Entries of WORKER_MIN_SIZE and up are
 * inflated in a worker (fflate's own `unzip` inflates barely-compressed
 * entries, i.e. every mp3 and jpg, on the main thread: 40 ms for a 6 MB
 * song on a fast laptop, several frames on a slow one); small ones
 * synchronously.
 */
import { inflate, inflateSync, type UnzipFileInfo, unzip, unzipSync } from "fflate";
import { elementAt } from "@/core/typeHelpers";

/** Entries of this many kilobytes and up (uncompressed) are inflated off the main thread. */
const WORKER_MIN_KILOBYTES = 256;
/** Bytes per (binary) kilobyte. */
const BYTES_PER_KILOBYTE = 1024;
/** WORKER_MIN_KILOBYTES in bytes. */
export const WORKER_MIN_SIZE = WORKER_MIN_KILOBYTES * BYTES_PER_KILOBYTE;

const AUDIO_EXT = /\.(mp3|ogg|oga|wav|flac|m4a|opus|aac)$/i;
const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp)$/i;

const MIME: Record<string, string> = {
    mp3: "audio/mpeg",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    wav: "audio/wav",
    flac: "audio/flac",
    m4a: "audio/mp4",
    opus: "audio/ogg",
    aac: "audio/aac",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    bmp: "image/bmp",
    mp4: "video/mp4",
    m4v: "video/x-m4v",
    mov: "video/quicktime",
    webm: "video/webm",
    ogv: "video/ogg",
    avi: "video/x-msvideo",
    mkv: "video/x-matroska",
    flv: "video/x-flv",
    osu: "text/plain",
    osb: "text/plain",
    txt: "text/plain",
};

export function mimeForFile(name: string): string {
    const dot = name.lastIndexOf(".");
    return (dot !== -1 && MIME[name.slice(dot + 1).toLowerCase()]) || "application/octet-stream";
}

export interface FindOptions {
    /** Match ignoring case (default true). */
    caseInsensitive?: boolean;
    /** Fall back to matching the file name without folders (default true). */
    basenameFallback?: boolean;
}

interface Entry {
    /** Name as fflate reports it (used to select the entry). */
    raw: string;
    /** Display name (re-decoded as UTF-8 or CP437, '/' separators). */
    name: string;
    size: number;
    /** Where its data is, from the central directory (null: let fflate find it). */
    loc: EntryLocation | null;
}

export interface EntryLocation {
    /** 0 stored, 8 deflated. */
    method: number;
    compressedSize: number;
    /** Offset of the entry's local file header. */
    headerOffset: number;
}

const normalizePath = (s: string): string => s.replace(/\\/g, "/").replace(/^\.?\//, "");
/** macOS zips add a resource fork per file under this folder ("__MACOSX/Skin/._hitcircle.png"). */
const MAC_RESOURCE_FORK_FOLDER = "__MACOSX/";

/** An archive's real files: "/"-separated paths, without folder entries or macOS resource forks. */
export function archiveFilePaths(files: readonly string[]): string[] {
    return files.map(normalizePath).filter((path) => !path.endsWith("/") && !path.startsWith(MAC_RESOURCE_FORK_FOLDER));
}
const basename = (s: string): string => {
    const n = normalizePath(s);
    const i = n.lastIndexOf("/");
    return i === -1 ? n : n.slice(i + 1);
};

export class OszArchive {
    readonly files: string[];
    private readonly data: Uint8Array;
    private readonly entries: Map<string, Entry>;

    private constructor(data: Uint8Array, entries: Entry[]) {
        this.data = data;
        this.entries = new Map(entries.map((e) => [e.name, e]));
        this.files = entries.map((e) => e.name);
    }

    static async open(input: Blob | ArrayBuffer | Uint8Array): Promise<OszArchive> {
        let data: Uint8Array;
        if (input instanceof Uint8Array) data = input;
        else if (input instanceof ArrayBuffer) data = new Uint8Array(input);
        else data = new Uint8Array(await input.arrayBuffer());

        const entries: Entry[] = [];
        let index = 0;
        let locs: EntryLocation[] | null = null;
        try {
            // fflate lists in central directory order, so our own walk lines up by index.
            locs = centralDirectory(data);
            // A filter that rejects everything lists the directory without inflating.
            unzipSync(data, {
                filter: (f: UnzipFileInfo) => {
                    const loc = locs?.[index++] ?? null;
                    if (!f.name.endsWith("/")) {
                        entries.push({
                            raw: f.name,
                            name: normalizePath(decodeName(f.name)),
                            size: f.originalSize,
                            loc,
                        });
                    }
                    return false;
                },
            });
        } catch (e) {
            throw new Error(`Not a valid .osz/.zip archive (${e instanceof Error ? e.message : String(e)})`);
        }
        if (locs && locs.length !== index) for (const e of entries) e.loc = null;
        return new OszArchive(data, entries);
    }

    /** Resolve a file name as written in a .osu file to an archive entry name. */
    find(name: string, opts: FindOptions = {}): string | null {
        const want = normalizePath(name);
        if (this.entries.has(want)) return want;
        const ci = opts.caseInsensitive ?? true;
        if (ci) {
            const lower = want.toLowerCase();
            for (const f of this.files) if (f.toLowerCase() === lower) return f;
        }
        if (opts.basenameFallback ?? true) {
            const base = ci ? basename(want).toLowerCase() : basename(want);
            for (const f of this.files) {
                const b = ci ? basename(f).toLowerCase() : basename(f);
                if (b === base) return f;
            }
        }
        return null;
    }

    has(name: string): boolean {
        return this.find(name) !== null;
    }

    osuFiles(): string[] {
        return this.files.filter((f) => /\.osu$/i.test(f));
    }

    /** Audio file referenced by a map, tolerating renames and re-encodes. */
    findAudio(filename: string): string | null {
        if (filename) {
            const hit = this.find(filename);
            if (hit) return hit;
        }
        return this.files.find((f) => AUDIO_EXT.test(f)) ?? null;
    }

    /** Background image referenced by a map; falls back to the only image in the set. */
    findImage(filename: string): string | null {
        if (filename) {
            const hit = this.find(filename);
            if (hit) return hit;
        }
        const images = this.files.filter((f) => IMAGE_EXT.test(f));
        return images.length === 1 ? elementAt(images, 0) : null;
    }

    sizeOf(name: string): number {
        return this.entries.get(this.find(name) ?? "")?.size ?? 0;
    }

    async readBytes(name: string): Promise<Uint8Array> {
        const resolved = this.find(name);
        const entry = resolved ? this.entries.get(resolved) : undefined;
        if (!entry) throw new Error(`File not found in archive: ${name}`);
        if (entry.loc && entry.size >= WORKER_MIN_SIZE) {
            try {
                return await inflateEntry(this.data, entry.loc, entry.size);
            } catch (e) {
                console.warn(`archive: worker inflate of ${name} failed, retrying in place`, e);
            }
        }
        const raw = entry.raw;
        return new Promise<Uint8Array>((resolve, reject) => {
            unzip(this.data, { filter: (f) => f.name === raw }, (err, files) => {
                if (err) {
                    reject(new Error(`Could not extract ${name}: ${err.message}`));
                    return;
                }
                const out = files[raw];
                if (!out) reject(new Error(`Could not extract ${name}`));
                else resolve(out);
            });
        });
    }

    async readText(name: string): Promise<string> {
        return new TextDecoder("utf-8").decode(await this.readBytes(name));
    }

    async readBlob(name: string, mime?: string): Promise<Blob> {
        const bytes = await this.readBytes(name);
        return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime ?? mimeForFile(name) });
    }
}

// ---------------------------------------------------------------------------
// Entry data
// ---------------------------------------------------------------------------

/** Zip header fields are little-endian (DataView's `littleEndian` argument). */
const LITTLE_ENDIAN = true;
/** Bytes in a zip record signature, the first field of every header. */
const SIGNATURE_SIZE = 4;
/**
 * The zip records this reader uses (PKWARE APPNOTE.TXT, 4.3): each one's
 * signature, its fixed size before any variable-length fields, and the
 * byte offsets of the fields read from it.
 */
const END_RECORD = { signature: 0x06054b50, size: 22, entryCount: 10, directoryOffset: 16 } as const;
const CENTRAL_ENTRY = {
    signature: 0x02014b50,
    size: 46,
    method: 10,
    compressedSize: 20,
    nameLength: 28,
    extraLength: 30,
    commentLength: 32,
    localHeaderOffset: 42,
} as const;
const LOCAL_HEADER = { signature: 0x04034b50, size: 30, nameLength: 26, extraLength: 28 } as const;
/** The longest archive comment, which may follow the end record. */
const MAX_COMMENT_LENGTH = 0xffff;
/** zip64 archives put these in the 16- and 32-bit fields they moved elsewhere. */
const ZIP64_MARKER_16 = 0xffff;
const ZIP64_MARKER_32 = 0xffffffff;
const STORED_METHOD = 0;
const DEFLATE_METHOD = 8;

/** A view for reading header fields from the archive bytes (which may be a slice of a larger buffer). */
const headerView = (data: Uint8Array): DataView => new DataView(data.buffer, data.byteOffset, data.byteLength);

/**
 * Data locations of every central directory entry, in order; null for
 * archives this simple reader doesn't handle (zip64, no end record), which
 * then go through fflate alone.
 */
export function centralDirectory(data: Uint8Array): EntryLocation[] | null {
    // DataView throws past the end, but no read here can get there: the end
    // record scan starts the record's size before the end, and each central
    // entry must fit its fixed bytes before any of them is read.
    const view = headerView(data);
    const uint16At = (offset: number): number => view.getUint16(offset, LITTLE_ENDIAN);
    const uint32At = (offset: number): number => view.getUint32(offset, LITTLE_ENDIAN);
    let endRecordOffset = data.length - END_RECORD.size;
    // The end record sits before a comment of up to MAX_COMMENT_LENGTH bytes (one byte of slack kept).
    const stop = Math.max(0, data.length - (END_RECORD.size + MAX_COMMENT_LENGTH + 1));
    while (endRecordOffset >= stop && uint32At(endRecordOffset) !== END_RECORD.signature) endRecordOffset--;
    if (endRecordOffset < stop) return null;
    const count = uint16At(endRecordOffset + END_RECORD.entryCount);
    let entryOffset = uint32At(endRecordOffset + END_RECORD.directoryOffset);
    if (count === ZIP64_MARKER_16 || entryOffset === ZIP64_MARKER_32) return null;
    const out: EntryLocation[] = [];
    for (let entryIndex = 0; entryIndex < count; entryIndex++) {
        if (entryOffset + CENTRAL_ENTRY.size > data.length || uint32At(entryOffset) !== CENTRAL_ENTRY.signature)
            return null;
        const compressedSize = uint32At(entryOffset + CENTRAL_ENTRY.compressedSize);
        const headerOffset = uint32At(entryOffset + CENTRAL_ENTRY.localHeaderOffset);
        if (compressedSize === ZIP64_MARKER_32 || headerOffset === ZIP64_MARKER_32) return null;
        out.push({ method: uint16At(entryOffset + CENTRAL_ENTRY.method), compressedSize, headerOffset });
        entryOffset +=
            CENTRAL_ENTRY.size +
            uint16At(entryOffset + CENTRAL_ENTRY.nameLength) +
            uint16At(entryOffset + CENTRAL_ENTRY.extraLength) +
            uint16At(entryOffset + CENTRAL_ENTRY.commentLength);
    }
    return out;
}

/** An entry's bytes, inflated in a worker (only its compressed bytes are copied there). */
function inflateEntry(data: Uint8Array, loc: EntryLocation, size: number): Promise<Uint8Array> {
    // DataView throws past the end, so a header the archive cuts short is
    // rejected before it is read: as a bad header when its signature is cut,
    // as an entry past the end when the rest of the fixed header is.
    const view = headerView(data);
    const { headerOffset } = loc;
    const hasSignature =
        headerOffset + SIGNATURE_SIZE <= data.length &&
        view.getUint32(headerOffset, LITTLE_ENDIAN) === LOCAL_HEADER.signature;
    if (!hasSignature) return Promise.reject(new Error("bad local header"));
    if (headerOffset + LOCAL_HEADER.size > data.length) return Promise.reject(new Error("entry past end of archive"));
    const start =
        headerOffset +
        LOCAL_HEADER.size +
        view.getUint16(headerOffset + LOCAL_HEADER.nameLength, LITTLE_ENDIAN) +
        view.getUint16(headerOffset + LOCAL_HEADER.extraLength, LITTLE_ENDIAN);
    const end = start + loc.compressedSize;
    if (end > data.length) return Promise.reject(new Error("entry past end of archive"));
    if (loc.method === STORED_METHOD) return Promise.resolve(data.slice(start, end));
    if (loc.method !== DEFLATE_METHOD) return Promise.reject(new Error(`compression method ${loc.method}`));
    return new Promise((resolve, reject) => {
        try {
            inflate(data.slice(start, end), { size, consume: true }, (err, out) => (err ? reject(err) : resolve(out)));
        } catch (workerError) {
            // No workers here (CSP, old runtime): inflate in place.
            console.error("[archive] worker inflate failed; inflating on the main thread", workerError);
            try {
                resolve(inflateSync(data.subarray(start, end), { out: new Uint8Array(size) }));
            } catch (inflateError) {
                reject(inflateError instanceof Error ? inflateError : new Error(String(inflateError)));
            }
        }
    });
}

// ---------------------------------------------------------------------------
// File name decoding
// ---------------------------------------------------------------------------

/** The largest char code fflate's one-char-per-byte latin1 decoding produces. */
const LATIN1_MAX = 255;
/** The first byte past ASCII, where CP437_HIGH starts. */
const FIRST_NON_ASCII = 128;
const CP437_HIGH =
    "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ";

/**
 * fflate decodes names without the UTF-8 flag as latin1, i.e. one char per
 * byte. osu! (and most zip tools) write UTF-8 regardless of the flag, so
 * try UTF-8 first and fall back to the zip spec's CP437.
 */
export function decodeName(name: string): string {
    let ascii = true;
    for (let i = 0; i < name.length; i++) {
        const c = name.charCodeAt(i);
        if (c > LATIN1_MAX) return name; // fflate already decoded UTF-8 (flag set)
        if (c >= FIRST_NON_ASCII) ascii = false;
    }
    if (ascii) return name;
    const bytes = new Uint8Array(name.length);
    for (let i = 0; i < name.length; i++) bytes[i] = name.charCodeAt(i);
    try {
        return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
        let out = "";
        for (const b of bytes) out += b < FIRST_NON_ASCII ? String.fromCharCode(b) : CP437_HIGH[b - FIRST_NON_ASCII];
        return out;
    }
}
