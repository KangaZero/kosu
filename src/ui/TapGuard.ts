import type { Container, FederatedPointerEvent } from "pixi.js";

/**
 * A press that turned into a drag or a long press: the tap that ends it is
 * not a click. The gesture claims its pointer; the claim lasts until that
 * pointer presses again, so no timer has to guess when the tap has passed.
 */
export class TapGuard {
    private readonly claimedPointers = new Set<number>();

    /**
     * Release a pointer's claim whenever it presses anywhere under `root`.
     * Pixi only runs capture listeners on interactive containers, so `root`
     * must be `static`.
     */
    watch(root: Container): void {
        root.on("pointerdowncapture", (event: FederatedPointerEvent) => this.claimedPointers.delete(event.pointerId));
    }

    /** The current press of `pointerId` became a gesture: swallow the tap that ends it. */
    claim(pointerId: number): void {
        this.claimedPointers.add(pointerId);
    }

    /** Whether `event` is the tap that ends a claimed gesture. */
    swallows(event: FederatedPointerEvent): boolean {
        return this.claimedPointers.has(event.pointerId);
    }
}
