/**
 * Song select search matches through `@/core/textMatch`: a word no set has
 * as typed matches loosely, so "gamshra" finds "Gamushara", while a word
 * close to nothing still finds nothing. Started with a key press, as a player
 * does (type-to-search).
 */
import { expect, test as it, type Page } from "@playwright/test";
import { FIXTURE_BEATMAP_FOLDER, packBeatmapFolder } from "../support/beatmapArchive.ts";
import { TEXT_INPUT } from "../support/textInput.ts";

/** Same-origin path the test serves the fixture archive at. */
const FIXTURE_PATH = "/__fixture.osz";
/** FilterControl's count text: "3 matches", "1 match". */
const MATCH_COUNT = /^(\d+) match(?:es)?$/;

/** Boot the game, import the fixture beatmap, open song select and start a search. */
async function openSearch(page: Page): Promise<void> {
    const archive = packBeatmapFolder(FIXTURE_BEATMAP_FOLDER);
    await page.route(`**${FIXTURE_PATH}`, (route) =>
        route.fulfill({ body: Buffer.from(archive), contentType: "application/zip" })
    );
    await page.goto("/");
    await page.waitForFunction(() => window.game !== undefined);
    await page.evaluate(async (fixturePath) => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const response = await fetch(fixturePath);
        const [set] = await game.importFiles([new File([await response.blob()], "fixture.osz")]);
        if (set === undefined) throw new Error("the fixture beatmap didn't import");
        game.openSongSelect();
    }, FIXTURE_PATH);
    await page.waitForFunction(() => window.game?.currentScreen?.constructor.name === "SongSelectScreen");
    await page.keyboard.press("g");
}

/** Replace the search box's text with `query`. */
async function search(page: Page, query: string): Promise<void> {
    await page.locator(TEXT_INPUT).fill(query);
}

/** How many difficulties the search lists, read from the filter's count, or null before it shows one. */
function matchCount(page: Page): Promise<number | null> {
    return page.evaluate((pattern) => {
        const screen = window.game?.currentScreen;
        if (!screen) throw new Error("no screen");
        const countPattern = new RegExp(pattern);
        const pending = [...screen.children];
        for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
            if ("text" in node && typeof node.text === "string") {
                const count = countPattern.exec(node.text)?.[1];
                if (count !== undefined) return Number(count);
            }
            pending.push(...node.children);
        }
        return null;
    }, MATCH_COUNT.source);
}

it("finds a mistyped title, and nothing for a word close to no set", async ({ page }) => {
    await openSearch(page);
    await search(page, "gamshra");
    await expect.poll(() => matchCount(page)).toBeGreaterThan(0);
    await search(page, "zzzzzz");
    await expect.poll(() => matchCount(page)).toBe(0);
});
