import { describe, expect, it } from "vitest";
import type { HitWindows } from "@/beatmap/difficultyFormulas";
import { hitErrorColour } from "@/gameplay/hud/hitErrorColour";
import { Colors } from "@/ui/theme";

const WINDOWS: HitWindows = { great: 20, ok: 60, meh: 100 };

describe("hitErrorColour", () => {
    it("colours an error by the judgement it earns, early or late", () => {
        expect(hitErrorColour(-20, WINDOWS)).toBe(Colors.great);
        expect(hitErrorColour(45, WINDOWS)).toBe(Colors.ok);
        expect(hitErrorColour(-100, WINDOWS)).toBe(Colors.meh);
    });

    it("uses meh past every window, where the meters clamp", () => {
        expect(hitErrorColour(250, WINDOWS)).toBe(Colors.meh);
    });
});
