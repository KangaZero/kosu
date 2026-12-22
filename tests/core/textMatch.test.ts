import { describe, expect, it } from "vitest";
import {
    allowedTypos,
    editDistance,
    looseWords,
    matchesQuery,
    matchWord,
    normalizeText,
    searchable,
    searchWords,
} from "@/core/textMatch";

const NOTHING_LOOSE: ReadonlySet<string> = new Set();

describe("normalizeText", () => {
    it("lowercases, strips accents and turns punctuation into spaces", () => {
        expect(normalizeText("FREEDOM DiVE↓")).toBe("freedom dive");
        expect(normalizeText("Pokémon: Théme!")).toBe("pokemon theme");
        expect(normalizeText("ＦＵＬＬ")).toBe("full");
        expect(normalizeText(undefined)).toBe("");
    });

    it("keeps voiced kana whole instead of splitting off the dakuten", () => {
        expect(normalizeText("BORUTO-ボルト-")).toBe("boruto ボルト");
        expect(normalizeText("ガムシャラ")).toBe("ガムシャラ");
    });

    it("splits into words, and drops empty fields from a searchable", () => {
        expect(searchWords("  Kry.exe - Rift Walker ")).toEqual(["kry", "exe", "rift", "walker"]);
        expect(searchWords("—")).toEqual([]);
        expect(searchable(["Title", "", undefined, "a b"])).toEqual([["title"], ["a", "b"]]);
    });
});

describe("matchWord", () => {
    const freedomDive = searchable(["FREEDOM DiVE", "xi", "Nakagawa-Kanon", "touhou"]);

    it("finds lazer's substring matches, best tier first", () => {
        expect(matchWord("dive", freedomDive, false)).toBe("exact");
        expect(matchWord("free", freedomDive, false)).toBe("prefix");
        expect(matchWord("gawa", freedomDive, false)).toBe("substring");
        // The best tier across fields wins: a prefix in one field, the exact word in another.
        expect(matchWord("xi", searchable(["xing", "xi"]), false)).toBe("exact");
    });

    it("matches loosely only when asked", () => {
        expect(matchWord("freedomdive", freedomDive, false)).toBeNull();
        expect(matchWord("freedomdive", freedomDive, true)).toBe("joined");
        expect(matchWord("fd", freedomDive, true)).toBe("initials");
        expect(matchWord("nakagwa", freedomDive, true)).toBe("typo");
        expect(matchWord("bgdim", searchable(["Background dim"]), true)).toBe("subsequence");
        expect(matchWord("gamshra", searchable(["Gamushara (TV Size)"]), true)).toBe("subsequence");
        expect(matchWord("zzzz", freedomDive, true)).toBeNull();
    });

    it("prefers a typo to letters scattered across two words", () => {
        expect(matchWord("triangels", searchable(["triangles triangles"]), true)).toBe("typo");
    });

    it("never matches a number loosely: a mistyped id is another set", () => {
        expect(matchWord("1510389", searchable(["1510388"]), true)).toBeNull();
    });

    it("keeps loose matches inside one field", () => {
        expect(matchWord("ab", searchable(["alpha", "beta"]), true)).toBeNull();
        expect(matchWord("ab", searchable(["alpha beta"]), true)).toBe("initials");
    });
});

describe("typo limits", () => {
    it("allows no typo below 4 letters, one up to 7 and two from 8", () => {
        expect([3, 4, 7, 8].map(allowedTypos)).toEqual([0, 1, 1, 2]);
        expect(matchWord("lst", searchable(["lost"]), true)).toBeNull();
        expect(matchWord("sotrks", searchable(["works"]), true)).toBeNull();
        expect(matchWord("sotrks", searchable(["Sotarks"]), true)).toBe("typo");
        expect(matchWord("begninngs", searchable(["new beginnings"]), true)).toBe("typo");
    });

    it("counts a swap of neighbours as one edit and stops past the limit", () => {
        expect(editDistance("lsot", "lost", 1)).toBe(1);
        expect(editDistance("kitten", "sitting", 3)).toBe(3);
        expect(editDistance("kitten", "sitting", 1)).toBe(2);
        expect(editDistance("a", "abcdef", 2)).toBe(3);
    });
});

describe("fuzzy fallback", () => {
    const items = [searchable(["Chasers - Lost"]), searchable(["Locus 2025"]), searchable(["Rostik - Liquid"])];

    it("lets a word go loose only when no item has it as typed", () => {
        expect([...looseWords(["lost", "lsot", "xyz"], items)]).toEqual(["lsot", "xyz"]);
    });

    it("gives lazer's results for a word spelled right, and the closest for a typo", () => {
        const found = (query: string) => {
            const words = searchWords(query);
            const loose = looseWords(words, items);
            return items.filter((item) => matchesQuery(words, item, loose)).map((item) => item[0]?.[0]);
        };
        expect(found("lost")).toEqual(["chasers"]);
        expect(found("lsot")).toEqual(["chasers"]);
        expect(found("")).toEqual(["chasers", "locus", "rostik"]);
    });

    it("still matches everything lazer's substring search matches", () => {
        const lazerMatches: [field: string, term: string][] = [
            ["FREEDOM DiVE↓", "DiVE↓"],
            ["FREEDOM DiVE↓", "e↓"],
            ["FREEDOM DiVE↓", "dom"],
            ["j-pop rock", "j-pop"],
            ["j-pop rock", "-pop"],
            ["Kry.exe", "kry.exe"],
            ["Aresene's Bazaar", "e's"],
            ["CHiCO with HoneyWorks", "honeyw"],
            ["我武者羅 (TV Size)", "武者"],
            ["BORUTO-ボルト-", "ボルト"],
            ["c_o_n_n_e_r", "_n_"],
        ];
        for (const [field, term] of lazerMatches) {
            expect(field.toLowerCase().includes(term.toLowerCase())).toBe(true);
            expect(matchesQuery(searchWords(term), searchable([field]), NOTHING_LOOSE), `${term} in ${field}`).toBe(
                true
            );
        }
    });
});
