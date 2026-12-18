import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type CaseReport, isCaseReport } from "../../bench/report.ts";
import { measureDist, totalSize } from "../../bench/size.ts";
import { median, summarize } from "../../bench/summary.ts";

const report = (overrides: Partial<CaseReport>): CaseReport => ({
    caseName: "parse",
    millisecondsPerCall: [2, 1, 3],
    cpuMillisecondsPerCall: 1,
    peakResidentBytes: 100,
    checksum: 209,
    ...overrides,
});

describe("bench summary", () => {
    it("takes the middle value, or the mean of the two middle values", () => {
        expect(median([3, 1, 2])).toBe(2);
        expect(median([4, 1, 3, 2])).toBe(2.5);
        expect(() => median([])).toThrow();
    });

    it("pools samples across runs, keeps the highest memory and every distinct checksum", () => {
        const summary = summarize([
            report({ millisecondsPerCall: [5, 1], peakResidentBytes: 300 }),
            report({ millisecondsPerCall: [2, 4, 3], checksum: 210 }),
        ]);
        expect(summary.medianMilliseconds).toBe(3);
        expect(summary.fastestMilliseconds).toBe(1);
        expect(summary.peakResidentBytes).toBe(300);
        expect([...summary.checksums]).toEqual([209, 210]);
    });
});

describe("bench report guard", () => {
    it("accepts what cases.ts prints and rejects anything else", () => {
        expect(isCaseReport(JSON.parse(JSON.stringify(report({}))))).toBe(true);
        expect(isCaseReport({ ...report({}), caseName: "unknown-case" })).toBe(false);
        expect(isCaseReport({ ...report({}), millisecondsPerCall: ["1"] })).toBe(false);
        expect(isCaseReport(null)).toBe(false);
    });
});

describe("bench bundle size", () => {
    let distDirectory = "";
    afterEach(() => rmSync(distDirectory, { recursive: true, force: true }));

    it("measures code files only, with content hashes removed and same-named chunks summed", () => {
        distDirectory = mkdtempSync(join(tmpdir(), "bench-dist-"));
        mkdirSync(join(distDirectory, "assets"));
        writeFileSync(join(distDirectory, "index.html"), "<!doctype html>");
        writeFileSync(join(distDirectory, "assets", "index-BIoHCHqu.js"), "a".repeat(400));
        writeFileSync(join(distDirectory, "assets", "index-Cx_9-aZq.js"), "b".repeat(100));
        writeFileSync(join(distDirectory, "assets", "index-BIoHCHqu.js.map"), "{}");
        writeFileSync(join(distDirectory, "assets", "samples.a50c6ca3cc.zip"), "zip");

        const sizes = measureDist(distDirectory);
        expect([...sizes.keys()].sort()).toEqual([join("assets", "index.js"), "index.html"]);
        expect(sizes.get(join("assets", "index.js"))?.raw).toBe(500);
        expect(totalSize(sizes).raw).toBe(515);
        expect(totalSize(sizes).brotli).toBeLessThan(totalSize(sizes).raw);
    });
});
