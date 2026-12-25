/**
 * .osz download queue with streaming progress.
 *
 * Downloads run at most `maxConcurrent` at a time, are deduplicated by
 * set id while active, report progress even without a Content-Length
 * (progress is NaN then; `loaded` still grows), can be cancelled, and
 * retry once on transient (network / 5xx) failures.
 */
import { Signal } from "@/core/Signal";
import { elementAt } from "@/core/typeHelpers";
import { strings } from "@/localisation";
import { english } from "@/localisation/en";
import { abortError, type FetchFn, isAbortError, type ProviderSource } from "@/online/BeatmapApi";

export type DownloadState = "queued" | "downloading" | "done" | "failed" | "cancelled";

export interface DownloadMeta {
    title: string;
    artist: string;
}

export interface DownloadOptions {
    withVideo?: boolean;
}

/** Finished tasks kept for the downloads UI (each may pin its blob). */
const FINISHED_HISTORY = 10;
/** HTTP statuses: not found, and the first server error (5xx, worth one retry). */
const HTTP_NOT_FOUND = 404;
const HTTP_SERVER_ERROR = 500;
/** The smallest valid zip (bytes): an empty archive is just its 22-byte end record. */
const MIN_ZIP_SIZE = 22;
/** "PK", the two bytes every zip starts with. */
const ZIP_MAGIC_FIRST_BYTE = 0x50;
const ZIP_MAGIC_SECOND_BYTE = 0x4b;

class HttpError extends Error {
    constructor(readonly status: number) {
        super(status === HTTP_NOT_FOUND ? english.listing.errors.notFound : `HTTP ${status}`);
    }
}

/** The mirror answered with an error document (JSON or HTML) instead of the archive. */
class ErrorDocumentError extends Error {
    constructor() {
        super(english.listing.errors.errorDocument);
    }
}

/** The body isn't a zip (no "PK" header, or too short to be one). */
class NotArchiveError extends Error {
    constructor() {
        super(english.listing.errors.notArchive);
    }
}

/**
 * The reason a failed download shows in its notification: kosu's own
 * errors in the active language, an HTTP status and the browser's network
 * errors as they are. The rejected Error keeps its English message for logs.
 */
function failureMessage(error: unknown): string {
    const errors = strings().listing.errors;
    if (error instanceof HttpError && error.status === HTTP_NOT_FOUND) return errors.notFound;
    if (error instanceof ErrorDocumentError) return errors.errorDocument;
    if (error instanceof NotArchiveError) return errors.notArchive;
    return error instanceof Error ? error.message : String(error);
}

export class DownloadTask {
    state: DownloadState = "queued";
    loaded = 0;
    total: number | null = null;
    error: string | null = null;
    readonly changed = new Signal<[]>();
    readonly result: Promise<Blob>;

    /** @internal */ controller: AbortController | null = null;
    private resolveFn!: (b: Blob) => void;
    private rejectFn!: (e: Error) => void;
    private onCancelQueued: (() => void) | null = null;

    constructor(
        readonly sid: number,
        readonly title: string,
        readonly artist: string,
        readonly withVideo: boolean
    ) {
        this.result = new Promise<Blob>((resolve, reject) => {
            this.resolveFn = resolve;
            this.rejectFn = reject;
        });
        // Consumers may ignore failures; avoid unhandled-rejection noise.
        this.result.catch(() => undefined);
    }

    /** 0..1, or NaN while the total size is unknown. */
    get progress(): number {
        if (this.state === "done") return 1;
        if (!this.total) return NaN;
        return Math.min(1, this.loaded / this.total);
    }

    get active(): boolean {
        return this.state === "queued" || this.state === "downloading";
    }

    cancel(): void {
        if (!this.active) return;
        if (this.state === "queued") {
            this.onCancelQueued?.();
            this.finishCancelled();
            return;
        }
        this.controller?.abort();
    }

    /** @internal */ setQueuedCancel(fn: () => void): void {
        this.onCancelQueued = fn;
    }

    /** @internal */ update(patch: Partial<Pick<DownloadTask, "state" | "loaded" | "total" | "error">>): void {
        Object.assign(this, patch);
        this.changed.emit();
    }

    /** @internal */ succeed(blob: Blob): void {
        this.update({ state: "done", loaded: blob.size, total: this.total ?? blob.size });
        this.resolveFn(blob);
    }

    /** @internal */ fail(error: unknown): void {
        if (isAbortError(error)) {
            this.finishCancelled();
            return;
        }
        this.update({ state: "failed", error: failureMessage(error) });
        this.rejectFn(error instanceof Error ? error : new Error(String(error)));
    }

    private finishCancelled(): void {
        this.update({ state: "cancelled", error: null });
        this.rejectFn(abortError());
    }
}

export class DownloadManager {
    readonly added = new Signal<[task: DownloadTask]>();
    private readonly all: DownloadTask[] = [];
    private readonly queue: DownloadTask[] = [];
    private running = 0;

    constructor(
        private readonly getProviders: ProviderSource,
        private readonly maxConcurrent = 2,
        private readonly fetchImpl: FetchFn = (i, init) => fetch(i, init)
    ) {}

    /** Active tasks plus a few recently finished ones, oldest first. */
    get tasks(): readonly DownloadTask[] {
        return this.all;
    }

    /** The active task for a set, if any. */
    get(sid: number): DownloadTask | undefined {
        return this.all.find((t) => t.sid === sid && t.active);
    }

    download(sid: number, meta: DownloadMeta, opts: DownloadOptions): DownloadTask {
        const existing = this.get(sid);
        if (existing) return existing;
        const task = new DownloadTask(sid, meta.title, meta.artist, !!opts.withVideo);
        task.setQueuedCancel(() => {
            const i = this.queue.indexOf(task);
            if (i !== -1) this.queue.splice(i, 1);
        });
        this.all.push(task);
        this.queue.push(task);
        task.changed.add(() => {
            if (!task.active) this.prune();
        });
        this.added.emit(task);
        this.pump();
        return task;
    }

    private pump(): void {
        while (this.running < this.maxConcurrent) {
            const task = this.queue.shift();
            if (!task) break;
            if (!task.active) continue;
            this.running++;
            void this.run(task).finally(() => {
                this.running--;
                this.pump();
            });
        }
    }

    private async run(task: DownloadTask): Promise<void> {
        const url = this.getProviders().download.downloadUrl(task.sid, task.withVideo);
        for (let attempt = 0; ; attempt++) {
            const controller = new AbortController();
            task.controller = controller;
            task.update({ state: "downloading", loaded: 0, total: null, error: null });
            try {
                const blob = await this.fetchOnce(url, task, controller.signal);
                task.controller = null;
                task.succeed(blob);
                return;
            } catch (e) {
                task.controller = null;
                const transient =
                    !isAbortError(e) &&
                    (e instanceof TypeError || (e instanceof HttpError && e.status >= HTTP_SERVER_ERROR));
                if (attempt === 0 && transient) continue;
                task.fail(e);
                return;
            }
        }
    }

    private async fetchOnce(url: string, task: DownloadTask, signal: AbortSignal): Promise<Blob> {
        const res = await this.fetchImpl(url, { signal });
        if (!res.ok) throw new HttpError(res.status);
        const type = (res.headers.get("content-type") ?? "").toLowerCase();
        if (type.includes("json") || type.includes("text/html")) {
            // Mirrors answer missing/blocked maps with an error document.
            throw new ErrorDocumentError();
        }
        const lengthHeader = Number(res.headers.get("content-length"));
        const total = Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : null;
        task.update({ total });

        const chunks: Uint8Array[] = [];
        let loaded = 0;
        if (res.body && typeof res.body.getReader === "function") {
            const reader = res.body.getReader();
            try {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    chunks.push(value);
                    loaded += value.byteLength;
                    // Content-Length counts compressed bytes when the server
                    // gzips: drop the total rather than show >100%.
                    task.update({ loaded, total: task.total !== null && loaded > task.total ? null : task.total });
                }
            } finally {
                reader.releaseLock();
            }
        } else {
            const buf = new Uint8Array(await res.arrayBuffer());
            chunks.push(buf);
            loaded = buf.byteLength;
            task.update({ loaded });
        }
        if (signal.aborted) throw abortError();
        const head = chunks.find((c) => c.byteLength >= 2) ?? new Uint8Array(0);
        if (loaded < MIN_ZIP_SIZE || head[0] !== ZIP_MAGIC_FIRST_BYTE || head[1] !== ZIP_MAGIC_SECOND_BYTE) {
            // Every zip starts with "PK"; anything else is an error page.
            throw new NotArchiveError();
        }
        return new Blob(chunks as BlobPart[], { type: "application/x-osu-beatmap-archive" });
    }

    private prune(): void {
        let finished = this.all.filter((t) => !t.active).length;
        for (let i = 0; i < this.all.length && finished > FINISHED_HISTORY; ) {
            if (!elementAt(this.all, i).active) {
                this.all.splice(i, 1);
                finished--;
            } else {
                i++;
            }
        }
    }
}
