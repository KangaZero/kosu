import { describe, expect, it } from "vitest";
import { Tweener } from "@/core/Tweener";

class FakePoint {
    x = 1;
    y = 1;
    set(x: number, y = x): void {
        this.x = x;
        this.y = y;
    }
}

const fakeDisplayObject = () => ({
    alpha: 1,
    x: 0,
    destroyed: false,
    scale: new FakePoint(),
    pivot: new FakePoint(),
    skew: new FakePoint(),
});

describe("Tweener", () => {
    it("moves a plain numeric prop to its end value over the duration", () => {
        const tweener = new Tweener();
        const proxy = { glow: 0 };
        tweener.to(proxy, { glow: 10 }, { duration: 100, ease: "None" });
        tweener.update(50);
        expect(proxy.glow).toBeCloseTo(5);
        tweener.update(50);
        expect(proxy.glow).toBe(10);
        expect(tweener.activeCount).toBe(0);
    });

    it("scales both axes through the target's scale point", () => {
        const tweener = new Tweener();
        const sprite = fakeDisplayObject();
        tweener.to(sprite, { scale: 2 }, { duration: 100, ease: "None" });
        tweener.update(100);
        expect([sprite.scale.x, sprite.scale.y]).toEqual([2, 2]);
    });

    it("lets a later tween take a prop over, cancelling the earlier one once it has none left", async () => {
        const tweener = new Tweener();
        const proxy = { glow: 0 };
        const first = tweener.to(proxy, { glow: 10 }, { duration: 100 });
        tweener.to(proxy, { glow: -10 }, { duration: 100, ease: "None" });
        expect(first.cancelled).toBe(true);
        await first.finished;
        tweener.update(100);
        expect(proxy.glow).toBe(-10);
    });

    it("kills only the named props", () => {
        const tweener = new Tweener();
        const sprite = fakeDisplayObject();
        const fadeAndSlide = tweener.to(sprite, { alpha: 0, x: 100 }, { duration: 100, ease: "None" });
        tweener.kill(sprite, ["alpha"]);
        expect(fadeAndSlide.hasProp("alpha")).toBe(false);
        expect(tweener.isTweening(sprite, "alpha")).toBe(false);
        expect(tweener.isTweening(sprite, "x")).toBe(true);
    });

    it("cancels once its display object is destroyed", () => {
        const tweener = new Tweener();
        const sprite = fakeDisplayObject();
        const fadeOut = tweener.to(sprite, { alpha: 0 }, { duration: 100 });
        sprite.destroyed = true;
        tweener.update(10);
        expect(fadeOut.cancelled).toBe(true);
        expect(sprite.alpha).toBe(1);
    });

    it("finishes a zero-length tween at once but waits an update for a zero delay", () => {
        const tweener = new Tweener();
        const proxy = { glow: 0 };
        const instant = tweener.to(proxy, { glow: 3 });
        expect(instant.done).toBe(true);
        expect(proxy.glow).toBe(3);
        let fired = false;
        tweener.delay(0, () => {
            fired = true;
        });
        expect(fired).toBe(false);
        tweener.update(1);
        expect(fired).toBe(true);
    });

    it("refuses a point prop on a target without points", () => {
        const tweener = new Tweener();
        const noPoints: Record<string, number> = { scale: 1 };
        // @ts-expect-error the types reject it too: no scale/pivot/skew points
        expect(() => tweener.to(noPoints, { scale: 2 }, { duration: 100 })).toThrow(TypeError);
    });
});
