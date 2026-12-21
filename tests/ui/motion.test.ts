import { describe, expect, it } from "vitest";
import { Bindable } from "@/core/Bindable";
import type { ReduceMotionMode } from "@/settings/Settings";
import { resolveReducedMotion, syncReducedMotion } from "@/ui/motion";

/** A stand-in for matchMedia's result whose `matches` the test flips, firing `change` like the browser. */
class FakeMediaQuery extends EventTarget {
    matches: boolean;

    constructor(matches: boolean) {
        super();
        this.matches = matches;
    }

    flip(matches: boolean): void {
        this.matches = matches;
        this.dispatchEvent(new Event("change"));
    }
}

describe("resolveReducedMotion", () => {
    it.each([
        ["auto", false, false],
        ["auto", true, true],
        ["on", false, true],
        ["on", true, true],
        ["off", false, false],
        ["off", true, false],
    ] as const)("%s with the system preferring reduced=%s → %s", (mode, systemPrefersReduced, expected) => {
        expect(resolveReducedMotion(mode, systemPrefersReduced)).toBe(expected);
    });
});

describe("syncReducedMotion", () => {
    it("follows the system on auto, and the setting when forced", () => {
        const mode = new Bindable<ReduceMotionMode>("auto");
        const system = new FakeMediaQuery(false);
        const target = new Bindable(false);
        syncReducedMotion(mode, system, target);
        expect(target.value).toBe(false);

        system.flip(true);
        expect(target.value).toBe(true);

        mode.value = "off";
        expect(target.value).toBe(false);
        system.flip(false);
        system.flip(true);
        expect(target.value).toBe(false);

        mode.value = "on";
        expect(target.value).toBe(true);
    });

    it("stops following both once unsubscribed", () => {
        const mode = new Bindable<ReduceMotionMode>("auto");
        const system = new FakeMediaQuery(false);
        const target = new Bindable(false);
        const stop = syncReducedMotion(mode, system, target);
        stop();

        system.flip(true);
        mode.value = "on";
        expect(target.value).toBe(false);
    });
});
