import { describe, expect, it } from "vitest";
import {
    colorChannels,
    cssHex,
    cssRgba,
    lerpColor,
    normalizedChannels,
    packColor,
    parseRgbTriplet,
    scaleColor,
} from "@/core/color";

describe("channels", () => {
    it("splits a colour into 0–255 and 0–1 channels", () => {
        expect(colorChannels(0xff8000)).toEqual([255, 128, 0]);
        expect(normalizedChannels(0xff0033)).toEqual([1, 0, 0.2]);
    });

    it("packs channels, rounding and clamping each (NaN → 0)", () => {
        expect(packColor(255, 128, 0)).toBe(0xff8000);
        expect(packColor(127.5, 0.4, 254.6)).toBe(0x8000ff);
        expect(packColor(300, -5, Number.NaN)).toBe(0xff0000);
    });

    it("writes CSS rgba() text", () => {
        expect(cssRgba(0x102030, 0.5)).toBe("rgba(16,32,48,0.5)");
    });

    it("writes CSS #rrggbb text, padded, without any alpha byte", () => {
        expect(cssHex(0x1db8c3)).toBe("#1db8c3");
        expect(cssHex(0x0000ff)).toBe("#0000ff");
        expect(cssHex(0x80f570ae)).toBe("#f570ae");
    });
});

describe("blending", () => {
    it("lerps channel by channel", () => {
        expect(lerpColor(0x000000, 0xffffff, 0)).toBe(0x000000);
        expect(lerpColor(0x000000, 0xffffff, 1)).toBe(0xffffff);
        expect(lerpColor(0x000000, 0xff0080, 0.5)).toBe(0x800040);
    });

    it("scales channels and saturates at 255", () => {
        expect(scaleColor(0x808080, 0.5)).toBe(0x404040);
        expect(scaleColor(0x808080, 4)).toBe(0xffffff);
    });
});

describe("parseRgbTriplet", () => {
    it('reads "r,g,b", ignoring spaces and a fourth alpha value', () => {
        expect(parseRgbTriplet("255, 128,0")).toBe(0xff8000);
        expect(parseRgbTriplet("1,2,3,128")).toBe(0x010203);
    });

    it("rejects what lazer's byte.Parse rejects: out of range, fractions, blanks, wrong part counts", () => {
        expect(parseRgbTriplet("300,0,0")).toBeNull();
        expect(parseRgbTriplet("1,-4,3")).toBeNull();
        expect(parseRgbTriplet("1,2,12.6")).toBeNull();
        expect(parseRgbTriplet("1,,3")).toBeNull();
        expect(parseRgbTriplet("0x10,2,3")).toBeNull();
        expect(parseRgbTriplet("1,2")).toBeNull();
        expect(parseRgbTriplet("1,2,3,4,5")).toBeNull();
        expect(parseRgbTriplet("1,x,3")).toBeNull();
    });

    it('accepts what byte.Parse accepts: a sign, "-0", and a fourth part it never reads', () => {
        expect(parseRgbTriplet("+1,-0,3")).toBe(0x010003);
        expect(parseRgbTriplet("1,2,3,not alpha")).toBe(0x010203);
    });
});
