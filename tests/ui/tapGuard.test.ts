import { Container, EventBoundary, FederatedPointerEvent } from "pixi.js";
import { describe, expect, it } from "vitest";
import { TapGuard } from "@/ui/TapGuard";

const MOUSE = 1;
const FINGER = 7;

function pointerEvent(pointerId: number): FederatedPointerEvent {
    const event = new FederatedPointerEvent(new EventBoundary());
    event.pointerId = pointerId;
    return event;
}

function watchedGuard(): { guard: TapGuard; root: Container } {
    const root = new Container({ eventMode: "static" });
    const guard = new TapGuard();
    guard.watch(root);
    return { guard, root };
}

describe("TapGuard", () => {
    it("lets taps through until a gesture claims the pointer", () => {
        const { guard } = watchedGuard();
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(false);
        guard.claim(MOUSE);
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(true);
    });

    it("keeps swallowing until the claimed pointer presses again", () => {
        const { guard, root } = watchedGuard();
        guard.claim(MOUSE);
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(true);
        root.emit("pointerdowncapture", pointerEvent(MOUSE));
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(false);
    });

    it("tracks each pointer on its own", () => {
        const { guard, root } = watchedGuard();
        guard.claim(FINGER);
        root.emit("pointerdowncapture", pointerEvent(MOUSE));
        expect(guard.swallows(pointerEvent(FINGER))).toBe(true);
        expect(guard.swallows(pointerEvent(MOUSE))).toBe(false);
    });
});
