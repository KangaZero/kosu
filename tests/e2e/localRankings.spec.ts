/**
 * Local rankings, driven like a player: the user card's "Local rankings"
 * line opens the table, rows follow the picked sort tab, the current user's
 * row is marked, a narrow window drops the optional columns, and Back closes.
 */
import { expect, test as it, type Page } from "@playwright/test";

/** USER_CHIP_LABEL (src/overlays/Toolbar.ts) and RANKINGS_CARD_LABEL (LocalRankingsOverlay.ts); importing them would load Pixi into Node. */
const USER_CHIP_LABEL = "user chip";
const RANKINGS_CARD_LABEL = "rankings card";
/** The user card's rankings row (its fixed id in src/overlays/profile/UserCard.ts). */
const LOCAL_RANKINGS_ROW = "local rankings";
/**
 * A small phone: the UI scales down to 0.6 (App's auto scale), so 360 CSS px
 * is 600 logical px and the card is narrower than 600, which drops Play count
 * and the grades. A 480 px window still has room for every column.
 */
const NARROW_WINDOW = { width: 360, height: 740 };
/** Each step round-trips through SwiftShader, slow under load. */
const WAIT_MS = 20_000;

async function openGame(page: Page): Promise<string> {
    await page.goto("/");
    await page.waitForFunction(() => window.game?.statistics.current.value != null);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.game?.toolbarVisible.value === true);
    return page.evaluate(() => {
        const game = window.game;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        // The offline dev server's boot toasts sit above popups and would take the clicks.
        for (const toast of [...game.toasts.children]) {
            if ("close" in toast && typeof toast.close === "function") toast.close();
        }
        return game.profile.name.value;
    });
}

/** Mira gets the higher pp, the current user the higher ranked score, so the two sorts disagree. */
async function seedScores(page: Page): Promise<void> {
    await page.evaluate(async () => {
        const game = window.game;
        const currentId = game?.profile.current.value?.id;
        if (game === undefined || currentId === undefined) throw new Error("no game or current user");
        const created = await game.profile.create("Mira");
        if (!created.ok) throw new Error(`create failed: ${created.error.code}`);
        const score = (userId: string, pp: number, total: number) => ({
            beatmapKey: "bid:777",
            beatmapId: 777,
            setId: 1,
            title: "Blue Zenith",
            artist: "xi",
            version: "FOUR DIMENSIONS",
            creator: "Asphyxia",
            mods: [],
            score: total,
            accuracy: 0.97,
            maxCombo: 1_000,
            count300: 990,
            count100: 10,
            count50: 0,
            countMiss: 0,
            grade: "S" as const,
            passed: true,
            date: Date.now(),
            player: "e2e",
            userId,
            pp,
        });
        await game.scores.add(score(created.value.id, 300, 500_000), undefined);
        await game.scores.add(score(currentId, 50, 900_000), undefined);
    });
}

async function clickLabelled(page: Page, wanted: string): Promise<void> {
    await page.waitForFunction((target) => window.game?.app.root.getChildByLabel(target, true) != null, wanted, {
        timeout: WAIT_MS,
    });
    const centre = await page.evaluate((target) => {
        const node = window.game?.app.root.getChildByLabel(target, true);
        if (node === null || node === undefined) throw new Error(`nothing labelled "${target}"`);
        const bounds = node.getBounds();
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    }, wanted);
    await page.mouse.click(centre.x, centre.y);
}

/** The rows' labels top to bottom, or null while the card isn't built. */
function rowLabels(page: Page): Promise<string[] | null> {
    return page.evaluate((cardLabel) => {
        const card = window.game?.app.root.getChildByLabel(cardLabel, true);
        if (card === null || card === undefined) return null;
        return card
            .getChildrenByLabel(/^ranking /, true)
            .sort((first, second) => first.getBounds().y - second.getBounds().y)
            .map((row) => row.label);
    }, RANKINGS_CARD_LABEL);
}

/** The card's visible texts (headings included). */
function cardTexts(page: Page): Promise<string[]> {
    return page.evaluate((cardLabel) => {
        const card = window.game?.app.root.getChildByLabel(cardLabel, true);
        const texts: string[] = [];
        const visit = (node: { visible: boolean; children: readonly unknown[]; text?: unknown }): void => {
            if (!node.visible) return;
            if (typeof node.text === "string" && node.text !== "") texts.push(node.text);
            for (const child of node.children) visit(child as typeof node);
        };
        if (card) visit(card);
        return texts;
    }, RANKINGS_CARD_LABEL);
}

it("opens from the user card, sorts by the picked tab and marks the current user", async ({ page }) => {
    it.slow();
    const currentName = await openGame(page);
    await seedScores(page);

    await clickLabelled(page, USER_CHIP_LABEL);
    await clickLabelled(page, LOCAL_RANKINGS_ROW);
    await expect
        .poll(() => rowLabels(page), { timeout: WAIT_MS })
        .toEqual(["ranking Mira", `ranking ${currentName} (you)`]);
    expect(await cardTexts(page)).toEqual(expect.arrayContaining(["PLAY COUNT", "SS"]));

    await clickLabelled(page, "tab Ranked score");
    await expect
        .poll(() => rowLabels(page), { timeout: WAIT_MS })
        .toEqual([`ranking ${currentName} (you)`, "ranking Mira"]);

    await page.keyboard.press("Escape");
    await expect
        .poll(() => page.evaluate(() => window.game?.rankingsOverlay.state.value), { timeout: WAIT_MS })
        .toBe(false);
});

it("fits a narrow window and drops the optional columns", async ({ page }) => {
    it.slow();
    await page.setViewportSize(NARROW_WINDOW);
    await openGame(page);
    await page.evaluate(() => window.game?.openRankings());
    await expect.poll(() => rowLabels(page), { timeout: WAIT_MS }).toHaveLength(1);
    const texts = await cardTexts(page);
    expect(texts).toEqual(expect.arrayContaining(["PP", "ACCURACY"]));
    expect(texts).not.toContain("PLAY COUNT");
    expect(texts).not.toContain("SS");
    const bounds = await page.evaluate((cardLabel) => {
        const card = window.game?.app.root.getChildByLabel(cardLabel, true);
        if (card === null || card === undefined) throw new Error("no rankings card");
        const { x, y, width, height } = card.getBounds();
        return { x, y, right: x + width, bottom: y + height };
    }, RANKINGS_CARD_LABEL);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(NARROW_WINDOW.width);
    expect(bounds.bottom).toBeLessThanOrEqual(NARROW_WINDOW.height);
});
