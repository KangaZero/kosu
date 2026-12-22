/**
 * View profile: the stats page shows the player's local pp from the live
 * statistics, and its mode button switches to the editor and back.
 */
import { expect, test as it, type Page } from "@playwright/test";

/** PROFILE_MODE_BUTTON_LABEL (src/overlays/profile/ProfileOverlay.ts); importing it would load Pixi into Node. */
const PROFILE_MODE_BUTTON_LABEL = "profile mode";
/** PROFILE_CARD_LABEL, from the same file. */
const PROFILE_CARD_LABEL = "profile card";
/** How long the card's pop-in lasts, plus headroom (ms). */
const POP_IN_SETTLED_MS = 1_000;
/** The saved score's pp. */
const SCORE_PP = 180;

/** Every visible text in the open profile overlay. */
function profileTexts(page: Page) {
    return page.evaluate(() => {
        const overlay = window.game?.profileOverlay.current;
        if (!overlay?.isOpen) return [];
        const texts: string[] = [];
        const visit = (node: { visible: boolean; children: readonly unknown[]; text?: unknown }): void => {
            if (!node.visible) return;
            if (typeof node.text === "string") texts.push(node.text);
            for (const child of node.children) visit(child as typeof node);
        };
        visit(overlay);
        return texts;
    });
}

async function clickModeButton(page: Page): Promise<void> {
    const centre = await page.evaluate((buttonLabel) => {
        const button = window.game?.profileOverlay.current?.getChildByLabel(buttonLabel, true);
        if (button === null || button === undefined) throw new Error("no profile mode button");
        const bounds = button.getBounds();
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    }, PROFILE_MODE_BUTTON_LABEL);
    await page.mouse.click(centre.x, centre.y);
}

it("View profile shows local pp, and its button switches to the editor and back", async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => window.game?.statistics.current.value != null);
    const expectedPp = await page.evaluate(async (scorePp) => {
        const game = window.game;
        const userId = game?.profile.current.value?.id;
        if (game === undefined || userId === undefined) throw new Error("no game or current user");
        await game.scores.add(
            {
                beatmapKey: "bid:777",
                beatmapId: 777,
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
        game.openProfile("view");
        return scorePp;
    }, SCORE_PP);

    await expect.poll(() => profileTexts(page)).toContain("Best performance");
    // Opened before its first layout, the card once animated toward a zero-height window's centre (off screen).
    await page.waitForTimeout(POP_IN_SETTLED_MS);
    const card = await page.evaluate((cardLabel) => {
        const found = window.game?.profileOverlay.current?.getChildByLabel(cardLabel, true);
        if (found === null || found === undefined) throw new Error("no profile card");
        const bounds = found.getBounds();
        return { top: bounds.y, bottom: bounds.y + bounds.height, windowHeight: window.innerHeight };
    }, PROFILE_CARD_LABEL);
    expect(card.top).toBeGreaterThanOrEqual(0);
    expect(card.bottom).toBeLessThanOrEqual(card.windowHeight);
    const shownPp = await page.evaluate(() =>
        Math.round(window.game?.statistics.current.value?.performance.pp ?? 0).toLocaleString("en-US")
    );
    expect(Number(shownPp.replace(",", ""))).toBeGreaterThan(expectedPp);
    const viewTexts = await profileTexts(page);
    expect(viewTexts).toContain(`${shownPp}pp`);
    expect(viewTexts).not.toContain("Display name");

    await clickModeButton(page);
    await expect.poll(() => profileTexts(page)).toContain("Display name");
    expect(await profileTexts(page)).not.toContain("Best performance");

    await clickModeButton(page);
    await expect.poll(() => profileTexts(page)).toContain("Best performance");
});
