/**
 * Settings search matches through `@/core/textMatch`: every word must match
 * the row or the subsection and section it sits in (lazer's SearchContainer),
 * and a word no row has as typed matches loosely ("bakground" finds
 * "Background"). A letter typed on the open panel starts the search; the rest
 * arrives through the hidden input like a paste (one key press costs seconds
 * on the software renderer).
 */
import { expect, test as it, type Page } from "@playwright/test";

/** The one hidden input every kosu text box types through (`TextInputProxy`). */
const TEXT_INPUT = "input[aria-hidden=true]";

/** Boot the game (dev build: window.game exists), open the settings panel and start a search. */
async function openSearch(page: Page): Promise<void> {
    await page.goto("/");
    await page.waitForFunction(() => window.game !== undefined);
    await page.evaluate(() => window.game?.settingsOverlay.toggle());
    await page.waitForFunction(() => window.game?.settingsOverlay.current?.visible === true);
    await page.keyboard.press("b");
}

/** Each row the search leaves shown, by its first search field (the caption's words). */
function shownRows(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const overlay = window.game?.settingsOverlay.current;
        if (!overlay) throw new Error("the settings panel is not open");
        const captions: string[] = [];
        const pending = [...overlay.children];
        for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
            if (!node.visible) continue;
            if ("searchFields" in node && Array.isArray(node.searchFields)) {
                captions.push(String(node.searchFields[0]));
                continue;
            }
            pending.push(...node.children);
        }
        return captions.sort();
    });
}

/** Replace the search box's text with `query`. */
async function search(page: Page, query: string): Promise<void> {
    await page.locator(TEXT_INPUT).fill(query);
}

it("takes each word from the row or the section it sits in", async ({ page }) => {
    await openSearch(page);
    // "gameplay" is the section's title, "dim" the row's: no single field has both.
    await search(page, "gameplay dim");
    await expect.poll(() => shownRows(page)).toEqual(["Background dim"]);
});

it("finds a mistyped word, as long as no row has it as typed", async ({ page }) => {
    await openSearch(page);
    await search(page, "bakground dim");
    await expect.poll(() => shownRows(page)).toEqual(["Background dim"]);
});
