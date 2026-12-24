import { Signal } from "@/core/Signal";

/** How many rows of a list are ticked: what its header tick box shows. */
export type SelectionState = "none" | "some" | "all";

/**
 * Which rows of a fixed list are ticked, behind a checkbox table: toggling one
 * row, ticking all or none, and the tri-state header (an empty list counts as
 * "none"). Kept free of Pixi so the rules are testable.
 */
export class Selection {
    readonly changed = new Signal();
    private readonly ticked: boolean[];

    constructor(initial: readonly boolean[]) {
        this.ticked = [...initial];
    }

    get size(): number {
        return this.ticked.length;
    }

    /** How many rows are ticked. */
    get count(): number {
        return this.ticked.filter(Boolean).length;
    }

    get state(): SelectionState {
        const count = this.count;
        if (count === 0) return "none";
        return count === this.ticked.length ? "all" : "some";
    }

    isTicked(index: number): boolean {
        return this.ticked[index] === true;
    }

    /** The ticked rows' positions, in list order. */
    tickedIndices(): number[] {
        return this.ticked.flatMap((ticked, index) => (ticked ? [index] : []));
    }

    toggle(index: number): void {
        if (index < 0 || index >= this.ticked.length) return;
        this.ticked[index] = !this.ticked[index];
        this.changed.emit();
    }

    setAll(ticked: boolean): void {
        if (this.ticked.every((current) => current === ticked)) return;
        this.ticked.fill(ticked);
        this.changed.emit();
    }

    /** The header tick box: a full list empties; a partial or empty one fills. */
    toggleAll(): void {
        this.setAll(this.state !== "all");
    }
}
