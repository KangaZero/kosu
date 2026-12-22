import { type Container, Sprite, Texture, TextureSource } from "pixi.js";
import { describe, expect, it } from "vitest";
import { Judgements } from "@/gameplay/drawables/Judgements";
import type { LegacySkin, SkinTexture } from "@/skin/LegacySkin";
import { SkinChain } from "@/skin/SkinChain";
import { parseSkinIni } from "@/skin/SkinIni";

const CIRCLE_RADIUS = 32;
const IMAGE_SIZE = 64;

const image = (): SkinTexture => ({
    texture: new Texture({ source: new TextureSource({ width: IMAGE_SIZE, height: IMAGE_SIZE }) }),
    scale: 1,
});

/** A skin with exactly the named images. */
function skinWith(names: readonly string[]): LegacySkin {
    const images = new Map(names.map((name) => [name, image()]));
    return {
        config: parseSkinIni("[General]\nVersion: latest"),
        texture: (name: string) => images.get(name) ?? null,
        frames: (name: string) => {
            const single = images.get(name);
            return single ? [single] : [];
        },
    } as unknown as LegacySkin;
}

/** Visible sprites under `root`, the judgement layer's pooled pieces included. */
function visibleSprites(root: Container): number {
    let count = 0;
    for (const child of root.children) {
        if (child instanceof Sprite && child.visible) count++;
        count += visibleSprites(child);
    }
    return count;
}

describe("missed slider tail (lazer's IgnoreMiss → sliderendmiss)", () => {
    it("shows sliderendmiss when a skin has it", () => {
        const judgements = new Judgements(new SkinChain([{ skin: skinWith(["sliderendmiss"]) }]), CIRCLE_RADIUS);
        const before = visibleSprites(judgements);
        judgements.addTailMiss(100, 100, 0);
        expect(visibleSprites(judgements)).toBe(before + 1);
    });

    it("shows nothing when no skin has sliderendmiss (not slidertickmiss in its place)", () => {
        const judgements = new Judgements(new SkinChain([{ skin: skinWith(["slidertickmiss"]) }]), CIRCLE_RADIUS);
        const before = visibleSprites(judgements);
        judgements.addTailMiss(100, 100, 0);
        expect(visibleSprites(judgements)).toBe(before);
    });
});
