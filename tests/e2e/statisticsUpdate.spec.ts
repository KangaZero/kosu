/**
 * The toolbar's post-play toast: a saved score that changes local pp shows
 * "Performance" with the new pp and the change, then fades away. Driven through
 * the real ScoreStore → UserStatistics → toast path with a score added directly.
 */
import { expect, test as it, type Page } from "@playwright/test";

/** STATISTICS_UPDATE_LABEL (src/overlays/toolbar/StatisticsUpdateDisplay.ts); importing it would load Pixi into Node. */
const STATISTICS_UPDATE_LABEL = "statistics update";
/** The saved score's pp. */
const SCORE_PP = 200;
/**
 * No wall-clock limit on the fade (0 = until the test times out): lazer's 5 s
 * hold and 0.5 s fade run on Pixi's ticker, which caps a frame at 100 ms
 * (minFPS 10), so below 10 fps game time falls behind wall time by however
 * much the load slows the frames. A toast that never fades still fails, at
 * the test timeout.
 */
const UNTIL_TEST_TIMEOUT = 0;

function toast(page: Page) {
    return page.evaluate((toastLabel) => {
        const display = window.game?.app.root.getChildByLabel(toastLabel, true);
        if (display === null || display === undefined) throw new Error("no statistics update display in the toolbar");
        const texts = display.children.map((child) => ("text" in child ? String(child.text) : ""));
        return { visible: display.visible, texts };
    }, STATISTICS_UPDATE_LABEL);
}

it("a saved score that raises local pp shows the new pp and the change, then fades", async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => window.game?.statistics.current.value != null);
    expect((await toast(page)).visible).toBe(false);

    const performanceBefore = await page.evaluate(async (scorePp) => {
        const game = window.game;
        const userId = game?.profile.current.value?.id;
        if (game === undefined || userId === undefined) throw new Error("no game or current user");
        const before = Math.round(game.statistics.current.value?.performance.pp ?? 0);
        await game.scores.add(
            {
                beatmapKey: "bid:424242",
                beatmapId: 424242,
                setId: 1,
                title: "Blue Zenith",
                artist: "xi",
                version: "FOUR DIMENSIONS",
                creator: "Asphyxia",
                mods: [],
                score: 900_000,
                accuracy: 0.97,
                maxCombo: 1_000,
                count300: 990,
                count100: 10,
                count50: 0,
                countMiss: 0,
                grade: "S",
                passed: true,
                date: Date.now(),
                player: "e2e",
                userId,
                pp: scorePp,
            },
            undefined
        );
        return before;
    }, SCORE_PP);

    await expect.poll(async () => (await toast(page)).visible).toBe(true);
    const after = await page.evaluate(() => Math.round(window.game?.statistics.current.value?.performance.pp ?? 0));
    expect(after).toBeGreaterThan(performanceBefore);
    await expect
        .poll(async () => (await toast(page)).texts)
        .toEqual(["Performance", `${after.toLocaleString("en-US")}pp`, `+${after - performanceBefore}`]);
    await expect.poll(async () => (await toast(page)).visible, { timeout: UNTIL_TEST_TIMEOUT }).toBe(false);
});
