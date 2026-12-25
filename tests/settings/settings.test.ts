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

describe("GameSettings.changesFrom", () => {
    it("finds nothing in this browser's own settings", () => {
        const settings = new GameSettings();
        settings.apply({ keyBindings: { leftButton: ["KeyZ"], rightButton: ["KeyX"] }, uiScale: 1.2 });
        expect(settings.changesFrom(settings.toJSON())).toEqual([]);
    });

    it("names exactly the keys apply would change, and changes nothing itself", () => {
        const settings = new GameSettings();
        expect(
            settings.changesFrom({ uiScale: 1.2, backgroundDim: settings.backgroundDim.value, showFps: true })
        ).toEqual(["uiScale", "showFps"]);
        expect(settings.uiScale.value).toBe(1);
        expect(settings.showFps.value).toBe(false);
    });

    it("ignores what apply would reject: a wrong type, an unknown enum value, an unknown key", () => {
        const settings = new GameSettings();
        expect(settings.changesFrom({ showFps: "yes", reduceMotion: "sometimes", noSuchSetting: 1 })).toEqual([]);
    });

    it("compares after the setting's own rules: a clamped number or a reordered record is no change", () => {
        const settings = new GameSettings();
        settings.apply({ uiScale: settings.uiScale.max, keyBindings: { leftButton: ["KeyZ"], rightButton: ["KeyX"] } });
        expect(
            settings.changesFrom({
                uiScale: settings.uiScale.max * 10,
                keyBindings: { rightButton: ["KeyX"], leftButton: ["KeyZ"] },
            })
        ).toEqual([]);
        expect(settings.changesFrom({ keyBindings: { leftButton: ["KeyX"], rightButton: ["KeyZ"] } })).toEqual([
            "keyBindings",
        ]);
    });

    it("counts the old Show HUD switch as the HUD visibility it migrates to", () => {
        const settings = new GameSettings();
        expect(settings.changesFrom({ showHud: false })).toEqual(["hudVisibility"]);
    });
});

describe("GameSettings.language", () => {
    it("starts unpicked, and takes only a language kosu has", () => {
        const settings = new GameSettings();
        expect(settings.language.value).toBeNull();
        settings.apply({ language: "de" });
        expect(settings.language.value).toBeNull();
        settings.apply({ language: "ja" });
        expect(settings.language.value).toBe("ja");
        // An unpicked language in a file (null) leaves the pick alone.
        settings.apply({ language: null });
        expect(settings.language.value).toBe("ja");
        expect(settings.changesFrom({ language: "jp" })).toEqual([]);
        expect(settings.changesFrom({ language: "en" })).toEqual(["language"]);
    });
});
