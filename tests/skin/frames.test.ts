import { Texture, TextureSource } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LegacySkin, type SkinFiles } from "@/skin/LegacySkin";

const IMAGE_SIZE = 4;

/** A skin of empty image files: decoding is stubbed, so only the file names matter. */
async function skinOf(files: readonly string[]): Promise<LegacySkin> {
    vi.stubGlobal("createImageBitmap", async () => ({}));
    vi.spyOn(Texture, "from").mockImplementation(
        () => new Texture({ source: new TextureSource({ width: IMAGE_SIZE, height: IMAGE_SIZE }) })
    );
    const source: SkinFiles = { files, readBytes: async () => new Uint8Array() };
    return LegacySkin.load(source, null, { ini: false, samples: false });
}

describe("animation frame names (lazer's GetTextures separators)", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("reads name-0, name-1…", async () => {
        const skin = await skinOf(["followpoint-0.png", "followpoint-1.png"]);
        expect(skin.frames("followpoint")).toHaveLength(2);
    });

    it("ignores frames without the dash, falling back to the still", async () => {
        const skin = await skinOf(["followpoint.png", "followpoint0.png", "followpoint1.png"]);
        const [still, ...rest] = skin.frames("followpoint");
        expect(still).toBe(skin.texture("followpoint"));
        expect(rest).toHaveLength(0);
    });

    it("reads the slider ball as sliderb0, sliderb1… and ignores sliderb-0", async () => {
        expect(
            await skinOf(["sliderb0.png", "sliderb1.png", "sliderb2.png"]).then((skin) => skin.frames("sliderb"))
        ).toHaveLength(3);
        expect(await skinOf(["sliderb-0.png", "sliderb-1.png"]).then((skin) => skin.frames("sliderb"))).toHaveLength(0);
    });
});
