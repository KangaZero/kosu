/**
 * "Latest wins" for async work. Each `start()` aborts the previous
 * request's signal, so a superseded fetch or decode can actually stop,
 * and code after an `await` checks `signal.aborted` to drop a stale result.
 */
export class LatestRequest {
    private controller = new AbortController();

    /** Begin a request; the previous one is aborted. */
    start(): AbortSignal {
        this.controller.abort();
        this.controller = new AbortController();
        return this.controller.signal;
    }

    /** Abort the current request without starting another (stop, dispose). */
    cancel(): void {
        this.controller.abort();
    }
}
