/**
 * Local users against the browser's real IndexedDB (unit tests run on the
 * memory fallback): schema v3, the unique name index across tabs, the
 * remembered user across reloads, and the name prompt in the canvas.
 */
import { expect, test as it, type Page } from "@playwright/test";

async function bootGame(page: Page): Promise<void> {
    await page.goto("/");
    await page.waitForFunction(() => window.game?.profile.current.value != null);
}

it("keeps a new user and who played last across a reload", async ({ page }) => {
    await bootGame(page);
    const miraId = await page.evaluate(async () => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const created = await game.profile.create("Mira");
        if (!created.ok) throw new Error(`create failed: ${created.error.code}`);
        const switched = await game.profile.switchTo(created.value.id);
        if (!switched.ok) throw new Error(`switch failed: ${switched.error.code}`);
        // Settings save on a short debounce; flush before reloading.
        game.settings.saveNow();
        return created.value.id;
    });

    await page.reload();
    await page.waitForFunction(() => window.game?.profile.current.value != null);
    const after = await page.evaluate(() => ({
        current: window.game?.profile.current.value?.id,
        names: window.game?.profile.users.value.map((user) => user.name),
    }));
    expect(after.current).toBe(miraId);
    expect(after.names).toEqual(["Guest", "Mira"]);
});

it("lets only one of two tabs take a name, ignoring case (the real unique index)", async ({ context }) => {
    const first = await context.newPage();
    const second = await context.newPage();
    await bootGame(first);
    await bootGame(second);
    const create = (page: Page, name: string) =>
        page.evaluate(async (wanted) => {
            const result = await window.game?.profile.create(wanted);
            return result?.ok ? "ok" : (result?.error.code ?? "missing");
        }, name);
    const outcomes = await Promise.all([create(first, "Kanga"), create(second, "kanga")]);
    expect(outcomes.toSorted()).toEqual(["name-taken", "ok"]);
});

it("asks for a name in the dialog: confirm waits for a valid name, a refusal keeps it open", async ({ page }) => {
    await bootGame(page);
    // Past the intro, so the dialog takes the keyboard.
    await page.keyboard.press("Enter");
    await page.evaluate(() => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const submitted: string[] = [];
        Object.assign(window, { submitted });
        void game.dialog
            .prompt({
                title: "Add a user",
                text: "Test prompt",
                confirmText: "Add",
                initial: "",
                placeholder: "Name",
                maxLength: 30,
                validate: (raw) => (raw.trim() === "" ? "Your name cannot be empty." : null),
                // The first submit is refused, as the store refuses a name another tab took.
                submit: async (raw) => {
                    submitted.push(raw);
                    return submitted.length === 1 ? "Another user on this browser is already called Mira." : null;
                },
            })
            .then((accepted) => Object.assign(window, { promptAccepted: accepted }));
    });
    const submittedValues = () =>
        page.evaluate(() => ("submitted" in window && Array.isArray(window.submitted) ? window.submitted : []));
    const accepted = () => page.evaluate(() => ("promptAccepted" in window ? window.promptAccepted : undefined));

    // Enter on an empty field submits nothing.
    await page.keyboard.press("Enter");
    expect(await submittedValues()).toEqual([]);

    await page.keyboard.type("Mira");
    await page.keyboard.press("Enter");
    await expect.poll(submittedValues).toEqual(["Mira"]);
    expect(await accepted()).toBeUndefined();

    await page.keyboard.press("Enter");
    await expect.poll(submittedValues).toEqual(["Mira", "Mira"]);
    await expect.poll(accepted).toBe(true);
    // The closing card no longer holds the keyboard.
    expect(await page.evaluate(() => window.game?.textInput.focused ?? null)).toBeNull();
});
