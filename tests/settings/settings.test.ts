import { describe, expect, it } from "vitest";
import { GameSettings } from "@/settings/Settings";

describe("GameSettings.apply", () => {
    it("takes lists and records only in their own shape", () => {
        const settings = new GameSettings();
        settings.apply({
            keyBindings: ["KeyZ"],
            modSettings: [1, 2],
            bundledSeen: { 0: 5 },
        });
        expect(settings.keyBindings.value).toEqual({});
        expect(settings.modSettings.value).toEqual({});
        expect(settings.bundledSeen.value).toEqual([]);

        settings.apply({
            keyBindings: { leftButton: ["KeyZ"] },
            modSettings: { DT: { speedChange: 1.3 } },
            bundledSeen: [5, 6],
        });
        expect(settings.keyBindings.value).toEqual({ leftButton: ["KeyZ"] });
        expect(settings.modSettings.value).toEqual({ DT: { speedChange: 1.3 } });
        expect(settings.bundledSeen.value).toEqual([5, 6]);
    });

    it("drops a key binding list holding anything but key codes", () => {
        const settings = new GameSettings();
        settings.apply({ keyBindings: { leftButton: [42] } });
        expect(settings.keyBindings.value).toEqual({});
    });

    it("keeps reduce motion to auto, on or off", () => {
        const settings = new GameSettings();
        expect(settings.reduceMotion.value).toBe("auto");
        settings.apply({ reduceMotion: "sometimes" });
        expect(settings.reduceMotion.value).toBe("auto");
        settings.apply({ reduceMotion: "on" });
        expect(settings.reduceMotion.value).toBe("on");
    });

    it("keeps the renderer and song sort to their known values", () => {
        const settings = new GameSettings();
        settings.apply({ renderer: "vulkan", songSort: "rating" });
        expect(settings.renderer.value).toBe("auto");
        expect(settings.songSort.value).toBe("title");

        settings.apply({ renderer: "webgpu", songSort: "bpm" });
        expect(settings.renderer.value).toBe("webgpu");
        expect(settings.songSort.value).toBe("bpm");
    });
});
