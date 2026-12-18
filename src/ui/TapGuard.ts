import type { FederatedPointerEvent } from "pixi.js";

/**
 * A press that turned into a drag or a long press: the tap that ends it is
 * not a click. The gesture claims its pointer; the claim lasts until that
 * pointer presses again, so no timer has to guess when the tap has passed.
 */
export class TapGuard {
    private readonly claimedPointers = new Set<number>();

    /**
     * Release a pointer's claim whenever it presses anywhere. A DOM listener
     * in the capture phase on `window` runs before Pixi's own (on the canvas),
     * and needs no interactive Pixi root, which would change hit-testing
     * everywhere. Pixi's federated `pointerId` is the DOM event's.
     */
    watch(target: EventTarget): void {
        target.addEventListener(
            "pointerdown",
            (event) => {
                if ("pointerId" in event && typeof event.pointerId === "number")
                    this.claimedPointers.delete(event.pointerId);
            },
            { capture: true }
        );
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
