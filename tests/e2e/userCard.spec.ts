/**
 * The toolbar user chip opens the user card: the current user with local pp,
 * every local user to switch to, and Back closes it.
 */
import { expect, test as it, type Page } from "@playwright/test";

/** USER_CHIP_LABEL (src/overlays/Toolbar.ts) and USER_CARD_LABEL (src/overlays/profile/UserCard.ts); importing them would load Pixi into Node. */
const USER_CHIP_LABEL = "user chip";
const USER_CARD_LABEL = "user card";
const SECOND_USER = "Mira";

async function clickLabelled(page: Page, targetLabel: string): Promise<void> {
    const centre = await page.evaluate((wanted) => {
        const target = window.game?.app.root.getChildByLabel(wanted, true);
        if (target === null || target === undefined) throw new Error(`nothing labelled "${wanted}"`);
        const bounds = target.getBounds();
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    }, targetLabel);
    await page.mouse.click(centre.x, centre.y);
}

/**
 * Close every toast: the offline dev server's boot-time "download failed"
 * toasts sit above popups (as lazer's tray does) and would take the clicks.
 */
async function dismissToasts(page: Page): Promise<void> {
    await page.evaluate(() => {
        for (const toast of [...(window.game?.toasts.children ?? [])]) {
            if ("close" in toast && typeof toast.close === "function") toast.close();
        }
    });
}

/** The open card's visible texts, or null when no card is open. */
function cardTexts(page: Page) {
    return page.evaluate((cardLabel) => {
        const card = window.game?.app.root.getChildByLabel(cardLabel, true);
        if (card === null || card === undefined || card.destroyed) return null;
        const texts: string[] = [];
        const visit = (node: { visible: boolean; children: readonly unknown[]; text?: unknown }): void => {
            if (!node.visible) return;
            if (typeof node.text === "string") texts.push(node.text);
            for (const child of node.children) visit(child as typeof node);
        };
        visit(card);
        return texts;
    }, USER_CARD_LABEL);
}

it("the user chip's card shows local pp and the users, switches user, and closes with Back", async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => window.game?.statistics.current.value != null);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.game?.toolbarVisible.value === true);
    const firstName = await page.evaluate(async (name) => {
        const game = window.game;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const created = await game.profile.create(name);
        if (!created.ok) throw new Error(`couldn't create ${name}`);
        return game.profile.name.value;
    }, SECOND_USER);

    await dismissToasts(page);
    await clickLabelled(page, USER_CHIP_LABEL);
    await expect.poll(() => cardTexts(page)).toEqual(expect.arrayContaining(["Local pp", firstName, SECOND_USER]));

    await clickLabelled(page, `user ${SECOND_USER}`);
    await expect.poll(() => page.evaluate(() => window.game?.profile.name.value)).toBe(SECOND_USER);
    await expect.poll(() => cardTexts(page)).toBeNull();

    await clickLabelled(page, USER_CHIP_LABEL);
    await expect.poll(() => cardTexts(page)).not.toBeNull();
    await page.keyboard.press("Escape");
    await expect.poll(() => cardTexts(page)).toBeNull();
});
