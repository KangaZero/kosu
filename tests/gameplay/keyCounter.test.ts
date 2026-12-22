import { type Container, Sprite, Texture, TextureSource } from "pixi.js";
import { describe, expect, it } from "vitest";
import { LegacyKeyCounter } from "@/gameplay/hud/KeyCounter";
import { LegacySpriteText } from "@/gameplay/hud/SpriteText";
import type { GameplayButton } from "@/gameplay/input/GameplayInput";
import type { LegacySkin, SkinTexture } from "@/skin/LegacySkin";
import { SkinChain } from "@/skin/SkinChain";
import { parseSkinIni, SKIN_DEFAULTS } from "@/skin/SkinIni";

const IMAGE_SIZE = 16;
const FRAME_MS = 16;
const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

const image = (): SkinTexture => ({
    texture: new Texture({ source: new TextureSource({ width: IMAGE_SIZE, height: IMAGE_SIZE }) }),
    scale: 1,
});

/** A skin holding exactly the named images. */
function skinWith(images: Map<string, SkinTexture>): LegacySkin {
    return {
        config: parseSkinIni(""),
        texture: (name: string) => images.get(name) ?? null,
        frames: (name: string) => {
            const single = images.get(name);
            return single ? [single] : [];
        },
    } as unknown as LegacySkin;
}

const firstKeyDown: Record<GameplayButton, boolean> = { K1: true, K2: false, M1: false, M2: false };
const firstKeyPressedOnce: Record<GameplayButton, number> = { K1: 1, K2: 0, M1: 0, M2: 0 };

function scoreEntryTexts(root: Container): LegacySpriteText[] {
    const found: LegacySpriteText[] = [];
    const walk = (node: Container): void => {
        if (node instanceof LegacySpriteText) found.push(node);
        for (const child of node.children) walk(child);
    };
    walk(root);
    return found;
}

describe("legacy key counter font (lazer's LegacyKeyCounter, LegacyFont.ScoreEntry)", () => {
    const overlay = (withScoreEntry: boolean): LegacyKeyCounter => {
        const images = new Map<string, SkinTexture>([
            ["inputoverlay-key", image()],
            ["inputoverlay-background", image()],
        ]);
        const digitImages = new Map(DIGITS.map((digit) => [`scoreentry-${digit}`, image()]));
        if (withScoreEntry) for (const [name, texture] of digitImages) images.set(name, texture);
        const counter = LegacyKeyCounter.create(new SkinChain([{ skin: skinWith(images) }]), "lazer", false);
        if (!counter) throw new Error("the skin has both overlay images");
        return counter;
    };

    it("counts presses in the skin's scoreentry glyphs, tinted InputOverlayText", () => {
        const counter = overlay(true);
        counter.update(FRAME_MS, firstKeyDown, firstKeyPressedOnce);
        const texts = scoreEntryTexts(counter);
        expect(texts.length).toBeGreaterThan(0);
        const first = texts[0]!;
        expect(first.text).toBe("1");
        expect(first.tint).toBe(SKIN_DEFAULTS.inputOverlayText);
        expect(first.children.filter((child) => child instanceof Sprite && child.visible)).toHaveLength(1);
    });

    it("keeps kosu's font when the skin has no scoreentry-0", () => {
        expect(scoreEntryTexts(overlay(false))).toHaveLength(0);
    });
});
