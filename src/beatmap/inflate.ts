/**
 * Inflates large zip entries in one long-lived worker (src/beatmap/inflateWorker.ts).
 *
 * fflate's own async `inflate` starts a fresh worker for every call: about
 * 50 ms of startup (its README says so), then a cold, unoptimised inflate
 * loop, on every song switch. One worker that stays up pays that once.
 */
import { inflateSync } from "fflate";

export interface InflateRequest {
    id: number;
    /** A raw deflate stream; transferred to the worker. */
    compressed: Uint8Array<ArrayBuffer>;
    /** Its inflated size in bytes, from the zip's central directory. */
    size: number;
}

export type InflateReply = { id: number; bytes: Uint8Array<ArrayBuffer> } | { id: number; error: string };

interface PendingInflate {
    resolve: (bytes: Uint8Array<ArrayBuffer>) => void;
    reject: (error: Error) => void;
}

/** Inflate a raw deflate stream of known inflated size, on this thread. */
export function inflateInto(compressed: Uint8Array, size: number): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(size);
    const written = inflateSync(compressed, { out }).length;
    return out.subarray(0, written);
}

/**
 * Inflates in a worker when the runtime has them, else in place. A worker
 * that fails to start rejects what it was given (the caller retries in
 * place) and later calls inflate in place.
 */
export class OffThreadInflater {
    private worker: Worker | null = null;
    private failed = false;
    private nextId = 1;
    private readonly pending = new Map<number, PendingInflate>();

    inflate(compressed: Uint8Array<ArrayBuffer>, size: number): Promise<Uint8Array<ArrayBuffer>> {
        const worker = this.ensureWorker();
        if (!worker) return new Promise((resolve) => resolve(inflateInto(compressed, size)));
        const id = this.nextId++;
        return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            worker.postMessage({ id, compressed, size } satisfies InflateRequest, [compressed.buffer]);
        });
    }

    private ensureWorker(): Worker | null {
        if (this.worker || this.failed) return this.worker;
        if (typeof Worker === "undefined") {
            this.failed = true;
            return null;
        }
        try {
            const worker = new Worker(new URL("./inflateWorker.ts", import.meta.url), {
                type: "module",
                name: "kosu-inflate",
            });
            worker.onmessage = (event: MessageEvent<InflateReply>) => this.settle(event.data);
            // The bytes it was sent were transferred away, so they can't be inflated here instead.
            worker.onerror = (event) => {
                console.warn("[archive] inflate worker failed; inflating on the main thread", event.message);
                event.preventDefault();
                this.failed = true;
                this.worker = null;
                worker.terminate();
                const waiting = [...this.pending.values()];
                this.pending.clear();
                for (const { reject } of waiting) reject(new Error(`inflate worker failed: ${event.message}`));
            };
            this.worker = worker;
        } catch (error) {
            console.warn("[archive] no inflate worker; inflating on the main thread", error);
            this.failed = true;
        }
        return this.worker;
    }

    private settle(reply: InflateReply): void {
        const waiting = this.pending.get(reply.id);
        if (!waiting) return;
        this.pending.delete(reply.id);
        if ("bytes" in reply) waiting.resolve(reply.bytes);
        else waiting.reject(new Error(reply.error));
    }
}
