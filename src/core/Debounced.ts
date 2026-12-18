/** A call that runs once activity has stopped for `delayMs`, or at once on `flush`. */
export class Debounced {
    private timer: ReturnType<typeof setTimeout> | null = null;

    constructor(
        private readonly run: () => void,
        private readonly delayMs: number
    ) {}

    /** Start (or restart) the wait. */
    schedule(): void {
        this.cancel();
        this.timer = setTimeout(() => {
            this.timer = null;
            this.run();
        }, this.delayMs);
    }

    /** Run now if a call is waiting. */
    flush(): void {
        if (this.timer === null) return;
        this.cancel();
        this.run();
    }

    /** Drop the waiting call, if any. */
    cancel(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
    }
}
