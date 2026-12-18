/**
 * Writes the fixture beatmap as a .osz for `just fuzz`, which imports it into
 * the fuzzed browser's empty library (tests/fuzz/specification.ts). Zipped
 * here in Node because the specification can't load fflate in the page.
 *
 *     node tests/fuzz/packFixture.ts <out.osz>
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { argv, exit, stderr } from "node:process";
import { FIXTURE_BEATMAP_FOLDER, packBeatmapFolder } from "../support/beatmapArchive.ts";

const [output] = argv.slice(2);
if (output === undefined) {
    stderr.write("usage: node tests/fuzz/packFixture.ts <out.osz>\n");
    exit(1);
}
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, packBeatmapFolder(FIXTURE_BEATMAP_FOLDER));
