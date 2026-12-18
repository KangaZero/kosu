/**
 * A git ref exported to a cache folder, with its own dependencies installed
 * and its own production build, so each ref is built with the toolchain its
 * lockfile pins. Kept between runs under <tmpdir>/kosu-bench/<commit>;
 * delete that folder to start over.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const CACHE_ROOT = join(tmpdir(), "kosu-bench");
/** Written last, so an export, install or build that stopped halfway is redone on the next run. */
const READY_MARKER = ".bench-ready";
/** Install and build output goes here, not to the terminal. */
const SETUP_LOG = "bench-setup.log";
const BYTES_PER_KIBIBYTE = 1024;
const BYTES_PER_MEBIBYTE = BYTES_PER_KIBIBYTE * BYTES_PER_KIBIBYTE;
/** `git archive` of a whole checkout (≈45 MB, mostly audio) is read into memory in one piece. */
const ARCHIVE_BUFFER_MEBIBYTES = 512;
const ARCHIVE_BUFFER_BYTES = ARCHIVE_BUFFER_MEBIBYTES * BYTES_PER_MEBIBYTE;

type PackageManager = "pnpm" | "npm";

const LOCKFILES: Record<PackageManager, string> = { pnpm: "pnpm-lock.yaml", npm: "package-lock.json" };

const INSTALL_ARGUMENTS: Record<PackageManager, readonly string[]> = {
    pnpm: ["install", "--frozen-lockfile"],
    npm: ["ci", "--no-audit", "--no-fund"],
};

export interface Checkout {
    /** The ref as given on the command line (`main`, `HEAD`). */
    readonly ref: string;
    readonly commit: string;
    readonly directory: string;
}

function packageManagerOf(directory: string): PackageManager {
    if (existsSync(join(directory, LOCKFILES.pnpm))) return "pnpm";
    if (existsSync(join(directory, LOCKFILES.npm))) return "npm";
    throw new Error(`no pnpm or npm lockfile in ${directory}`);
}

function runLogged(command: string, commandArguments: readonly string[], directory: string): void {
    const logPath = join(directory, SETUP_LOG);
    const log = openSync(logPath, "a");
    try {
        const result = spawnSync(command, commandArguments, { cwd: directory, stdio: ["ignore", log, log] });
        if (result.status !== 0) {
            throw new Error(`\`${command} ${commandArguments.join(" ")}\` failed in ${directory}; see ${logPath}`);
        }
    } finally {
        closeSync(log);
    }
}

/** Reuses this checkout's node_modules when the lockfile is byte-identical (same packages); otherwise installs. */
function installDependencies(repoRoot: string, directory: string, packageManager: PackageManager): void {
    const lockfile = LOCKFILES[packageManager];
    const ownLockfile = join(repoRoot, lockfile);
    if (existsSync(ownLockfile) && readFileSync(ownLockfile).equals(readFileSync(join(directory, lockfile)))) {
        symlinkSync(join(repoRoot, "node_modules"), join(directory, "node_modules"), "dir");
        return;
    }
    runLogged(packageManager, INSTALL_ARGUMENTS[packageManager], directory);
}

/** Exports, installs and builds `ref` (its own `build` script), or reuses the cached result. */
export function prepareCheckout(repoRoot: string, ref: string): Checkout {
    const commit = execFileSync("git", ["rev-parse", "--verify", `${ref}^{commit}`], {
        cwd: repoRoot,
        encoding: "utf8",
    }).trim();
    const directory = join(CACHE_ROOT, commit);
    if (!existsSync(join(directory, READY_MARKER))) {
        rmSync(directory, { recursive: true, force: true });
        mkdirSync(directory, { recursive: true });
        const archive = execFileSync("git", ["archive", "--format=tar", commit], {
            cwd: repoRoot,
            maxBuffer: ARCHIVE_BUFFER_BYTES,
        });
        execFileSync("tar", ["-x", "-C", directory], { input: archive });
        const packageManager = packageManagerOf(directory);
        installDependencies(repoRoot, directory, packageManager);
        runLogged(packageManager, ["run", "build"], directory);
        writeFileSync(join(directory, READY_MARKER), `${ref}\n`);
    }
    return { ref, commit, directory };
}
