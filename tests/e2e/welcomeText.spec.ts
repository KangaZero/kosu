/**
 * The menu skin's welcome_text replaces kosu's "welcome" label in the intro
 * and unfolds vertically, as lazer's IntroWelcome does.
 */
import { readFileSync } from "node:fs";
import { expect, test as it } from "@playwright/test";
import { zipSync } from "fflate";

/** Same-origin path the test serves the skin archive at. */
const SKIN_PATH = "/__welcome.osk";
/** Any PNG serves as the skin's welcome_text. */
const WELCOME_IMAGE = "public/favicon-32.png";

it("shows the skin's welcome_text after the click, unfolded to full height", async ({ page }) => {
    const skin = zipSync({
        "skin.ini": new TextEncoder().encode("[General]\nName: Welcome test"),
        "welcome_text.png": readFileSync(WELCOME_IMAGE),
    });
    await page.route(`**${SKIN_PATH}`, (route) =>
        route.fulfill({ body: Buffer.from(skin), contentType: "application/zip" })
    );
    await page.goto("/");
    await page.waitForFunction(() => window.game !== undefined);
    await page.evaluate(async (skinPath) => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const response = await fetch(skinPath);
        const stored = await game.skins.importSkin(await response.blob(), "welcome.osk");
        game.skins.selectId(stored.id);
    }, SKIN_PATH);
    await page.waitForFunction(() => window.game?.skins.current.value?.texture("welcome_text") != null);

    const unfold = () =>
        page.evaluate(() => {
            // The intro stays at the bottom of the stack after the main menu covers it.
            const screen = window.game?.screens.screens[0];
            return screen && "skinWelcomeUnfold" in screen ? screen.skinWelcomeUnfold : undefined;
        });
    expect(await unfold()).toBeNull();
    await page.keyboard.press("Enter");
    await expect.poll(unfold).toBe(1);
});
