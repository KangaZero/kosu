import { describe, expect, it } from "vitest";
import {
    goldGrade,
    isSilverGrade,
    isSOrBetter,
    isSsGrade,
    lazerGrade,
    stableGrade,
    withSilver,
} from "@/gameplay/scoring/grades";
import type { Grade } from "@/storage/ScoreStore";

describe("grade families", () => {
    it("pairs silver grades with their gold ones", () => {
        expect(goldGrade("XH")).toBe("X");
        expect(goldGrade("SH")).toBe("S");
        expect(goldGrade("A")).toBe("A");
        expect(withSilver("X", true)).toBe("XH");
        expect(withSilver("S", false)).toBe("S");
    });

    it("groups SS, S-or-better and silver", () => {
        const grades: Grade[] = ["XH", "X", "SH", "S", "A"];
        expect(grades.map(isSsGrade)).toEqual([true, true, false, false, false]);
        expect(grades.map(isSOrBetter)).toEqual([true, true, true, true, false]);
        expect(grades.map(isSilverGrade)).toEqual([true, false, true, false, false]);
    });
});

describe("lazerGrade", () => {
    it("drops to D below 70% and treats NaN as D", () => {
        expect(lazerGrade(0.69, 0, false)).toBe("D");
        expect(lazerGrade(Number.NaN, 0, false)).toBe("D");
    });
});

describe("stableGrade", () => {
    const counts = (count300: number, count50: number, countMiss: number, judged: number) => ({
        count300,
        count50,
        countMiss,
        judged,
    });

    it("needs over 90% 300s, under 1% 50s and no miss for S", () => {
        expect(stableGrade(counts(95, 0, 0, 100), false)).toBe("S");
        expect(stableGrade(counts(95, 0, 0, 100), true)).toBe("SH");
        expect(stableGrade(counts(95, 1, 0, 100), false)).toBe("A");
        expect(stableGrade(counts(95, 0, 1, 100), false)).toBe("A");
    });

    it("lets a grade through with misses at the next grade's share", () => {
        expect(stableGrade(counts(85, 0, 0, 100), false)).toBe("A");
        expect(stableGrade(counts(85, 0, 2, 100), false)).toBe("B");
        expect(stableGrade(counts(61, 0, 5, 100), false)).toBe("C");
        expect(stableGrade(counts(60, 0, 0, 100), false)).toBe("D");
    });

    it("is SS when everything is a 300, or nothing was judged", () => {
        expect(stableGrade(counts(10, 0, 0, 10), true)).toBe("XH");
        expect(stableGrade(counts(0, 0, 0, 0), false)).toBe("X");
    });
});
