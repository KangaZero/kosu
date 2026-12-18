/// <reference lib="webworker" />
import { generateWosuSkin, type SkinCache } from "@/skin/wosu/elements";
import { type GenerateRequest, packSkin } from "@/skin/wosu/generate";

/**
 * Draws wosu!'s skin off the main thread (src/skin/wosu/generate.ts),
 * remembering what it drew so an option change only redraws what it affects.
 */
// This module runs as a dedicated worker: `self` is the worker scope, not a Window.
declare const self: DedicatedWorkerGlobalScope;

const cache: SkinCache = new Map();

self.onmessage = (e: MessageEvent<GenerateRequest>) => {
    const { id, options } = e.data;
    try {
        const packed = packSkin(generateWosuSkin(options, cache));
        self.postMessage(
            { id, skin: packed },
            packed.images.map((i) => i.data.buffer)
        );
    } catch (err) {
        self.postMessage({
            id,
            error: err instanceof Error ? err.message : String(err),
        });
    }
};
