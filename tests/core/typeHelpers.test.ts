import { describe, expect, it } from "vitest";
import { elementAt } from "@/core/typeHelpers";

describe("elementAt", () => {
    it("reads an array element in range and throws out of range", () => {
        const letters = ["a", "b", "c"];
        expect(elementAt(letters, 0)).toBe("a");
        expect(elementAt(letters, 2)).toBe("c");
        expect(() => elementAt(letters, 3)).toThrow(new RangeError("Index 3 is out of range (length 3)."));
        expect(() => elementAt(letters, -1)).toThrow(RangeError);
    });

    it("reads typed arrays, zero included, and throws out of range", () => {
        const bytes = new Uint8Array([7, 0, 255]);
        expect(elementAt(bytes, 1)).toBe(0);
        expect(elementAt(bytes, 2)).toBe(255);
        expect(() => elementAt(bytes, 3)).toThrow(RangeError);
    });
});
