/**
 * The line bench/cases.ts prints for one case run, and the guard
 * bench/run.ts reads it back with. Shared by both, so the two can't drift.
 */

export const CASE_NAMES = [
    "parse",
    "playable",
    "difficulty",
    "timed-attributes",
    "skin-images",
    "skin-files",
    "text",
] as const;

export type CaseName = (typeof CASE_NAMES)[number];

export interface CaseReport {
    readonly caseName: CaseName;
    /** Mean wall time of one call, ms, for each timed sample. */
    readonly millisecondsPerCall: readonly number[];
    /** User + system CPU time of one call, ms, averaged over every timed call. */
    readonly cpuMillisecondsPerCall: number;
    /** Peak resident set size of the whole process, bytes. */
    readonly peakResidentBytes: number;
    /** What the last call returned (a count, a star rating, a byte total): both refs should agree. */
    readonly checksum: number;
}

export const isCaseName = (value: unknown): value is CaseName => CASE_NAMES.some((name) => name === value);

const isNumberList = (value: unknown): value is number[] =>
    Array.isArray(value) && value.every((item) => typeof item === "number");

export function isCaseReport(value: unknown): value is CaseReport {
    return (
        typeof value === "object" &&
        value !== null &&
        "caseName" in value &&
        isCaseName(value.caseName) &&
        "millisecondsPerCall" in value &&
        isNumberList(value.millisecondsPerCall) &&
        "cpuMillisecondsPerCall" in value &&
        typeof value.cpuMillisecondsPerCall === "number" &&
        "peakResidentBytes" in value &&
        typeof value.peakResidentBytes === "number" &&
        "checksum" in value &&
        typeof value.checksum === "number"
    );
}
