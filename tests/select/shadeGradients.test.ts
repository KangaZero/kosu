import { describe, expect, it } from "vitest";
import { shadeGradient, wedgeCardGradient } from "@/screens/select/visuals";

describe("shared shade gradients", () => {
    it("reuses the wedge card gradient instead of making one per redraw", () => {
        expect(wedgeCardGradient()).toBe(wedgeCardGradient());
    });

    it("reuses a shade per argument set", () => {
        expect(shadeGradient(0.6, 0)).toBe(shadeGradient(0.6, 0));
        expect(shadeGradient(0.6, 0, true)).toBe(shadeGradient(0.6, 0, true));
    });

    it("keeps different argument sets apart", () => {
        expect(shadeGradient(0.6, 0)).not.toBe(shadeGradient(0.6, 0, true));
        expect(shadeGradient(0.6, 0)).not.toBe(shadeGradient(0.5, 0));
        expect(shadeGradient(0.6, 0)).not.toBe(shadeGradient(0.6, 0.1));
    });
});
