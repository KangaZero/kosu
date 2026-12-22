import { Texture, TextureSource } from "pixi.js";
import { describe, expect, it } from "vitest";
import { HealthBar } from "@/gameplay/hud/HealthBar";
import type { LegacySkin, SkinTexture } from "@/skin/LegacySkin";
import { SkinChain } from "@/skin/SkinChain";
import { parseSkinIni, type SkinConfig } from "@/skin/SkinIni";

const BAR_TEXTURE_SIZE = 16;

const image = (): SkinTexture => ({
    texture: new Texture({ source: new TextureSource({ width: BAR_TEXTURE_SIZE, height: BAR_TEXTURE_SIZE }) }),
    scale: 1,
});

/** A skin with the named health bar images and the given skin.ini. */
function skinWith(names: readonly string[], config: SkinConfig): LegacySkin {
    const images = new Map(names.map((name) => [name, image()]));
    return {
        config,
        texture: (name: string) => images.get(name) ?? null,
        frames: (name: string) => {
            const single = images.get(name);
            return single ? [single] : [];
        },
    } as unknown as LegacySkin;
}

describe("health bar style (lazer's LegacyHealthDisplay)", () => {
    it("is new style when the skin with scorebar-bg has scorebar-marker, whatever its Version", () => {
        const oldVersion = skinWith(["scorebar-bg", "scorebar-marker"], parseSkinIni("[General]\nVersion: 1"));
        expect(new HealthBar(new SkinChain([{ skin: oldVersion }])).newStyle).toBe(true);
    });

    it("is old style (scorebar-ki) when that skin has no marker, even at Version 2", () => {
        const newVersion = skinWith(["scorebar-bg", "scorebar-ki"], parseSkinIni("[General]\nVersion: 2.5"));
        expect(new HealthBar(new SkinChain([{ skin: newVersion }])).newStyle).toBe(false);
    });

    it("looks for the marker only on the skin that has scorebar-bg", () => {
        const top = skinWith(["scorebar-bg"], parseSkinIni("[General]\nVersion: latest"));
        const below = skinWith(["scorebar-bg", "scorebar-marker"], parseSkinIni("[General]\nVersion: latest"));
        expect(new HealthBar(new SkinChain([{ skin: top }, { skin: below }])).newStyle).toBe(false);
    });

    it("is old style when no skin has scorebar-bg", () => {
        const bare = skinWith(["scorebar-marker"], parseSkinIni(""));
        expect(new HealthBar(new SkinChain([{ skin: bare }])).newStyle).toBe(false);
    });
});
