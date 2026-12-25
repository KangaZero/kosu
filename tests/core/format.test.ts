import { afterEach, describe, expect, it } from "vitest";
import {
    floorToDecimals,
    formatAccuracy,
    formatAge,
    formatBytes,
    formatCompactNumber,
    formatMultiplier,
    formatNumber,
    formatOffsetMs,
    formatPercent,
    formatPlayTime,
    formatStars,
    formatTime,
    formatTimeAgo,
} from "@/core/format";
import { DEFAULT_LOCALE, setActiveLocale } from "@/localisation";

describe("floorToDecimals", () => {
    it("floors, never rounds up", () => {
        expect(floorToDecimals(6.9999, 2)).toBe(6.99);
        expect(floorToDecimals(4.009, 2)).toBe(4);
    });

    it("keeps exact decimals that plain flooring would drop a step", () => {
        // Math.floor(2.01 * 100) / 100 is 2, and 73 of 0.00–14.99 fail the same way.
        for (let hundredths = 0; hundredths < 1500; hundredths++) {
            const value = hundredths / 100;
            expect(floorToDecimals(value, 2)).toBe(value);
        }
    });
});

describe("formatStars", () => {
    it("floors to 0.01 like lazer, so 6.9999 never reads 7.00", () => {
        expect(formatStars(6.9999)).toBe("6.99");
        expect(formatStars(2.01)).toBe("2.01");
        expect(formatStars(5)).toBe("5.00");
    });

    it("reads ? while the rating is unknown", () => {
        expect(formatStars(null)).toBe("?");
    });
});

describe("formatAccuracy", () => {
    it("floors to 0.01% like lazer, so a near-perfect play never reads 100%", () => {
        expect(formatAccuracy(0.98765)).toBe("98.76%");
        expect(formatAccuracy(0.99996)).toBe("99.99%");
        expect(formatAccuracy(1)).toBe("100.00%");
    });

    it("survives float error at exact steps", () => {
        expect(formatAccuracy(0.29)).toBe("29.00%");
        expect(formatAccuracy(0.57)).toBe("57.00%");
    });

    it("reads 0.00% for nothing and clamps out-of-range values", () => {
        expect(formatAccuracy(Number.NaN)).toBe("0.00%");
        expect(formatAccuracy(-0.5)).toBe("0.00%");
        expect(formatAccuracy(1.5)).toBe("100.00%");
    });
});

describe("formatOffsetMs", () => {
    it("signs non-zero offsets and never shows +0 or -0", () => {
        expect(formatOffsetMs(5)).toBe("+5 ms");
        expect(formatOffsetMs(-12.4)).toBe("-12 ms");
        expect(formatOffsetMs(-0.4)).toBe("0 ms");
        expect(formatOffsetMs(0.04, 1)).toBe("0 ms");
        expect(formatOffsetMs(-2, 1)).toBe("-2.0 ms");
    });
});

describe("number formats", () => {
    it("percent, multiplier and compact counts", () => {
        expect(formatPercent(0.456)).toBe("46%");
        expect(formatMultiplier(1.3)).toBe("1.30x");
        expect(formatMultiplier(1.25, 1)).toBe("1.3x");
        expect(formatCompactNumber(999)).toBe("999");
        expect(formatCompactNumber(1234)).toBe("1.2k");
        expect(formatCompactNumber(123_456)).toBe("123k");
        expect(formatCompactNumber(12_345_678)).toBe("12.3M");
        expect(formatCompactNumber(Number.NaN)).toBe("0");
        expect(formatNumber(1_234_567.4)).toBe("1,234,567");
    });

    it("song time as m:ss", () => {
        expect(formatTime(65_000)).toBe("1:05");
        expect(formatTime(-3_000)).toBe("-0:03");
    });

    it("file sizes in binary units", () => {
        expect(formatBytes(0)).toBe("0 KB");
        expect(formatBytes(10)).toBe("1 KB");
        expect(formatBytes(512 * 1024)).toBe("512 KB");
        expect(formatBytes(3.4 * 1024 * 1024)).toBe("3.4 MB");
        expect(formatBytes(1.25 * 1024 ** 3)).toBe("1.25 GB");
    });
});

describe("relative time", () => {
    const minute = 60_000;
    it("is compact for columns and a phrase for sentences", () => {
        expect(formatAge(30_000)).toBe("now");
        expect(formatAge(5 * minute)).toBe("5m");
        expect(formatAge(3 * 60 * minute)).toBe("3h");
        expect(formatAge(2 * 24 * 60 * minute)).toBe("2d");
        expect(formatAge(45 * 24 * 60 * minute)).toBe("1mo");
        expect(formatAge(400 * 24 * 60 * minute)).toBe("1y");
        expect(formatAge(-minute)).toBe("now");
        expect(formatTimeAgo(30_000)).toBe("just now");
        expect(formatTimeAgo(5 * minute)).toBe("5m ago");
    });

    describe("in Japanese", () => {
        afterEach(() => setActiveLocale(DEFAULT_LOCALE));

        it("counts with Japanese units and puts 前 after the age", () => {
            setActiveLocale("ja");
            expect(formatAge(30_000)).toBe("今");
            expect(formatAge(3 * 60 * minute)).toBe("3 時間");
            expect(formatAge(45 * 24 * 60 * minute)).toBe("1 か月");
            expect(formatTimeAgo(30_000)).toBe("たった今");
            expect(formatTimeAgo(5 * minute)).toBe("5 分前");
            expect(formatPlayTime(((5 * 24 + 7) * 60 + 42) * 60_000)).toBe("5 日 7 時間 42 分");
        });
    });
});

describe("formatPlayTime: osu-web's play time", () => {
    it.each([
        [0, "0m"],
        [59_999, "0m"],
        [42 * 60_000, "42m"],
        [(7 * 60 + 42) * 60_000, "7h 42m"],
        [((5 * 24 + 7) * 60 + 42) * 60_000, "5d 7h 42m"],
        [24 * 60 * 60_000, "1d 0h 0m"],
    ])("%d ms reads %s", (milliseconds, expected) => {
        expect(formatPlayTime(milliseconds)).toBe(expected);
    });
});
