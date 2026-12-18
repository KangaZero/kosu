import { describe, expect, it } from "vitest";
import { labelledValues } from "@/core/labelled";

const SPEEDS = ["slow", "fast"] as const;

describe("labelledValues", () => {
    it("lists every member in the tuple's order with its label", () => {
        expect(labelledValues(SPEEDS, { fast: "Fast", slow: "Slow" })).toEqual([
            { value: "slow", label: "Slow" },
            { value: "fast", label: "Fast" },
        ]);
    });
});
