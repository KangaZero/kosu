/**
 * A beatmap set's art: the library's own image when the set is imported,
 * else its online cover. One home for which picture, at what size and in
 * which format, so every screen shares one decode per set and size.
 */
import type { Texture } from "pixi.js";
import type { Game } from "@/app/Game";
import type { BeatmapLibrary, LibrarySet } from "@/beatmap/Library";
import { textureFromBlob, textureFromUrl } from "@/graphics/textures";
import { type CoverFormat, coverUrl } from "@/online/providers";

/** Where the art is shown, which sets its resolution. */
export type ArtSize = "thumbnail" | "panel" | "screen";

/** Longest side each size is decoded at. */
const ART_MAX_SIZE: Readonly<Record<ArtSize, number>> = {
    /** Carousel panels and dialogs (the library stores a thumbnail this size). */
    thumbnail: 512,
    /** Info wedge, loader card, now-playing card. */
    panel: 1280,
    /** The full-screen background. */
    screen: 2048,
};

/** One format for the online fallback, so a set's cover is downloaded once. */
const COVER_FORMAT: CoverFormat = "jpg";

/** A library set (its own image, else its cover), or an online set id alone (its cover). */
export type ArtSource = Pick<LibrarySet, "key" | "onlineSetId"> | { readonly key: null; readonly onlineSetId: number };

/** An online set that isn't in the library. */
export function onlineArt(onlineSetId: number): ArtSource {
    return { key: null, onlineSetId };
}

/** Names a source's art in caches and the background stack. */
export type ArtKey = `set:${string}` | `online:${number}`;

/** `set:<library key>` for an imported set, `online:<id>` otherwise. */
export function artKey(source: ArtSource): ArtKey {
    return source.key !== null ? `set:${source.key}` : `online:${source.onlineSetId}`;
}

/** A fresh texture of the art (the caller owns it), or null when there is none. */
export async function loadBeatmapArt(
    library: BeatmapLibrary,
    source: ArtSource,
    size: ArtSize,
    signal: AbortSignal | undefined
): Promise<Texture | null> {
    const maxSize = ART_MAX_SIZE[size];
    if (source.key !== null) {
        const image =
            size === "thumbnail" ? await library.getThumbnail(source.key) : await library.getBackground(source.key);
        if (signal?.aborted) return null;
        if (image) return textureFromBlob(image, maxSize);
    }
    if (!source.onlineSetId) return null;
    return textureFromUrl(coverUrl(source.onlineSetId, COVER_FORMAT), signal, maxSize);
}

/**
 * The art from the game's shared texture cache: one decode per source and
 * size, shared by every panel showing it (don't destroy it). Not abortable:
 * another panel may be waiting on the same load.
 */
export function cachedBeatmapArt(game: Game, source: ArtSource, size: ArtSize): Promise<Texture | null> {
    return game.covers.get(`${size}:${artKey(source)}`, () => loadBeatmapArt(game.library, source, size, undefined));
}
