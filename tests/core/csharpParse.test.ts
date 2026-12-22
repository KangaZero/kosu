import { describe, expect, it } from "vitest";
import { parseBooleanWord, parseByte, parseDecimalPoint, parseFloat32, parseInt32 } from "@/core/csharpParse";

describe(".NET number parsing (what lazer's decoders accept)", () => {
    it("int.Parse: whitespace and a sign around digits, within Int32", () => {
        expect(parseInt32(" +12 ")).toBe(12);
        expect(parseInt32("-7")).toBe(-7);
        expect(parseInt32("2147483647")).toBe(2147483647);
        for (const text of ["", "1.0", "1e2", "0x10", "2147483648", "1 2", " 1"]) expect(parseInt32(text)).toBeNull();
    });

    it("byte.Parse: 0–255", () => {
        expect(parseByte("255")).toBe(255);
        expect(parseByte("-0")).toBe(0);
        for (const text of ["256", "-1", "", "1.5"]) expect(parseByte(text)).toBeNull();
    });

    it("float.Parse: sign, decimals, exponent and group separators", () => {
        expect(parseFloat32("-2.5")).toBe(-2.5);
        expect(parseFloat32(".5")).toBe(0.5);
        expect(parseFloat32("1,000.5")).toBe(1000.5);
        expect(parseFloat32("1E-1")).toBeCloseTo(0.1);
        for (const text of ["", ".", "0x10", "Infinity", "1e", "e2"]) expect(parseFloat32(text)).toBeNull();
    });

    it("decimal.TryParse with AllowDecimalPoint only: no sign, exponent or whitespace", () => {
        expect(parseDecimalPoint("2.7")).toBe(2.7);
        expect(parseDecimalPoint("2.")).toBe(2);
        expect(parseDecimalPoint(".5")).toBe(0.5);
        for (const text of ["", ".", "-1", "+1", "1e2", " 2", "1,0", "1".padEnd(40, "0")])
            expect(parseDecimalPoint(text)).toBeNull();
    });

    it("bool.TryParse: true/false in any case", () => {
        expect(parseBooleanWord(" TRUE ")).toBe(true);
        expect(parseBooleanWord("False")).toBe(false);
        expect(parseBooleanWord("1")).toBeNull();
    });
});
