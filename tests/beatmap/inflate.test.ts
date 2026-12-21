import { deflateSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type InflateReply, type InflateRequest, inflateInto, OffThreadInflater } from "@/beatmap/inflate";

/** The parts of a worker error event the inflater reads. */
interface WorkerErrorEvent {
    message: string;
    preventDefault: () => void;
}

/** Stands in for a module worker running src/beatmap/inflateWorker.ts, answering on a microtask. */
class FakeInflateWorker {
    static readonly instances: FakeInflateWorker[] = [];
    /** When set, the worker fails to start instead of answering. */
    static failToStart = false;

    onmessage: ((event: MessageEvent<InflateReply>) => void) | null = null;
    onerror: ((event: WorkerErrorEvent) => void) | null = null;
    readonly transferred: Transferable[] = [];
    terminated = false;

    constructor() {
        FakeInflateWorker.instances.push(this);
    }

    postMessage(request: InflateRequest, transfer: Transferable[]): void {
        this.transferred.push(...transfer);
        queueMicrotask(() => {
            if (FakeInflateWorker.failToStart) {
                this.onerror?.({ message: "worker script blocked", preventDefault: () => undefined });
                return;
            }
            this.onmessage?.(new MessageEvent("message", { data: this.answer(request) }));
        });
    }

    terminate(): void {
        this.terminated = true;
    }

    private answer({ id, compressed, size }: InflateRequest): InflateReply {
        try {
            return { id, bytes: inflateInto(compressed, size) };
        } catch (error) {
            return { id, error: error instanceof Error ? error.message : String(error) };
        }
    }
}

const SAMPLE_SIZE = 50_000;
const SAMPLE_PERIOD = 251;

function sample(offset: number): Uint8Array<ArrayBuffer> {
    return new Uint8Array(SAMPLE_SIZE).map((_, index) => (index + offset) % SAMPLE_PERIOD);
}

/** Raw deflate of `bytes`, in a buffer of its own (the inflater transfers it). */
function compress(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    return new Uint8Array(deflateSync(bytes));
}

describe("OffThreadInflater", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        FakeInflateWorker.instances.length = 0;
        FakeInflateWorker.failToStart = false;
    });

    it("inflates in place where the runtime has no workers", async () => {
        const original = sample(0);
        const inflated = await new OffThreadInflater().inflate(compress(original), original.length);
        expect(inflated).toEqual(original);
    });

    it("sends every request to one worker, transferring the compressed bytes", async () => {
        vi.stubGlobal("Worker", FakeInflateWorker);
        const inflater = new OffThreadInflater();
        const first = sample(1);
        const second = sample(2);
        const firstCompressed = compress(first);
        const [firstInflated, secondInflated] = await Promise.all([
            inflater.inflate(firstCompressed, first.length),
            inflater.inflate(compress(second), second.length),
        ]);
        expect(firstInflated).toEqual(first);
        expect(secondInflated).toEqual(second);
        expect(FakeInflateWorker.instances).toHaveLength(1);
        expect(FakeInflateWorker.instances[0]?.transferred).toContain(firstCompressed.buffer);
    });

    it("rejects with the worker's error for a stream it cannot inflate", async () => {
        vi.stubGlobal("Worker", FakeInflateWorker);
        const notDeflate = new Uint8Array([0xff, 0xff, 0xff, 0xff]);
        await expect(new OffThreadInflater().inflate(notDeflate, SAMPLE_SIZE)).rejects.toThrow();
    });

    it("rejects what a failed worker held, then inflates in place without starting another", async () => {
        vi.stubGlobal("Worker", FakeInflateWorker);
        vi.spyOn(console, "warn").mockImplementation(() => undefined);
        FakeInflateWorker.failToStart = true;
        const inflater = new OffThreadInflater();
        const original = sample(3);
        await expect(inflater.inflate(compress(original), original.length)).rejects.toThrow(
            "inflate worker failed: worker script blocked"
        );
        expect(FakeInflateWorker.instances[0]?.terminated).toBe(true);
        expect(await inflater.inflate(compress(original), original.length)).toEqual(original);
        expect(FakeInflateWorker.instances).toHaveLength(1);
    });
});
