import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_LOCALE, setActiveLocale, strings } from "@/localisation";

/** 5 March 2026, 09:04 local time: single-digit day, hour and minute show the padding. */
const SET_AT = new Date(2026, 2, 5, 9, 4).getTime();

describe("results date", () => {
    afterEach(() => setActiveLocale(DEFAULT_LOCALE));

    it("writes English day first with a short month and a 24-hour clock", () => {
        expect(strings().results.dateTime(SET_AT)).toBe("5 Mar 2026 09:04");
    });

    it("writes Japanese year first", () => {
        setActiveLocale("ja");
        expect(strings().results.dateTime(SET_AT)).toBe("2026/03/05 09:04");
    });
});
