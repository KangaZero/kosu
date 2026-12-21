/**
 * Settings → Graphics → Reduce motion on "auto" follows the system's
 * prefers-reduced-motion, live, through the real matchMedia. Background
 * parallax is the observable effect: it turns off under reduced motion.
 */
import { expect, test as it, type Page } from "@playwright/test";

/** Boot the game (dev build: window.game exists). */
async function boot(page: Page): Promise<void> {
    await page.goto("/");
    await page.waitForFunction(() => window.game !== undefined);
}

/** Whether the menu background follows the pointer right now. */
function parallaxOn(page: Page): Promise<boolean | undefined> {
    return page.evaluate(() => window.game?.background.parallaxEnabled);
}

it("follows the system setting while it changes, unless forced", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await boot(page);
    expect(await parallaxOn(page)).toBe(false);

    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(() => parallaxOn(page)).toBe(true);

    await page.evaluate(() => {
        const settings = window.game?.settings;
        if (settings === undefined) throw new Error("window.game is missing: test a dev build");
        settings.reduceMotion.value = "on";
    });
    expect(await parallaxOn(page)).toBe(false);
});
