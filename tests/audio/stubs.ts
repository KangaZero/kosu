/**
 * Minimal Web Audio stand-ins for node tests. Only what the audio modules
 * touch is implemented; values are recorded so tests can assert on them.
 */
import { AudioEngine } from "@/audio/AudioEngine";
import type { StretchFactory, StretchNode, StretchSegment } from "@/audio/stretch";
import { elementAt } from "@/core/typeHelpers";

export class ParamStub {
    value: number;
    constructor(v = 0) {
        this.value = v;
    }
    setTargetAtTime(v: number): this {
        this.value = v;
        return this;
    }
    setValueAtTime(v: number): this {
        this.value = v;
        return this;
    }
    linearRampToValueAtTime(v: number): this {
        this.value = v;
        return this;
    }
    exponentialRampToValueAtTime(v: number): this {
        this.value = v;
        return this;
    }
    cancelScheduledValues(): this {
        return this;
    }
}

export class NodeStub {
    connections: unknown[] = [];
    disconnected = 0;
    connect(target: unknown): unknown {
        this.connections.push(target);
        return target;
    }
    disconnect(): void {
        this.disconnected++;
        this.connections = [];
    }
}

export class SourceStub extends NodeStub {
    playbackRate = new ParamStub(1);
    detune = new ParamStub(0);
    buffer: unknown = null;
    loop = false;
    onended: (() => void) | null = null;
    started: { when?: number | undefined; offset?: number | undefined } | null = null;
    stopped = false;
    start(when?: number, offset?: number): void {
        this.started = { when, offset };
    }
    stop(): void {
        this.stopped = true;
    }
}

/** A Signalsmith Stretch node in live mode: records its time-map segments and reports a fixed latency. */
export class StretchNodeStub extends NodeStub {
    readonly segments: StretchSegment[] = [];
    released = false;
    readonly port = {
        close: (): void => {
            this.released = true;
        },
    };
    constructor(private readonly latencySeconds: number) {
        super();
    }
    start(): Promise<unknown> {
        return Promise.resolve();
    }
    stop(): Promise<unknown> {
        return Promise.resolve();
    }
    addBuffers(): Promise<unknown> {
        return Promise.resolve();
    }
    schedule(segment: StretchSegment): Promise<unknown> {
        this.segments.push(segment);
        return Promise.resolve();
    }
    latency(): Promise<number> {
        return Promise.resolve(this.latencySeconds);
    }
}

/** A stretch module whose nodes are StretchNodeStubs, collected in `created`. */
export function stretchModuleStub(latencySeconds: number): {
    load: () => Promise<StretchFactory>;
    created: StretchNodeStub[];
} {
    const created: StretchNodeStub[] = [];
    const factory: StretchFactory = async () => {
        const node = new StretchNodeStub(latencySeconds);
        created.push(node);
        return node as unknown as StretchNode;
    };
    return { load: async () => factory, created };
}

export interface BufferStub {
    duration: number;
    numberOfChannels: number;
    length: number;
    sampleRate: number;
    tag?: string;
    getChannelData(c: number): Float32Array;
}

export interface ContextStubOptions {
    currentTime?: number;
    outputLatency?: number;
    baseLatency?: number;
    duration?: number;
    numberOfChannels?: number;
    state?: string;
    /** Return false to make decodeAudioData fail for this input. */
    decodeOk?: (data: ArrayBuffer) => boolean;
}

export function makeContext(opts: ContextStubOptions = {}) {
    const sources: SourceStub[] = [];
    const ctx = {
        state: opts.state ?? "running",
        currentTime: opts.currentTime ?? 0,
        sampleRate: 48000,
        outputLatency: opts.outputLatency,
        baseLatency: opts.baseLatency,
        destination: new NodeStub(),
        resumed: 0,
        duration: opts.duration ?? 180,
        numberOfChannels: opts.numberOfChannels ?? 1,
        audioWorklet: undefined as unknown,
        sources,
        decodeOk: opts.decodeOk ?? (() => true),
        resume() {
            this.resumed++;
            this.state = "running";
            return Promise.resolve();
        },
        close() {
            return Promise.resolve();
        },
        createGain() {
            const n = new NodeStub() as NodeStub & { gain: ParamStub };
            n.gain = new ParamStub(1);
            return n;
        },
        createAnalyser() {
            const n = new NodeStub() as NodeStub & Record<string, unknown>;
            n.fftSize = 2048;
            n.frequencyBinCount = 1024;
            n.smoothingTimeConstant = 0.8;
            n.data = new Uint8Array(1024);
            n.getByteFrequencyData = (out: Uint8Array) => out.set((n.data as Uint8Array).subarray(0, out.length));
            return n;
        },
        createStereoPanner() {
            const n = new NodeStub() as NodeStub & { pan: ParamStub };
            n.pan = new ParamStub(0);
            return n;
        },
        createBufferSource() {
            const s = new SourceStub();
            sources.push(s);
            return s;
        },
        createBuffer(channels: number, length: number, sampleRate: number): BufferStub {
            const data = Array.from({ length: channels }, () => new Float32Array(length));
            return {
                duration: length / sampleRate,
                numberOfChannels: channels,
                length,
                sampleRate,
                getChannelData: (channel) => elementAt(data, channel),
            };
        },
        createMediaElementSource() {
            return new NodeStub();
        },
        decodeAudioData(data: ArrayBuffer, ok: (b: BufferStub) => void, err: (e: Error) => void) {
            const okDecode = this.decodeOk(data);
            const channels = this.numberOfChannels;
            const duration = this.duration;
            setTimeout(() => {
                if (!okDecode) {
                    err(new Error("decode failed"));
                    return;
                }
                const chans = Array.from({ length: channels }, () => new Float32Array(8));
                ok({
                    duration,
                    numberOfChannels: channels,
                    length: 8,
                    sampleRate: 48000,
                    tag: String(data.byteLength),
                    getChannelData: (channel) => elementAt(chans, channel),
                });
            }, 0);
        },
    };
    return ctx;
}

export type ContextStub = ReturnType<typeof makeContext>;

/** The buffer source created last. */
export function lastSource(context: Pick<ContextStub, "sources">): SourceStub {
    return elementAt(context.sources, context.sources.length - 1);
}

export function makeEngine(opts: ContextStubOptions = {}): { engine: AudioEngine; ctx: ContextStub } {
    const ctx = makeContext(opts);
    const engine = new AudioEngine({ context: ctx as unknown as AudioContext });
    return { engine, ctx };
}

export const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** An HTMLAudioElement stand-in for PreviewPlayer: records what it was told and plays at once. */
export class FakeAudioElement {
    static created: FakeAudioElement[] = [];
    /** Simulate a host without CORS headers: crossOrigin loads fail. */
    static corsBlocked = false;
    /** While set, play() waits for it (a slow start). */
    static playGate: Promise<void> | null = null;
    crossOrigin: string | null = null;
    preload = "";
    volume = 1;
    paused = true;
    ended = false;
    currentTime = 0;
    duration = Number.NaN;
    playbackRate = 1;
    defaultPlaybackRate = 1;
    preservesPitch = true;
    removed = false;
    private source = "";
    private pausedWhilePlayPending = false;
    private listeners = new Map<string, ((event?: unknown) => void)[]>();

    constructor() {
        FakeAudioElement.created.push(this);
    }
    get src(): string {
        return this.source;
    }
    /** Like a browser: setting src runs the load algorithm, which resets playbackRate to defaultPlaybackRate. */
    set src(url: string) {
        this.source = url;
        this.playbackRate = this.defaultPlaybackRate;
    }
    addEventListener(type: string, listener: () => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    removeEventListener(type: string, listener: () => void): void {
        this.listeners.set(
            type,
            (this.listeners.get(type) ?? []).filter((registered) => registered !== listener)
        );
    }
    emit(type: string): void {
        for (const listener of this.listeners.get(type) ?? []) listener();
    }
    play(): Promise<void> {
        if (FakeAudioElement.corsBlocked && this.crossOrigin) {
            setTimeout(() => this.emit("error"), 0);
            return Promise.reject(new Error("NotSupportedError"));
        }
        this.pausedWhilePlayPending = false;
        // Like a browser: pause() before play() settles rejects it, and the element stays paused.
        const start = (): void => {
            if (this.pausedWhilePlayPending) throw new Error("AbortError: play() was interrupted by pause()");
            this.paused = false;
        };
        return FakeAudioElement.playGate ? FakeAudioElement.playGate.then(start) : Promise.resolve().then(start);
    }
    pause(): void {
        this.paused = true;
        this.pausedWhilePlayPending = true;
    }
    removeAttribute(name: string): void {
        if (name === "src") {
            this.src = "";
            this.removed = true;
        }
    }
    load(): void {}
}

/** PreviewPlayer's `createElement` for node tests. */
export const createFakeAudioElement = (): HTMLAudioElement => new FakeAudioElement() as unknown as HTMLAudioElement;
