import { elementAt } from "@/core/typeHelpers";

/** The skin's built-in layout, or a custom one serialised (so a recorded step can't change later). */
export type LayoutSnapshot = { readonly builtIn: true } | { readonly builtIn: false; readonly layout: string };

const BUILT_IN_KEY = "builtin";

/** Equal for equal snapshots (a serialised layout is JSON, so it never equals the built-in key). */
export function snapshotKey(snapshot: LayoutSnapshot): string {
    return snapshot.builtIn ? BUILT_IN_KEY : snapshot.layout;
}

/** The skin layout editor's undo and redo: a linear history of at most `limit` steps. */
export class LayoutHistory {
    private steps: LayoutSnapshot[] = [];
    private position = -1;

    constructor(private readonly limit: number) {}

    /**
     * Make `snapshot` the newest step, dropping the steps undo had walked
     * back over. A snapshot equal to the current step adds nothing.
     */
    record(snapshot: LayoutSnapshot): void {
        const current = this.steps[this.position];
        if (current && snapshotKey(current) === snapshotKey(snapshot)) return;
        this.steps = [...this.steps.slice(0, this.position + 1), snapshot].slice(-this.limit);
        this.position = this.steps.length - 1;
    }

    /** Step back: the snapshot to show, or null at the oldest step. */
    undo(): LayoutSnapshot | null {
        if (!this.canUndo) return null;
        this.position--;
        return elementAt(this.steps, this.position);
    }

    /** Step forward again: the snapshot to show, or null at the newest step. */
    redo(): LayoutSnapshot | null {
        if (!this.canRedo) return null;
        this.position++;
        return elementAt(this.steps, this.position);
    }

    get canUndo(): boolean {
        return this.position > 0;
    }

    get canRedo(): boolean {
        return this.position < this.steps.length - 1;
    }

    /** Forget every step (a new skin or beatmap was loaded). */
    clear(): void {
        this.steps = [];
        this.position = -1;
    }
}
