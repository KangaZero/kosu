/**
 * The UI language: a `?lang=` link opens in that language, and picking one
 * in General → Language saves it, names it in the address bar and offers a
 * Reload button (it applies on reload). Driven through the real dropdown.
 */
import { expect, test as it, type Page } from "@playwright/test";
import { japanese } from "@/localisation/ja";

async function openSettings(page: Page, path: string): Promise<void> {
    await page.goto(path);
    await page.waitForFunction(() => window.game !== undefined);
    await page.evaluate(() => window.game?.settingsOverlay.toggle());
    await page.waitForFunction(() => window.game?.settingsOverlay.current?.visible === true);
}

/** The centre of the last shown text node reading `wanted` (the newest, such as an open menu's item), or null. */
function shownTextCentre(page: Page, wanted: string): Promise<{ x: number; y: number } | null> {
    return page.evaluate((target) => {
        const root = window.game?.app.root;
        if (root === undefined) throw new Error("window.game is missing: test a dev build");
        let found: { x: number; y: number } | null = null;
        const pending = [...root.children];
        for (let node = pending.shift(); node !== undefined; node = pending.shift()) {
            if (!node.visible || node.alpha === 0) continue;
            if ("text" in node && node.text === target) {
                const bounds = node.getBounds();
                found = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
            }
            pending.push(...node.children);
        }
        return found;
    }, wanted);
}

async function clickText(page: Page, wanted: string): Promise<void> {
    await expect.poll(() => shownTextCentre(page, wanted)).not.toBeNull();
    const centre = await shownTextCentre(page, wanted);
    if (centre === null) throw new Error(`"${wanted}" is not shown`);
    await page.mouse.click(centre.x, centre.y);
}

it("opens in the language a ?lang= link names", async ({ page }) => {
    await openSettings(page, "/?lang=ja");
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("ja");
    await expect.poll(() => shownTextCentre(page, japanese.settings.header.title)).not.toBeNull();
    // Rows across the panel: a section's caption, a shared slider, a key binding action and its section.
    for (const wanted of [
        japanese.settings.language.title,
        japanese.settings.gameplay.snakingIn,
        japanese.sliders.backgroundDim,
        japanese.actions.back,
        japanese.settings.bindings.sectionTitle(japanese.settings.bindings.sections.global),
    ]) {
        expect(await shownTextCentre(page, wanted), wanted).not.toBeNull();
    }
});

it("picking a language names it in the address bar and offers Reload, which opens in it", async ({ page }) => {
    await openSettings(page, "/?q=camellia");
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("en");
    expect(await shownTextCentre(page, "Reload")).toBeNull();

    await clickText(page, "English");
    await clickText(page, "日本語");
    await expect.poll(() => new URL(page.url()).searchParams.get("lang")).toBe("ja");
    expect(new URL(page.url()).searchParams.get("q")).toBe("camellia");
    expect(await page.evaluate(() => window.game?.settings.language.value)).toBe("ja");
    await expect.poll(() => shownTextCentre(page, "Reload")).not.toBeNull();

    // Back to the language this page runs in: nothing to reload.
    await clickText(page, "日本語");
    await clickText(page, "English");
    await expect.poll(() => shownTextCentre(page, "Reload")).toBeNull();
    await clickText(page, "English");
    await clickText(page, "日本語");

    const reloaded = page.waitForEvent("load");
    await clickText(page, "Reload");
    await reloaded;
    await page.waitForFunction(() => window.game !== undefined);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe("ja");
});
