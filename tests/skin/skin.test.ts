import { describe, expect, it } from "vitest";
import { LegacySkin, type SkinFiles } from "@/skin/LegacySkin";
import { SkinChain } from "@/skin/SkinChain";
import { parseSkinIni, SKIN_DEFAULTS } from "@/skin/SkinIni";

const files = (map: Record<string, string>): SkinFiles => ({
    files: Object.keys(map),
    readBytes: async (p) => new TextEncoder().encode(map[p]),
});

describe("skin.ini", () => {
    it("reads general, colours and fonts", () => {
        const c = parseSkinIni(
            [
                "// comment",
                "[General]",
                "Name: My Skin",
                "Author: me",
                "Version: latest",
                "CursorRotate: 0",
                "AnimationFramerate: 24",
                "HitCircleOverlayAboveNumer: 0",
                "[Colours]",
                "Combo2: 0,255,0",
                "Combo1: 255,0,0",
                "SliderBorder: 10,20,30,255",
                "Combo3: bad",
                "[Fonts]",
                "HitCirclePrefix: fonts\\default",
                "HitCircleOverlap: 3",
                "ScorePrefix: score",
            ].join("\r\n")
        );
        expect(c).toMatchObject({
            name: "My Skin",
            author: "me",
            version: 2.7,
            cursorRotate: false,
            animationFramerate: 24,
            hitCircleOverlayAboveNumber: false,
            comboColours: [0xff0000, 0x00ff00],
            sliderBorder: 0x0a141e,
            hitCirclePrefix: "fonts/default",
            hitCircleOverlap: 3,
            scorePrefix: "score",
        });
        expect(c.cursorExpand).toBeUndefined();
    });

    it("reads settings from any section but [Colours], like lazer's one ConfigDictionary", () => {
        const config = parseSkinIni(
            [
                "[General]",
                "ScorePrefix: numbers",
                "[Fonts]",
                "CursorExpand: 0",
                "Name: not a name",
                "[Mania]",
                "ComboOverlap: 4",
                "[CatchTheBeat]",
                "CursorCentre: 0",
                "[Colours]",
                "CursorRotate: 0",
            ].join("\n")
        );
        expect(config).toMatchObject({ scorePrefix: "numbers", cursorExpand: false, comboOverlap: 4 });
        // Name, Author and Version count in [General] only; [CatchTheBeat] and [Colours] hold no settings.
        expect(config.name).toBeUndefined();
        expect(config.cursorCentre).toBeUndefined();
        expect(config.cursorRotate).toBeUndefined();
    });

    it("reads booleans as lazer does: true/false in any case, else an integer that isn't 0", () => {
        const flags = (value: string) => parseSkinIni(`[General]\nCursorRotate: ${value}`).cursorRotate;
        expect(flags("2")).toBe(true);
        expect(flags("-1")).toBe(true);
        expect(flags("0")).toBe(false);
        expect(flags("TRUE")).toBe(true);
        expect(flags("False")).toBe(false);
        expect(flags("yes")).toBeUndefined();
        expect(flags("")).toBeUndefined();
    });

    it("gives a skin.ini without a Version line, even an empty one, Version 1.0", () => {
        expect(parseSkinIni("").version).toBe(1);
        expect(parseSkinIni("[General]\nName: Old").version).toBe(1);
        expect(parseSkinIni("[General]\nVersion: 2.5").version).toBe(2.5);
    });
});

describe("legacy skins and the chain", () => {
    it("finds skin.ini in a skin zipped inside one folder", async () => {
        const skin = await LegacySkin.load(
            files({ "My Skin/skin.ini": "[General]\nName: Nested", "My Skin/hitcircle.png": "" }),
            null,
            { textures: false }
        );
        expect(skin.config.name).toBe("Nested");
    });

    it("finds that folder in a macOS zip too (resource forks under __MACOSX/ aren't a second folder)", async () => {
        const skin = await LegacySkin.load(
            files({
                "My Skin/skin.ini": "[General]\nName: Zipped on a Mac",
                "__MACOSX/My Skin/._skin.ini": "",
            }),
            null,
            { textures: false }
        );
        expect(skin.config.name).toBe("Zipped on a Mac");
    });

    it("reads font glyphs from subfolders (ScorePrefix: fonts\\score) but elements only from the root", async () => {
        const read: string[] = [];
        const src: SkinFiles = {
            files: ["skin.ini", "fonts/score-0.png", "fonts/hitcircle.png", "hitcircle.png", "readme.txt"],
            readBytes: async (p) => {
                read.push(p);
                return new TextEncoder().encode(p === "skin.ini" ? "[Fonts]\nScorePrefix: fonts\\score" : "");
            },
        };
        await LegacySkin.load(src, null, { samples: false });
        expect(read.sort()).toEqual(["fonts/score-0.png", "hitcircle.png", "skin.ini"]);
    });

    it("falls through layers per setting, and skips disabled config", async () => {
        const top = await LegacySkin.load(files({ "skin.ini": "[General]\nCursorRotate: 0" }), null, {
            textures: false,
        });
        const mid = await LegacySkin.load(
            files({ "skin.ini": "[General]\nCursorRotate: 1\nCursorExpand: 0\n[Colours]\nCombo1: 1,2,3" }),
            null,
            { textures: false }
        );
        const chain = new SkinChain([
            { skin: null, config: { comboColours: [0xabcdef] }, useConfig: false },
            { skin: top },
            { skin: mid },
        ]);
        expect(chain.config("cursorRotate")).toBe(false);
        expect(chain.config("cursorExpand")).toBe(false);
        expect(chain.config("comboColours")).toEqual([0x010203]);
        expect(chain.config("hitCirclePrefix")).toBe(SKIN_DEFAULTS.hitCirclePrefix);
        const withMap = new SkinChain([{ skin: null, config: { comboColours: [0xabcdef] } }, { skin: mid }]);
        expect(withMap.config("comboColours")).toEqual([0xabcdef]);
        // An empty colour list (a map without colours) doesn't hide the skin's.
        const empty = new SkinChain([{ skin: null, config: { comboColours: [] } }, { skin: mid }]);
        expect(empty.config("comboColours")).toEqual([0x010203]);
    });

    it("times animations by AnimationFramerate", () => {
        const chain = new SkinChain([{ skin: null, config: { animationFramerate: 20 } }]);
        expect(chain.frameDuration(4)).toBe(50);
        expect(new SkinChain([]).frameDuration(4)).toBe(250);
    });
});
