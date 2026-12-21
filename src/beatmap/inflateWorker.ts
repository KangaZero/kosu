/// <reference lib="webworker" />
import { type InflateReply, type InflateRequest, inflateInto } from "@/beatmap/inflate";

/**
 * Inflates zip entries off the main thread for every archive
 * (src/beatmap/inflate.ts). It stays up between requests, so only the
 * first one pays for starting it and warming the inflate loop.
 */
// This module runs as a dedicated worker: `self` is the worker scope, not a Window.
declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (event: MessageEvent<InflateRequest>) => {
    const { id, compressed, size } = event.data;
    try {
        const bytes = inflateInto(compressed, size);
        self.postMessage({ id, bytes } satisfies InflateReply, [bytes.buffer]);
    } catch (error) {
        self.postMessage({ id, error: error instanceof Error ? error.message : String(error) } satisfies InflateReply);
    }
};
