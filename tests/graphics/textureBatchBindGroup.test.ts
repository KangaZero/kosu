import { type BindGroup, Texture, TextureSource } from "pixi.js";
import { describe, expect, it } from "vitest";
import {
    evictTextureBatchBindGroups,
    getTextureBatchBindGroup,
    textureBatchBindGroupCount,
} from "@/graphics/textureBatchBindGroup";

const MAX_TEXTURES = 2;

function texture(): TextureSource {
    return new TextureSource({ width: 4, height: 4 });
}

function key(group: BindGroup): [number, number] {
    return [group._keyLow, group._keyHigh];
}

describe("texture batch bind groups", () => {
    it("re-keys a cached group when one of its textures is destroyed, binding the empty texture", () => {
        evictTextureBatchBindGroups(0);
        const kept = texture();
        const doomed = texture();
        const group = getTextureBatchBindGroup([kept, doomed], 2, MAX_TEXTURES);
        const before = key(group);
        expect(textureBatchBindGroupCount()).toBe(1);

        doomed.destroy();

        expect(textureBatchBindGroupCount()).toBe(0);
        expect(group.resources[2]).toBe(Texture.EMPTY.source);
        expect(group.resources[0]).toBe(kept);
        expect(key(group)).not.toEqual(before);
    });

    it("re-keys an evicted group from its current textures when it is drawn again", () => {
        evictTextureBatchBindGroups(0);
        const kept = texture();
        const doomed = texture();
        const group = getTextureBatchBindGroup([kept, doomed], 2, MAX_TEXTURES);
        evictTextureBatchBindGroups(0);
        const before = key(group);

        // Destroyed while evicted: the group isn't listening, so it only notices on its next use.
        doomed.destroy();
        expect(group.resources[2]).toBe(doomed);
        group._touch(0);

        expect(group.resources[2]).toBe(Texture.EMPTY.source);
        expect(key(group)).not.toEqual(before);
    });
});
