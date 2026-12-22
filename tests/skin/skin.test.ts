import { describe, expect, it } from "vitest";
import { LegacySkin, type SkinFiles } from "@/skin/LegacySkin";
import { SkinChain } from "@/skin/SkinChain";
import { parseSkinIni, readSkinIni, SKIN_DEFAULTS } from "@/skin/SkinIni";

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
            // In file order, like lazer's CustomComboColours.Add (Combo2 was written first).
            comboColours: [0x00ff00, 0xff0000],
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

    it("matches lazer's LegacyDecoder on lines, headers and comments", () => {
        const config = parseSkinIni(
            [
                "Name: before any header", // the file starts in [General]
                "[Fonts]",
                " [Colours]", // a header must start the line
                "ScorePrefix: a:b // trailing comment", // split at the first colon, comment cut
                "[colours]", // miscased: Enum.TryParse fails, so [General]
                "Author: me",
                "[NotASection]", // unknown: [General] too
                "CursorRotate: 0\rCursorExpand: 0", // a lone \r ends a line
                "cursorcentre: 0", // keys are case-sensitive
            ].join("\n")
        );
        expect(config).toMatchObject({
            name: "before any header",
            author: "me",
            scorePrefix: "a:b",
            cursorRotate: false,
            cursorExpand: false,
        });
        expect(config.cursorCentre).toBeUndefined();
    });

    it("lets a later line replace an earlier one even when it doesn't parse (the setting falls back)", () => {
        expect(parseSkinIni("[General]\nCursorRotate: 0\nCursorRotate: maybe").cursorRotate).toBeUndefined();
        expect(parseSkinIni("[General]\nCursorRotate: maybe\nCursorRotate: 0").cursorRotate).toBe(false);
    });

    it("parses each value with the .NET type lazer reads it as", () => {
        const read = (line: string) => parseSkinIni(`[General]\n${line}`);
        // AnimationFramerate is an int: a fraction fails.
        expect(read("AnimationFramerate: 24.5").animationFramerate).toBeUndefined();
        expect(read("AnimationFramerate: 24").animationFramerate).toBe(24);
        // Overlaps are floats: exponents and "," group separators parse, blanks don't.
        expect(read("HitCircleOverlap: -2.5").hitCircleOverlap).toBe(-2.5);
        expect(read("HitCircleOverlap: 1e1").hitCircleOverlap).toBe(10);
        expect(read("HitCircleOverlap: 1,000").hitCircleOverlap).toBe(1000);
        expect(read("HitCircleOverlap:").hitCircleOverlap).toBeUndefined();
        // Version is a decimal with only a decimal point allowed; "latest" is case-sensitive.
        expect(read("Version: 2.").version).toBe(2);
        expect(read("Version: -1").version).toBe(1);
        expect(read("Version: 1e2").version).toBe(1);
        expect(read("Version:").version).toBe(1);
        expect(read("Version: Latest").version).toBe(1);
    });

    it("keeps Combo1–Combo8 in file order, repeats included, and ignores other Combo keys", () => {
        const config = parseSkinIni(
            ["[Colours]", "Combo3: 3,3,3", "Combo 1: 1,1,1", "Combo9: 9,9,9", "Combo3: 4,4,4", "Combo0: 0,0,0"].join(
                "\n"
            )
        );
        expect(config.comboColours).toEqual([0x030303, 0x010101, 0x040404]);
    });

    it("reports what it skips with line numbers, and names near misses in case", () => {
        const { warnings } = readSkinIni(
            [
                "[General]",
                "cursorrotate: 0",
                "CursorExpand: maybe",
                "Version: two",
                "[colours]",
                "[Colours]",
                "combo1: 1,2,3",
                "sliderborder: 1,2,3",
                "SliderBall: 300,0,0",
                "Combo9: 9,9,9", // a custom colour lazer keeps quietly
                "[Mania]",
                "Keys: 4", // a key kosu doesn't read: no warning
            ].join("\n")
        );
        expect(warnings).toEqual([
            { line: 4, message: 'Version: "two" isn\'t a version (a number or "latest")' },
            { line: 5, message: "Unknown section [colours], read as [General] (did you mean [Colours]?)" },
            { line: 7, message: "Unknown colour combo1 (did you mean Combo1?)" },
            { line: 8, message: "Unknown colour sliderborder (did you mean SliderBorder?)" },
            { line: 9, message: 'SliderBall: "300,0,0" isn\'t a colour (R,G,B with each part 0–255)' },
            { line: 2, message: "Unknown setting cursorrotate (did you mean CursorRotate?)" },
            { line: 3, message: 'CursorExpand: "maybe" can\'t be read, so the default applies' },
        ]);
    });

    it("reads a clean skin.ini without warnings", () => {
        expect(readSkinIni("[General]\nName: Clean\nVersion: 2.7\n[Colours]\nCombo1: 1,2,3").warnings).toEqual([]);
    });

    it("rejects a Version past System.Decimal's range, as decimal.TryParse does", () => {
        expect(parseSkinIni(`[General]\nVersion: 1${"0".repeat(40)}`).version).toBe(1);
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

    it("reads a UTF-16 skin.ini, as lazer's StreamReader does from its byte order mark", async () => {
        const text = "\uFEFF[General]\r\nName: 蜜柑\r\nCursorRotate: 0";
        const view = new DataView(new ArrayBuffer(text.length * 2));
        for (let unit = 0; unit < text.length; unit++) view.setUint16(unit * 2, text.charCodeAt(unit), true);
        const source: SkinFiles = { files: ["skin.ini"], readBytes: async () => new Uint8Array(view.buffer) };
        const skin = await LegacySkin.load(source, null, { textures: false, samples: false });
        expect(skin.config).toMatchObject({ name: "蜜柑", cursorRotate: false });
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

    it("reads the key counter's scoreentry glyphs, whose prefix no skin.ini setting changes", async () => {
        const read: string[] = [];
        const source: SkinFiles = {
            files: ["scoreentry-0.png", "scoreentry-x.png", "scoreentry-junk.png"],
            readBytes: async (path) => {
                read.push(path);
                return new Uint8Array();
            },
        };
        await LegacySkin.load(source, null, { ini: false, samples: false });
        expect(read.sort()).toEqual(["scoreentry-0.png", "scoreentry-x.png"]);
    });

    it("prefers @2x images, but a beatmap skin reads 1x only (lazer's LegacyBeatmapSkin)", async () => {
        const readWith = async (highResolution: boolean) => {
            const read: string[] = [];
            const source: SkinFiles = {
                files: ["hitcircle.png", "hitcircle@2x.png", "approachcircle@2x.png"],
                readBytes: async (path) => {
                    read.push(path);
                    return new Uint8Array();
                },
            };
            await LegacySkin.load(source, null, { ini: false, samples: false, highResolution });
            return read.sort();
        };
        expect(await readWith(true)).toEqual(["approachcircle@2x.png", "hitcircle@2x.png"]);
        expect(await readWith(false)).toEqual(["hitcircle.png"]);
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
