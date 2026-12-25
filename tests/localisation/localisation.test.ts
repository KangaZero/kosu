import { afterEach, describe, expect, it } from "vitest";
import { isRecord } from "@/core/typeHelpers";
import {
    activeLocale,
    DEFAULT_LOCALE,
    isLocale,
    LOCALE_NAMES,
    LOCALES,
    languageUrl,
    resolveLocale,
    setActiveLocale,
    strings,
} from "@/localisation";
import { english } from "@/localisation/en";
import { japanese } from "@/localisation/ja";

const NONE = { param: null, saved: null, browser: [] } as const;

afterEach(() => {
    setActiveLocale(DEFAULT_LOCALE);
});

describe("resolveLocale", () => {
    it("takes a ?lang= link first, over the saved pick and the browser", () => {
        expect(resolveLocale({ param: "ja", saved: "en", browser: ["en-GB"] })).toBe("ja");
    });

    it("takes the saved pick over the browser, so English on a Japanese system sticks", () => {
        expect(resolveLocale({ param: null, saved: "en", browser: ["ja-JP"] })).toBe("en");
    });

    it("guesses from the browser's languages, in order, by their language subtag", () => {
        expect(resolveLocale({ ...NONE, browser: ["ja-JP", "en-US"] })).toBe("ja");
        expect(resolveLocale({ ...NONE, browser: ["de-DE", "ja"] })).toBe("ja");
    });

    it("falls back to English, and ignores a ?lang= or tag kosu doesn't have", () => {
        expect(resolveLocale(NONE)).toBe("en");
        expect(resolveLocale({ param: "jp", saved: null, browser: ["fr-FR", "not a tag!"] })).toBe("en");
        expect(resolveLocale({ param: "", saved: "ja", browser: [] })).toBe("ja");
    });
});

describe("languageUrl", () => {
    it("sets ?lang= and keeps the other parameters and the hash", () => {
        expect(languageUrl("https://example.test/kosu/?q=camellia&lang=en#top", "ja")).toBe(
            "https://example.test/kosu/?q=camellia&lang=ja#top"
        );
        expect(languageUrl("https://example.test/kosu/", "en")).toBe("https://example.test/kosu/?lang=en");
    });
});

/** Every leaf's path in a dictionary, with what kind of value sits there. */
function leaves(dictionary: unknown, prefix = ""): string[] {
    if (!isRecord(dictionary)) return [`${prefix}:${typeof dictionary}`];
    return Object.entries(dictionary).flatMap(([key, value]) => leaves(value, `${prefix}.${key}`));
}

describe("dictionaries", () => {
    it("give Japanese exactly English's keys, each a non-empty string or a function", () => {
        expect(leaves(japanese)).toEqual(leaves(english));
        for (const leaf of leaves(english)) expect(leaf).toMatch(/:(string|function)$/);
        const empty = (dictionary: unknown): boolean =>
            isRecord(dictionary) ? Object.values(dictionary).some(empty) : dictionary === "";
        expect(empty(english) || empty(japanese)).toBe(false);
    });

    it("name each language in itself, and strings() follows the active language", () => {
        expect(LOCALES.map((locale) => LOCALE_NAMES[locale])).toEqual(["English", "日本語"]);
        expect(strings().settings.header.title).toBe("settings");
        setActiveLocale("ja");
        expect(activeLocale()).toBe("ja");
        expect(strings().settings.header.title).toBe("設定");
        expect(isLocale("ja") && !isLocale("jp") && !isLocale(null)).toBe(true);
    });
});
