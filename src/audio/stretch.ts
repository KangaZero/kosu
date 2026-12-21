/**
 * Signalsmith Stretch (public/vendor/SignalsmithStretch.mjs), the AudioWorklet that changes speed and
 * pitch independently: MusicTrack plays decoded songs through it, PreviewPlayer streams through it live.
 */

import { resolveAssetUrl } from "@/audio/base";

/** A segment of the worklet's time map, from now on (live input uses only these fields). */
export interface StretchSegment {
    /** Processing (false: silence). */
    active?: boolean;
    /** Transposition. */
    semitones?: number;
}

/** AudioWorkletNode extended with Signalsmith Stretch's remote methods. */
export interface StretchNode extends AudioNode {
    start(when?: number, offset?: number, duration?: number, rate?: number, semitones?: number): Promise<unknown>;
    stop(when?: number): Promise<unknown>;
    addBuffers(channels: Float32Array[], transfer?: Transferable[]): Promise<unknown>;
    schedule(segment: StretchSegment): Promise<unknown>;
    /** Input plus output latency (s): how far live output lags its input. */
    latency(): Promise<number>;
    readonly port: MessagePort;
}

export type StretchFactory = ((
    context: BaseAudioContext,
    options?: AudioWorkletNodeOptions
) => Promise<StretchNode>) & {
    moduleUrl?: string;
};

/** How long loading the worklet, creating a node or uploading a song may take before it counts as unavailable (ms). */
export const STRETCH_TIMEOUT_MS = 10_000;

export function withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    label: string,
    onLateResolve?: (value: T) => void
): Promise<T> {
    let timedOut = false;
    const observed = Promise.resolve(promise);
    // A late success after the timeout still owns resources (e.g. a worklet
    // node); hand it to the cleanup callback instead of leaking it.
    observed.then(
        (value) => {
            if (timedOut && onLateResolve) {
                try {
                    onLateResolve(value);
                } catch {
                    /* ignore late cleanup failure */
                }
            }
        },
        () => {
            /* the raced path reports the original rejection */
        }
    );
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
            timedOut = true;
            reject(new Error(`${label} timed out after ${timeoutMs} ms`));
        }, timeoutMs);
        observed.then(
            (value) => {
                if (timedOut) return;
                clearTimeout(timer);
                resolve(value);
            },
            (error) => {
                if (timedOut) return;
                clearTimeout(timer);
                reject(error);
            }
        );
    });
}

export function releaseStretchNode(node: StretchNode | null | undefined): void {
    if (!node) return;
    try {
        node.disconnect();
    } catch {
        /* ignore */
    }
    try {
        node.port.close();
    } catch {
        /* ignore */
    }
}

let stretchModule: Promise<StretchFactory> | null = null;

/**
 * Load the vendored worklet module once. The same absolute URL is used for
 * the main-thread import and the AudioWorklet so only one file ships (and
 * strict CSPs that forbid blob: workers still work).
 */
export function loadStretchModule(): Promise<StretchFactory> {
    if (!stretchModule) {
        const url = resolveAssetUrl("vendor/SignalsmithStretch.mjs");
        stretchModule = import(/* @vite-ignore */ url).then((mod: { default: StretchFactory }) => {
            const factory = mod.default;
            factory.moduleUrl = url;
            return factory;
        });
        stretchModule.catch(() => {
            stretchModule = null;
        });
    }
    return stretchModule;
}
