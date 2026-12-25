/**
 * The pause menu answers the pointer, not only the keyboard. A full-screen
 * fade drawn above it once took every press: with a `static` root, Pixi
 * hit-tests plain Graphics as interactive (see App.root).
 */
import { expect, test as it, type Page } from "@playwright/test";
import { FIXTURE_BEATMAP_FOLDER, packBeatmapFolder } from "../support/beatmapArchive.ts";

/** GAMEPLAY_MENU_LABEL (src/screens/play/GameplayMenu.ts); importing it would load Pixi into Node. */
const GAMEPLAY_MENU_LABEL = "gameplay menu";
/** The pause menu's first button, labelled with its role (MenuElement "continue"), not its caption. */
const CONTINUE_LABEL = "continue";
/** Same-origin path the test serves the fixture archive at. */
const FIXTURE_PATH = "/__fixture.osz";

/** Boot the game, import the fixture beatmap, start it and wait for the player screen. */
async function startPlaying(page: Page): Promise<void> {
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
        const difficulty = set?.difficulties[0];
        if (set === undefined || difficulty === undefined) throw new Error("the fixture beatmap didn't import");
        game.play({ set, diff: difficulty });
    }, FIXTURE_PATH);
    // Past the loader: there, Escape means back and cancels the play.
    await page.waitForFunction(() => window.game?.currentScreen?.constructor.name === "PlayerScreen");
}

/** Whether the gameplay menu (pause or fail) is open. */
function menuShown(page: Page): Promise<boolean> {
    return page.evaluate((menuLabel) => {
        const menu = window.game?.app.root.getChildByLabel(menuLabel, true);
        return menu !== null && menu !== undefined && "shown" in menu && menu.shown === true;
    }, GAMEPLAY_MENU_LABEL);
}

/**
 * Pause with Escape. The player ignores it until gameplay has started, so
 * it's pressed again until the menu opens.
 */
async function pause(page: Page): Promise<void> {
    await expect(async () => {
        await page.keyboard.press("Escape");
        expect(await menuShown(page)).toBe(true);
    }).toPass();
}

/** The centre of the pause menu's Continue button, in viewport pixels. */
function continueButtonCentre(page: Page): Promise<{ x: number; y: number }> {
    return page.evaluate(
        ({ menuLabel, buttonLabel }) => {
            const button = window.game?.app.root.getChildByLabel(menuLabel, true)?.getChildByLabel(buttonLabel, true);
            if (button === null || button === undefined) throw new Error(`no "${buttonLabel}" button in the menu`);
            const bounds = button.getBounds();
            return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
        },
        { menuLabel: GAMEPLAY_MENU_LABEL, buttonLabel: CONTINUE_LABEL }
    );
}

it("a click on Continue resumes play", async ({ page }) => {
    await startPlaying(page);
    await pause(page);
    const { x, y } = await continueButtonCentre(page);
    await page.mouse.click(x, y);
    await expect.poll(() => menuShown(page)).toBe(false);
});

it.describe("on a touchscreen", () => {
    it.use({ hasTouch: true });

    it("a tap on Continue resumes play", async ({ page }) => {
        await startPlaying(page);
        await pause(page);
        const { x, y } = await continueButtonCentre(page);
        await page.touchscreen.tap(x, y);
        await expect.poll(() => menuShown(page)).toBe(false);
    });
});
