/**
 * Every attempt leaves one play-log entry with its playing time, pauses
 * excluded. Played with Autopilot (the game aims) while the test mashes the
 * left gameplay key, so circles get judged without a scripted cursor.
 */
import { expect, test as it, type Page } from "@playwright/test";
import { FIXTURE_BEATMAP_FOLDER, packBeatmapFolder } from "../support/beatmapArchive.ts";

/** GAMEPLAY_MENU_LABEL (src/screens/play/GameplayMenu.ts); importing it would load Pixi into Node. */
const GAMEPLAY_MENU_LABEL = "gameplay menu";
/** The pause menu's Quit button, labelled with its caption. */
const QUIT_LABEL = "Quit";
/** Same-origin path the test serves the fixture archive at. */
const FIXTURE_PATH = "/__fixture.osz";
/** How long the test mashes the key, and how often (ms). */
const MASH_FOR_MS = 6_000;
const MASH_EVERY_MS = 60;
/** How long the pause menu stays open: none of it may count as play time (ms). */
const PAUSED_FOR_MS = 3_000;

async function startAutopilotPlay(page: Page): Promise<void> {
    const archive = packBeatmapFolder(FIXTURE_BEATMAP_FOLDER);
    await page.route(`**${FIXTURE_PATH}`, (route) =>
        route.fulfill({ body: Buffer.from(archive), contentType: "application/zip" })
    );
    await page.goto("/");
    await page.waitForFunction(() => window.game?.profile.current.value != null);
    await page.evaluate(async (fixturePath) => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const response = await fetch(fixturePath);
        const [set] = await game.importFiles([new File([await response.blob()], "fixture.osz")]);
        const difficulty = set?.difficulties[0];
        if (set === undefined || difficulty === undefined) throw new Error("the fixture beatmap didn't import");
        game.mods.value = new Set(["AP"]);
        game.play({ set, diff: difficulty });
    }, FIXTURE_PATH);
    await page.waitForFunction(() => window.game?.currentScreen?.constructor.name === "PlayerScreen");
}

function menuShown(page: Page): Promise<boolean> {
    return page.evaluate((menuLabel) => {
        const menu = window.game?.app.root.getChildByLabel(menuLabel, true);
        return menu !== null && menu !== undefined && "shown" in menu && menu.shown === true;
    }, GAMEPLAY_MENU_LABEL);
}

function currentUserPlays(page: Page): Promise<{ outcome: string; playTimeMs: number; judgedObjects: number }[]> {
    return page.evaluate(() => {
        const game = window.game;
        const userId = game?.profile.current.value?.id;
        if (game === undefined || userId === undefined) return [];
        return game.plays
            .forUser(userId)
            .map(({ outcome, playTimeMs, judgedObjects }) => ({ outcome, playTimeMs, judgedObjects }));
    });
}

it("a quit attempt is logged once, with its playing time and none of the pause", async ({ page }) => {
    await startAutopilotPlay(page);
    const key = await page.evaluate(() => window.game?.settings.keyLeft.value ?? "KeyZ");
    const mashUntil = Date.now() + MASH_FOR_MS;
    while (Date.now() < mashUntil) {
        await page.keyboard.press(key);
        await page.waitForTimeout(MASH_EVERY_MS);
    }
    const pausedAt = Date.now();
    await expect(async () => {
        await page.keyboard.press("Escape");
        expect(await menuShown(page)).toBe(true);
    }).toPass();
    await page.waitForTimeout(PAUSED_FOR_MS);
    expect(await currentUserPlays(page)).toEqual([]);

    const quit = await page.evaluate(
        ({ menuLabel, buttonLabel }) => {
            const button = window.game?.app.root.getChildByLabel(menuLabel, true)?.getChildByLabel(buttonLabel, true);
            if (button === null || button === undefined) throw new Error(`no "${buttonLabel}" button in the menu`);
            const bounds = button.getBounds();
            return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
        },
        { menuLabel: GAMEPLAY_MENU_LABEL, buttonLabel: QUIT_LABEL }
    );
    await page.mouse.click(quit.x, quit.y);

    await expect.poll(() => currentUserPlays(page)).toHaveLength(1);
    const [attempt] = await currentUserPlays(page);
    expect(attempt?.outcome).toBe("quit");
    expect(attempt?.judgedObjects).toBeGreaterThan(0);
    // Played for at most the mashing time (plus the pause press); the pause menu's seconds never count.
    const playedAtMost = pausedAt - (mashUntil - MASH_FOR_MS) + 1_000;
    expect(attempt?.playTimeMs).toBeGreaterThan(0);
    expect(attempt?.playTimeMs).toBeLessThan(playedAtMost);

    // The live statistics picked the attempt up: it is the recent play, and its time is the total play time.
    const statistics = () =>
        page.evaluate(() => {
            const snapshot = window.game?.statistics.current.value;
            return { recent: snapshot?.recentPlays.length, playTimeMs: snapshot?.playTimeMs };
        });
    await expect.poll(statistics).toEqual({ recent: 1, playTimeMs: attempt?.playTimeMs });
});
