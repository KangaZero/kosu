import { afterEach, describe, expect, it } from "vitest";
import { isRecord } from "@/core/typeHelpers";
import {
    activeLocale,
    DEFAULT_LOCALE,
    formattingLocales,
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

describe("sentences built from values", () => {
    it("put English counts in the singular for 1 and the plural otherwise", () => {
        const { maintenance } = english.settings;
        expect(maintenance.stats(1, 1, "2 MB", 1)).toBe("1 beatmap set (1 difficulty, 2 MB) and 1 local score.");
        expect(maintenance.stats(0, 12, "2 MB", 1234)).toBe(
            "0 beatmap sets (12 difficulties, 2 MB) and 1,234 local scores."
        );
        expect(maintenance.deletedSome(1, 3)).toBe("Deleted 1 of 3 beatmap sets; the rest could not be removed.");
    });

    it("join lists the way each language does", () => {
        const actions = ["Back", "Select", "Skip cutscene"];
        expect(english.settings.bindings.unbound("Esc", actions)).toBe(
            "Esc was unbound from Back, Select, and Skip cutscene."
        );
        expect(japanese.settings.bindings.unbound("Esc", ["A", "B"])).toBe(
            "「A」、「B」から Esc の割り当てを解除しました。"
        );
    });

    it("give Japanese counts a counter word and grouped digits, with no plural forms", () => {
        expect(japanese.settings.maintenance.deleted(1234)).toContain("1,234 個");
        expect(japanese.settings.maintenance.deleted(1)).toContain("1 個");
    });
});

describe("labels built outside the settings panel", () => {
    it("read the dictionary when they are built, so they follow a language set at boot", async () => {
        const { captionOf } = await import("@/input/bindings");
        const { frameLimitOptions } = await import("@/app/frameLimit");
        const { SETTING_SLIDERS } = await import("@/settings/settingSliders");
        expect(captionOf("back")).toBe(english.actions.back);
        // Set after the modules loaded, as Game.boot does.
        setActiveLocale("ja");
        expect(captionOf("back")).toBe(japanese.actions.back);
        expect(frameLimitOptions().map((option) => option.label)).toContain(
            japanese.settings.graphics.frameLimiter.unlimited
        );
        expect(SETTING_SLIDERS.backgroundDim.caption()).toBe(japanese.sliders.backgroundDim);
    });
});

describe("formattingLocales", () => {
    it("puts the browser's own tags for the page's language first, then the bare language", () => {
        expect(formattingLocales(["en-GB", "ja-JP", "en-AU"])).toEqual(["en-GB", "en-AU", "en"]);
        expect(new Date(2026, 11, 25).toLocaleDateString(formattingLocales(["en-GB"]))).toBe("25/12/2026");
        setActiveLocale("ja");
        expect(formattingLocales(["en-GB", "not a tag!"])).toEqual(["ja"]);
    });
});
