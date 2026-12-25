/**
 * Every attempt leaves one play-log entry with its playing time, pauses
 * excluded. Played with Autopilot (the game aims) while the test mashes the
 * left gameplay key, so circles get judged without a scripted cursor.
 */
import { expect, test as it, type JSHandle, type Page } from "@playwright/test";
import { FIXTURE_BEATMAP_FOLDER, packBeatmapFolder } from "../support/beatmapArchive.ts";

/** GAMEPLAY_MENU_LABEL (src/screens/play/GameplayMenu.ts); importing it would load Pixi into Node. */
const GAMEPLAY_MENU_LABEL = "gameplay menu";
/** The pause menu's Quit button, labelled with its role (MenuElement "back"), not its caption. */
const QUIT_LABEL = "back";
/** Same-origin path the test serves the fixture archive at. */
const FIXTURE_PATH = "/__fixture.osz";
/** How long the test mashes the key, and how often (ms). */
const MASH_FOR_MS = 6_000;
const MASH_EVERY_MS = 60;
/** How long the pause menu stays open: none of it may count as play time (ms). */
const PAUSED_FOR_MS = 3_000;
/**
 * Slack on the play-time bound: each end is stamped on the first frame that
 * shows it, so the true moment can be up to a frame earlier, and a loaded
 * SwiftShader frame takes a few hundred ms. Well under the 3 s pause the
 * bound has to exclude.
 */
const FRAME_SLACK_MS = 500;

/** Start the fixture with Autopilot; resolves with the page's clock (ms) on the first frame the player shows. */
async function startAutopilotPlay(page: Page): Promise<number> {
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
    return pageTimeWhen(
        page.waitForFunction(() =>
            window.game?.currentScreen?.constructor.name === "PlayerScreen" ? Date.now() : false
        )
    );
}

/** A `waitForFunction` that returns the page's `Date.now()` once its condition holds, as a number. */
async function pageTimeWhen(waiting: Promise<JSHandle<number | false>>): Promise<number> {
    const stamp = await (await waiting).jsonValue();
    if (stamp === false) throw new Error("waitForFunction resolved without a timestamp");
    return stamp;
}

function menuShown(page: Page): Promise<boolean> {
    return page.evaluate((menuLabel) => {
        const menu = window.game?.app.root.getChildByLabel(menuLabel, true);
        return menu !== null && menu !== undefined && "shown" in menu && menu.shown === true;
    }, GAMEPLAY_MENU_LABEL);
}

/**
 * Whether the running play has a judged hit, read from its public timing (one hit error per
 * hit, none per miss): a hit gives the score isRecordableAttempt needs before quitting logs it.
 */
function hasJudgedHit(page: Page): Promise<boolean> {
    return page.evaluate(() => {
        const screen = window.game?.currentScreen;
        if (screen === undefined || screen === null || !("playTiming" in screen)) return false;
        const timing = screen.playTiming;
        return (
            typeof timing === "object" &&
            timing !== null &&
            "hitErrors" in timing &&
            Array.isArray(timing.hitErrors) &&
            timing.hitErrors.length > 0
        );
    });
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
    // Starting a play, the mashing and a 3 s pause can outlast the 120 s test timeout on a loaded CPU renderer.
    it.slow();
    const playerShownAt = await startAutopilotPlay(page);
    const key = await page.evaluate(() => window.game?.settings.keyLeft.value ?? "KeyZ");
    const mashUntil = Date.now() + MASH_FOR_MS;
    while (Date.now() < mashUntil) {
        await page.keyboard.press(key);
        await page.waitForTimeout(MASH_EVERY_MS);
    }
    // Only an attempt with a hit and a score is logged (lazer's no-hit rule). Below 10 fps game time
    // trails wall time, so 6 s of mashing can end before the first circle: mash on until one is judged.
    await expect(async () => {
        await page.keyboard.press(key);
        expect(await hasJudgedHit(page)).toBe(true);
    }).toPass();
    // Watch for the menu in the page from before the first Escape, so its time is the frame it showed.
    const menuShownAt = pageTimeWhen(
        page.waitForFunction((menuLabel) => {
            const menu = window.game?.app.root.getChildByLabel(menuLabel, true);
            return menu !== null && menu !== undefined && "shown" in menu && menu.shown === true ? Date.now() : false;
        }, GAMEPLAY_MENU_LABEL)
    );
    await expect(async () => {
        await page.keyboard.press("Escape");
        expect(await menuShown(page)).toBe(true);
    }).toPass();
    await page.waitForTimeout(PAUSED_FOR_MS);
    expect(await currentUserPlays(page)).toEqual([]);

    // Read the button where it is now and click it until the player is gone: on a
    // loaded CPU renderer the menu can still be sliding in between the read and the click.
    await expect(async () => {
        const quit = await page.evaluate(
            ({ menuLabel, buttonLabel }) => {
                const button = window.game?.app.root
                    .getChildByLabel(menuLabel, true)
                    ?.getChildByLabel(buttonLabel, true);
                if (button === null || button === undefined) throw new Error(`no "${buttonLabel}" button in the menu`);
                const bounds = button.getBounds();
                return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
            },
            { menuLabel: GAMEPLAY_MENU_LABEL, buttonLabel: QUIT_LABEL }
        );
        await page.mouse.click(quit.x, quit.y);
        expect(await page.evaluate(() => window.game?.currentScreen?.constructor.name)).not.toBe("PlayerScreen");
    }).toPass();

    await expect.poll(() => currentUserPlays(page)).toHaveLength(1);
    const [attempt] = await currentUserPlays(page);
    expect(attempt?.outcome).toBe("quit");
    expect(attempt?.judgedObjects).toBeGreaterThan(0);
    // Played for at most the time from the player showing to the pause menu showing; the paused seconds never count.
    const playedAtMost = (await menuShownAt) - playerShownAt + FRAME_SLACK_MS;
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
