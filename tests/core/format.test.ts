import { describe, expect, it } from "vitest";
import { formatAccuracy } from "@/core/format";

describe("formatAccuracy", () => {
    it("floors to 0.01% like lazer, so a near-perfect play never reads 100%", () => {
        expect(formatAccuracy(0.98765)).toBe("98.76%");
        expect(formatAccuracy(0.99996)).toBe("99.99%");
        expect(formatAccuracy(1)).toBe("100.00%");
    });

    it("survives float error at exact steps", () => {
        expect(formatAccuracy(0.29)).toBe("29.00%");
        expect(formatAccuracy(0.57)).toBe("57.00%");
    });

    it("reads 0.00% for nothing and clamps out-of-range values", () => {
        expect(formatAccuracy(Number.NaN)).toBe("0.00%");
        expect(formatAccuracy(-0.5)).toBe("0.00%");
        expect(formatAccuracy(1.5)).toBe("100.00%");
    });
});
