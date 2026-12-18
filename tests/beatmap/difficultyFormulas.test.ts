import { describe, expect, it } from "vitest";
import {
    arForPreempt,
    difficultyRange,
    fadeInForPreempt,
    hiddenFadeOut,
    hitWindowsForOd,
    odForGreatWindow,
    preemptForAr,
} from "@/beatmap/difficultyFormulas";

describe("difficultyRange", () => {
    it("is min at 0, mid at 5, max at 10 and linear between", () => {
        expect(difficultyRange(0, 10, 20, 40)).toBe(10);
        expect(difficultyRange(5, 10, 20, 40)).toBe(20);
        expect(difficultyRange(10, 10, 20, 40)).toBe(40);
        expect(difficultyRange(7.5, 10, 20, 40)).toBe(30);
    });
});

describe("approach rate", () => {
    it("maps AR 0 / 5 / 10 to 1800 / 1200 / 450 ms", () => {
        expect(preemptForAr(0)).toBe(1800);
        expect(preemptForAr(5)).toBe(1200);
        expect(preemptForAr(10)).toBe(450);
    });

    it("inverts back to the AR on both sides of AR 5", () => {
        for (const approachRate of [0, 2.5, 5, 8, 9.3, 10, 11]) {
            expect(arForPreempt(preemptForAr(approachRate))).toBeCloseTo(approachRate, 10);
        }
    });

    it("fades in over 400 ms, shorter only past AR 10", () => {
        expect(fadeInForPreempt(preemptForAr(9))).toBe(400);
        expect(fadeInForPreempt(300)).toBeCloseTo(266.67, 2);
    });
});

describe("overall difficulty", () => {
    it("gives stable's hit windows", () => {
        expect(hitWindowsForOd(0)).toEqual({ w300: 80, w100: 140, w50: 200 });
        expect(hitWindowsForOd(10)).toEqual({ w300: 20, w100: 60, w50: 100 });
    });

    it("inverts the 300 window back to the OD", () => {
        expect(odForGreatWindow(hitWindowsForOd(8).w300)).toBe(8);
    });
});

describe("hiddenFadeOut", () => {
    const objectTime = 2000;
    const preempt = 1200;
    const fadeIn = 400;
    const fadeOutStart = objectTime - preempt + fadeIn;

    it("holds 1 until the fade-in ends, then reaches 0 after 30% of the approach", () => {
        expect(hiddenFadeOut(fadeOutStart, objectTime, preempt, fadeIn)).toBe(1);
        expect(hiddenFadeOut(fadeOutStart + preempt * 0.15, objectTime, preempt, fadeIn)).toBeCloseTo(0.5);
        expect(hiddenFadeOut(fadeOutStart + preempt * 0.3, objectTime, preempt, fadeIn)).toBe(0);
    });
});
