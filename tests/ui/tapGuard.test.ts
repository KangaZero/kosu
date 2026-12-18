import { EventBoundary, FederatedPointerEvent } from "pixi.js";
import { describe, expect, it } from "vitest";
import { TapGuard } from "@/ui/TapGuard";

const MOUSE = 1;
const FINGER = 7;

function pointerEvent(pointerId: number): FederatedPointerEvent {
    const event = new FederatedPointerEvent(new EventBoundary());
    event.pointerId = pointerId;
    return event;
}

/** A DOM pointerdown, as the browser dispatches it on `window`. */
function domPointerDown(pointerId: number): Event {
    return Object.assign(new Event("pointerdown"), { pointerId });
}

function watchedGuard(): { guard: TapGuard; target: EventTarget } {
    const target = new EventTarget();
    const guard = new TapGuard();
    guard.watch(target);
    return { guard, target };
}

describe("TapGuard", () => {
    it("lets taps through until a gesture claims the pointer", () => {
        const { guard } = watchedGuard();
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(false);
        guard.claim(MOUSE);
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(true);
    });

    it("keeps swallowing until the claimed pointer presses again", () => {
        const { guard, target } = watchedGuard();
        guard.claim(MOUSE);
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(true);
        target.dispatchEvent(domPointerDown(MOUSE));
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(false);
    });

    it("tracks each pointer on its own", () => {
        const { guard, target } = watchedGuard();
        guard.claim(FINGER);
        target.dispatchEvent(domPointerDown(MOUSE));
        expect(guard.swallows(pointerEvent(FINGER))).toBe(true);
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(false);
    });
});
