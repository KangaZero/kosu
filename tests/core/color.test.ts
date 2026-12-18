import { describe, expect, it } from "vitest";
import {
    colorChannels,
    cssRgba,
    hslColor,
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

describe("hslColor", () => {
    it("matches the primary hues and greys", () => {
        expect(hslColor(0, 1, 0.5)).toBe(0xff0000);
        expect(hslColor(120, 1, 0.5)).toBe(0x00ff00);
        expect(hslColor(240, 1, 0.5)).toBe(0x0000ff);
        expect(hslColor(200, 0, 0.5)).toBe(0x808080);
    });

    it("wraps hues outside 0–360°", () => {
        expect(hslColor(-120, 1, 0.5)).toBe(hslColor(240, 1, 0.5));
        expect(hslColor(480, 1, 0.5)).toBe(hslColor(120, 1, 0.5));
    });
});

describe("parseRgbTriplet", () => {
    it('reads "r,g,b", ignoring spaces and a fourth alpha value', () => {
        expect(parseRgbTriplet("255, 128,0")).toBe(0xff8000);
        expect(parseRgbTriplet("1,2,3,128")).toBe(0x010203);
    });

    it("clamps channels and rejects missing or non-numeric ones", () => {
        expect(parseRgbTriplet("300,-4,12.6")).toBe(0xff000d);
        expect(parseRgbTriplet("1,2")).toBeNull();
        expect(parseRgbTriplet("1,x,3")).toBeNull();
    });
});
