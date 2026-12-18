/**
 * Compares two git refs (default: main against HEAD) on time, CPU, memory
 * and bundle size:
 *
 *     node bench/run.ts [--base main] [--head HEAD] [--map path/to/map.osu] [--rounds 3]
 *
 * Bundle sizes come from each ref's own production build (checkout.ts).
 * The timed cases (cases.ts) are bundled against each ref's src/ with this
 * checkout's Vite, so both refs go through the same bundler and only their
 * source differs. Every case runs in a fresh node process, and the refs
 * take turns going first each round, so background noise lands on both.
 */
import { spawnSync } from "node:child_process";
import { basename, join } from "node:path";
import { execPath, stderr } from "node:process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build } from "vite";
import { type Checkout, prepareCheckout } from "./checkout.ts";
import { CASE_NAMES, type CaseName, type CaseReport, isCaseReport } from "./report.ts";
import { type CompressedSize, measureDist, totalSize, ZERO_SIZE } from "./size.ts";
import { type CaseSummary, summarize } from "./summary.ts";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const DEFAULT_MAP = join(
    REPO_ROOT,
    "tests/fixtures/map1/CHiCO with HoneyWorks - Gamushara (TV size) (sanairrt) [Erisu's Normal].osu"
);
/** Fresh processes per case and ref. */
const DEFAULT_ROUNDS = 3;
/** Short commit ids in the header. */
const SHORT_COMMIT_LENGTH = 7;
const MILLISECOND_DECIMALS = 3;
const KILOBYTE_DECIMALS = 1;
const BYTES_PER_KILOBYTE = 1000;
const BYTES_PER_KIBIBYTE = 1024;
const BYTES_PER_MEBIBYTE = BYTES_PER_KIBIBYTE * BYTES_PER_KIBIBYTE;
const PERCENT_PER_UNIT = 100;
const PERCENT_DECIMALS = 1;
/** Space between table columns. */
const COLUMN_GAP = "  ";

/** Bundles cases.ts against `checkout`'s src/ the way the game build would (es2022, minified). */
async function bundleCases(checkout: Checkout): Promise<string> {
    const outDir = join(checkout.directory, ".bench");
    await build({
        configFile: false,
        root: checkout.directory,
        publicDir: false,
        logLevel: "warn",
        resolve: { alias: { "@": join(checkout.directory, "src") } },
        // Bundle every dependency (fflate), so the output runs from anywhere.
        ssr: { noExternal: true },
        build: {
            ssr: fileURLToPath(new URL("./cases.ts", import.meta.url)),
            outDir,
            emptyOutDir: true,
            target: "es2022",
            minify: true,
            rolldownOptions: { output: { entryFileNames: "cases.mjs" } },
        },
    });
    return join(outDir, "cases.mjs");
}

function runCase(bundle: string, caseName: CaseName, mapPath: string): CaseReport {
    const result = spawnSync(execPath, [bundle, caseName, mapPath], { encoding: "utf8" });
    if (result.status !== 0) throw new Error(`case ${caseName} failed (${bundle}):\n${result.stderr}`);
    const report: unknown = JSON.parse(result.stdout);
    if (!isCaseReport(report)) throw new Error(`case ${caseName} printed an unexpected report: ${result.stdout}`);
    return report;
}

const signedPercent = (before: number, after: number): string => {
    if (before === 0) return "—";
    const change = ((after - before) / before) * PERCENT_PER_UNIT;
    return `${change > 0 ? "+" : ""}${change.toFixed(PERCENT_DECIMALS)}%`;
};

const milliseconds = (value: number): string => value.toFixed(MILLISECOND_DECIMALS);
const mebibytes = (bytes: number): string => (bytes / BYTES_PER_MEBIBYTE).toFixed(0);
const kilobytes = (bytes: number): string =>
    bytes === 0 ? "—" : (bytes / BYTES_PER_KILOBYTE).toFixed(KILOBYTE_DECIMALS);

/** First column left-aligned, the rest right-aligned, each as wide as its widest cell. */
function printTable(rows: readonly (readonly string[])[]): void {
    const widths: number[] = [];
    for (const row of rows) {
        row.forEach((cell, column) => {
            widths[column] = Math.max(widths[column] ?? 0, cell.length);
        });
    }
    for (const row of rows) {
        const cells = row.map((cell, column) =>
            column === 0 ? cell.padEnd(widths[column] ?? 0) : cell.padStart(widths[column] ?? 0)
        );
        console.log(cells.join(COLUMN_GAP));
    }
}

function checksumVerdict(base: CaseSummary, head: CaseSummary): string {
    const values = new Set([...base.checksums, ...head.checksums]);
    return values.size === 1 ? "same" : `DIFFERS: ${[...base.checksums]} → ${[...head.checksums]}`;
}

function printCases(
    base: Checkout,
    head: Checkout,
    summaries: ReadonlyMap<CaseName, readonly [CaseSummary, CaseSummary]>
): void {
    const rows: string[][] = [
        [
            "case",
            `${base.ref} ms`,
            "fastest",
            `${head.ref} ms`,
            "fastest",
            "change",
            "CPU ms/call",
            "peak RSS MiB",
            "result",
        ],
    ];
    for (const [caseName, [baseSummary, headSummary]] of summaries) {
        rows.push([
            caseName,
            milliseconds(baseSummary.medianMilliseconds),
            milliseconds(baseSummary.fastestMilliseconds),
            milliseconds(headSummary.medianMilliseconds),
            milliseconds(headSummary.fastestMilliseconds),
            signedPercent(baseSummary.medianMilliseconds, headSummary.medianMilliseconds),
            `${milliseconds(baseSummary.cpuMillisecondsPerCall)} → ${milliseconds(headSummary.cpuMillisecondsPerCall)}`,
            `${mebibytes(baseSummary.peakResidentBytes)} → ${mebibytes(headSummary.peakResidentBytes)}`,
            checksumVerdict(baseSummary, headSummary),
        ]);
    }
    printTable(rows);
}

function printSizes(base: Checkout, head: Checkout): void {
    const baseSizes = measureDist(join(base.directory, "dist"));
    const headSizes = measureDist(join(head.directory, "dist"));
    const sizeRow = (label: string, before: CompressedSize, after: CompressedSize): string[] => [
        label,
        kilobytes(before.raw),
        kilobytes(after.raw),
        kilobytes(before.gzip),
        kilobytes(after.gzip),
        kilobytes(before.brotli),
        kilobytes(after.brotli),
        signedPercent(before.brotli, after.brotli),
    ];
    const labels = [...new Set([...baseSizes.keys(), ...headSizes.keys()])].sort();
    printTable([
        ["file (kB)", base.ref, head.ref, "gzip", "gzip", "brotli", "brotli", "change"],
        ...labels.map((label) => sizeRow(label, baseSizes.get(label) ?? ZERO_SIZE, headSizes.get(label) ?? ZERO_SIZE)),
        sizeRow("total", totalSize(baseSizes), totalSize(headSizes)),
    ]);
}

const { values: options } = parseArgs({
    options: {
        base: { type: "string", default: "main" },
        head: { type: "string", default: "HEAD" },
        map: { type: "string", default: DEFAULT_MAP },
        rounds: { type: "string", default: String(DEFAULT_ROUNDS) },
    },
});
const rounds = Number(options.rounds);
if (!Number.isInteger(rounds) || rounds < 1)
    throw new Error(`--rounds must be a positive integer, got ${options.rounds}`);

stderr.write(`preparing ${options.base} and ${options.head} (first run per commit installs and builds)…\n`);
const base = prepareCheckout(REPO_ROOT, options.base);
const head = prepareCheckout(REPO_ROOT, options.head);
const baseBundle = await bundleCases(base);
const headBundle = await bundleCases(head);

const reports = new Map<CaseName, { base: CaseReport[]; head: CaseReport[] }>(
    CASE_NAMES.map((caseName) => [caseName, { base: [], head: [] }])
);
for (let round = 0; round < rounds; round++) {
    const baseFirst = round % 2 === 0;
    for (const [caseName, caseReports] of reports) {
        stderr.write(`round ${round + 1}/${rounds}: ${caseName}        \r`);
        if (baseFirst) caseReports.base.push(runCase(baseBundle, caseName, options.map));
        caseReports.head.push(runCase(headBundle, caseName, options.map));
        if (!baseFirst) caseReports.base.push(runCase(baseBundle, caseName, options.map));
    }
}
stderr.write("\n");

const summaries = new Map(
    [...reports].map(([caseName, caseReports]) => [
        caseName,
        [summarize(caseReports.base), summarize(caseReports.head)] as const,
    ])
);

console.log(
    `\n${base.ref} (${base.commit.slice(0, SHORT_COMMIT_LENGTH)}) vs ${head.ref} (${head.commit.slice(0, SHORT_COMMIT_LENGTH)}), ` +
        `map ${basename(options.map)}, ${rounds} round(s) of fresh processes; ms per call, median and fastest of every sample\n`
);
printCases(base, head, summaries);
console.log("\nbundle (each ref's own `build` script; code files only)\n");
printSizes(base, head);
