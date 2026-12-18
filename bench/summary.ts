/** Folds the reports of several case runs into the numbers bench/run.ts prints. */
import type { CaseReport } from "./report.ts";

export interface CaseSummary {
    readonly medianMilliseconds: number;
    readonly fastestMilliseconds: number;
    readonly cpuMillisecondsPerCall: number;
    readonly peakResidentBytes: number;
    readonly checksums: ReadonlySet<number>;
}

export function median(values: readonly number[]): number {
    const sorted = values.toSorted((first, second) => first - second);
    const upperMiddle = sorted[Math.floor(sorted.length / 2)];
    const lowerMiddle = sorted[Math.ceil(sorted.length / 2) - 1];
    if (upperMiddle === undefined || lowerMiddle === undefined) throw new Error("median of no values");
    return (lowerMiddle + upperMiddle) / 2;
}

/** Median and fastest over every sample of every run; CPU is the median run; memory the highest. */
export function summarize(reports: readonly CaseReport[]): CaseSummary {
    const samples = reports.flatMap((report) => report.millisecondsPerCall);
    return {
        medianMilliseconds: median(samples),
        fastestMilliseconds: Math.min(...samples),
        cpuMillisecondsPerCall: median(reports.map((report) => report.cpuMillisecondsPerCall)),
        peakResidentBytes: Math.max(...reports.map((report) => report.peakResidentBytes)),
        checksums: new Set(reports.map((report) => report.checksum)),
    };
}
