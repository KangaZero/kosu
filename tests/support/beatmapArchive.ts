/**
 * Beatmap archives for the browser tests and the fuzzer, which import a real
 * .osz into a fresh browser profile the way a player would.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync } from "fflate";

/** The beatmap the browser tests and the fuzzer play. */
export const FIXTURE_BEATMAP_FOLDER = "tests/fixtures/map1";

/** The files of a beatmap folder as .osz bytes. */
export function packBeatmapFolder(folder: string): Uint8Array<ArrayBuffer> {
    const entries = Object.fromEntries(
        readdirSync(folder, { withFileTypes: true })
            .filter((entry) => entry.isFile())
            .map((entry) => [entry.name, readFileSync(join(folder, entry.name))])
    );
    return zipSync(entries).slice();
}
