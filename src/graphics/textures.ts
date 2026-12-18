import { Texture } from "pixi.js";
import { LruCache } from "@/core/LruCache";

/** The longest side (px) a TextureCache load decodes to by default, smaller than a one-off decode's. */
const CACHED_TEXTURE_MAX_SIZE = 1024;

/**
 * Decode an image Blob into a texture without touching the DOM. The
 * texture owns the ImageBitmap; destroy(true) releases it.
 */
export async function textureFromBlob(blob: Blob, maxSize = 2048): Promise<Texture | null> {
    try {
        let bitmap = await createImageBitmap(blob);
        if (bitmap.width > maxSize || bitmap.height > maxSize) {
            const s = maxSize / Math.max(bitmap.width, bitmap.height);
            const scaled = await createImageBitmap(bitmap, {
                resizeWidth: Math.round(bitmap.width * s),
                resizeHeight: Math.round(bitmap.height * s),
                resizeQuality: "high",
            });
            bitmap.close();
            bitmap = scaled;
        }
        const tex = Texture.from(bitmap);
        tex.source.autoGenerateMipmaps = false;
        return tex;
    } catch (e) {
        console.warn("image decode failed", e);
        return null;
    }
}

/**
 * Fetch a CORS-enabled image URL into a texture. Only hosts that send
 * Access-Control-Allow-Origin can be textured by WebGL/WebGPU (Sayobot's
 * CDN does; assets.ppy.sh does not).
 */
export async function textureFromUrl(url: string, signal?: AbortSignal, maxSize = 2048): Promise<Texture | null> {
    try {
        const res = await fetch(url, { mode: "cors", signal: signal ?? null });
        if (!res.ok) return null;
        const blob = await res.blob();
        if (signal?.aborted) return null;
        return textureFromBlob(blob, maxSize);
    } catch {
        return null;
    }
}

/**
 * Small LRU of remote textures (beatmap covers) shared across screens,
 * so scrolling a listing back and forth doesn't refetch/re-upload.
 */
export class TextureCache {
    private readonly settled = new Map<string, Texture | null>();
    /**
     * Evicting only drops our reference: a sprite may still display the
     * texture. Pixi's texture GC unloads GPU memory for textures that stop
     * rendering, and JS GC reclaims the bitmap once nothing references it.
     */
    private readonly loads: LruCache<string, Promise<Texture | null>>;

    constructor(capacity: number) {
        this.loads = new LruCache(capacity, (url) => this.settled.delete(url));
    }

    get(
        url: string,
        load: () => Promise<Texture | null> = () => textureFromUrl(url, undefined, CACHED_TEXTURE_MAX_SIZE)
    ): Promise<Texture | null> {
        const hit = this.loads.get(url);
        if (hit) return hit;
        const p = load().then((t) => {
            this.settled.set(url, t);
            return t;
        });
        this.loads.set(url, p);
        return p;
    }

    /** Synchronous peek for already-loaded textures. */
    peek(url: string): Texture | null | undefined {
        return this.settled.get(url);
    }
}
