/**
 * The tab icon (favicon): the three icon files resolve, and the SVG link
 * pulses while a song with timing points plays, then rests under reduced
 * motion. The pulse is a 350 ms dip once a bar, so the link is sampled every
 * 50 ms for a few bars.
 */
import { expect, test as it, type Page } from "@playwright/test";
import { FIXTURE_BEATMAP_FOLDER, packBeatmapFolder } from "../support/beatmapArchive.ts";

/** Same-origin path the test serves the fixture archive at. */
const FIXTURE_PATH = "/__fixture.osz";
/** TAB_ICON_SELECTOR (src/app/TabIcon.ts); importing it would load the game into Node. */
const TAB_ICON_SELECTOR = 'link[rel="icon"][type="image/svg+xml"]';
const ICON_FILES = ["favicon.svg", "favicon-32.png", "apple-touch-icon.png"];
/** Sampling: fast enough to land inside a 350 ms dip; long enough to cover several bars. */
const SAMPLE_EVERY_MS = 50;
const PULSE_WAIT_MS = 15_000;
/** How long the icon must stay put under reduced motion: more than one bar at the fixture's tempo. */
const STILL_FOR_MS = 4_000;

const iconHref = (page: Page): Promise<string> =>
    page.evaluate((selector) => document.querySelector<HTMLLinkElement>(selector)?.href ?? "", TAB_ICON_SELECTOR);

/** Boot, then play the fixture song (it has timing points). Returns the icon's href from before the song. */
async function playFixtureSong(page: Page): Promise<string> {
    const archive = packBeatmapFolder(FIXTURE_BEATMAP_FOLDER);
    await page.route(`**${FIXTURE_PATH}`, (route) =>
        route.fulfill({ body: Buffer.from(archive), contentType: "application/zip" })
    );
    await page.goto("/");
    await page.waitForFunction(() => window.game !== undefined);
    const restingHref = await iconHref(page);
    // Past the intro: the key press is the user gesture audio needs.
    await page.keyboard.press("Enter");
    await page.evaluate(async (fixturePath) => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const response = await fetch(fixturePath);
        const [set] = await game.importFiles([new File([await response.blob()], "fixture.osz")]);
        if (set === undefined) throw new Error("the fixture beatmap didn't import");
        await game.music.playSet(set);
    }, FIXTURE_PATH);
    await page.waitForFunction(() => window.game?.music.isPlaying === true);
    return restingHref;
}

it("serves every icon file the page links", async ({ page, baseURL }) => {
    for (const file of ICON_FILES) {
        const response = await page.request.get(`${baseURL}/${file}`);
        expect(response.status(), file).toBe(200);
    }
});

it("pulses the tab icon while the song plays, and rests under reduced motion", async ({ page }) => {
    const restingHref = await playFixtureSong(page);
    expect(restingHref).toMatch(/\/favicon\.svg$/);

    await expect
        .poll(() => iconHref(page), { timeout: PULSE_WAIT_MS, intervals: [SAMPLE_EVERY_MS] })
        .toMatch(/^data:image\/svg\+xml,/);

    await page.evaluate(() => {
        if (window.game) window.game.settings.reduceMotion.value = "on";
    });
    await expect.poll(() => iconHref(page), { intervals: [SAMPLE_EVERY_MS] }).toBe(restingHref);
    const deadline = Date.now() + STILL_FOR_MS;
    while (Date.now() < deadline) {
        expect(await iconHref(page)).toBe(restingHref);
        await page.waitForTimeout(SAMPLE_EVERY_MS);
    }
});
