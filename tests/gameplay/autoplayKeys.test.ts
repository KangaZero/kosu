import { describe, expect, it } from "vitest";
import type { AutoPress } from "@/gameplay/input/AutoPlayer";
import { AutoplayKeys } from "@/gameplay/input/AutoplayKeys";

const circleAt = (time: number): AutoPress => ({ time, endTime: time, x: 0, y: 0 });

describe("AutoplayKeys", () => {
    it("presses each object once, in time order, as the clock passes it", () => {
        const keys = new AutoplayKeys([circleAt(100), circleAt(200), circleAt(300)]);
        const pressed: number[] = [];
        keys.advance(50, (autoPress) => pressed.push(autoPress.time));
        expect(pressed).toEqual([]);
        keys.advance(250, (autoPress) => pressed.push(autoPress.time));
        keys.advance(250, (autoPress) => pressed.push(autoPress.time));
        expect(pressed).toEqual([100, 200]);
    });

    it("alternates K1 and K2 and counts each", () => {
        const keys = new AutoplayKeys([circleAt(100), circleAt(200), circleAt(300)]);
        keys.advance(100, () => {});
        expect(keys.down).toMatchObject({ K1: false, K2: true });
        keys.advance(200, () => {});
        expect(keys.down).toMatchObject({ K1: true, K2: false });
        keys.advance(300, () => {});
        expect(keys.counts).toMatchObject({ K1: 1, K2: 2 });
    });

    it("holds a circle briefly and a slider until it ends", () => {
        const keys = new AutoplayKeys([circleAt(100), { time: 500, endTime: 900, x: 0, y: 0 }]);
        keys.advance(100, () => {});
        keys.advance(150, () => {});
        expect(keys.down.K2).toBe(true);
        keys.advance(170, () => {});
        expect(keys.down.K2).toBe(false);
        keys.advance(800, () => {});
        expect(keys.down.K1).toBe(true);
        keys.advance(901, () => {});
        expect(keys.down.K1).toBe(false);
    });
});
