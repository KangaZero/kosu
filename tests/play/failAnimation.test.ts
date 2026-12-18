import { Container } from "pixi.js";
import { describe, expect, it } from "vitest";
import { FAIL_DURATION, FailAnimation } from "@/screens/play/FailAnimation";

const WHITE = 0xffffff;
const END_GREY = 0x808080;

describe("FailAnimation", () => {
    it("greys the content as it runs", () => {
        const content = new Container();
        const animation = new FailAnimation(content);
        animation.start(800, 600);
        expect(animation.update(0)).toBe(0);
        expect(content.tint).toBe(WHITE);
        expect(animation.update(FAIL_DURATION / 2)).toBeCloseTo(0.5);
        expect(animation.update(FAIL_DURATION)).toBe(1);
        expect(content.tint).toBe(END_GREY);
    });

    it("shows the backing and the flash from the start", () => {
        const animation = new FailAnimation(new Container());
        expect(animation.backing.visible).toBe(false);
        expect(animation.flash.alpha).toBe(0);
        animation.start(800, 600);
        expect(animation.backing.visible).toBe(true);
        expect(animation.flash.alpha).toBeGreaterThan(0);
    });

    it("jumps to the end shrunk and tilted", () => {
        const content = new Container();
        const animation = new FailAnimation(content);
        animation.start(800, 600);
        animation.skipToEnd();
        expect(animation.progress).toBe(1);
        expect(content.scale.x).toBeLessThan(1);
        expect(content.rotation).toBeGreaterThan(0);
    });
});
