import { Texture, TextureSource } from "pixi.js";
import { describe, expect, it } from "vitest";
import { spinnerStyle } from "@/gameplay/drawables/LegacySpinnerBody";
import type { LegacySkin, SkinTexture } from "@/skin/LegacySkin";
import { SkinChain } from "@/skin/SkinChain";
import { parseSkinIni } from "@/skin/SkinIni";

const IMAGE_SIZE = 16;

const image = (): SkinTexture => ({
    texture: new Texture({ source: new TextureSource({ width: IMAGE_SIZE, height: IMAGE_SIZE }) }),
    scale: 1,
});

/** A skin with the named images and the given skin.ini text. */
function skinWith(names: readonly string[], ini: string): LegacySkin {
    const images = new Map(names.map((name) => [name, image()]));
    return {
        config: parseSkinIni(ini),
        texture: (name: string) => images.get(name) ?? null,
        frames: (name: string) => {
            const single = images.get(name);
            return single ? [single] : [];
        },
    } as unknown as LegacySkin;
}

const styleOf = (names: readonly string[], ini: string) =>
    spinnerStyle(new SkinChain([{ skin: skinWith(names, ini) }]));

describe("spinner style (lazer's OsuLegacySkinTransformer)", () => {
    it("is new style with spinner-top and no background, whatever the Version", () => {
        expect(styleOf(["spinner-top", "spinner-circle"], "[General]\nName: no version line")).toBe("new");
        expect(styleOf(["spinner-top", "spinner-circle"], "[General]\nVersion: 1")).toBe("new");
    });

    it("is old style with spinner-background", () => {
        expect(styleOf(["spinner-background", "spinner-top"], "[General]\nVersion: latest")).toBe("old");
    });

    it("leaves a skin with only spinner-circle to the next skin, even at Version 1", () => {
        expect(styleOf(["spinner-circle"], "[General]\nVersion: 1")).toBeNull();
    });
});
