import { describe, expect, it } from "vitest";
import { jsonEqual } from "@/core/jsonEqual";

describe("jsonEqual", () => {
    it("compares records by key whatever the order, and lists in order", () => {
        expect(jsonEqual({ a: [1, 2], b: { c: "x" } }, { b: { c: "x" }, a: [1, 2] })).toBe(true);
        expect(jsonEqual([1, 2], [2, 1])).toBe(false);
        expect(jsonEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
        expect(jsonEqual({ a: 1, b: undefined }, { a: 1, c: undefined })).toBe(false);
    });

    it("tells a list from a record and compares the rest by Object.is", () => {
        expect(jsonEqual([], {})).toBe(false);
        expect(jsonEqual(null, {})).toBe(false);
        expect(jsonEqual(Number.NaN, Number.NaN)).toBe(true);
        expect(jsonEqual(1, "1")).toBe(false);
    });
});
