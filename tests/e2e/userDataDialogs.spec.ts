/**
 * The user data dialogs, driven like a player: the export table downloads a
 * file, Import data… reads it back through the file picker, card A's hold
 * leads to card F (a replace that loses a score), a damaged file gets card D,
 * and Delete profile data… only deletes after a full 500 ms hold.
 */
import { expect, test as it, type Page } from "@playwright/test";
import { FIXTURE_BEATMAP_FOLDER, packBeatmapFolder } from "../support/beatmapArchive.ts";

/** USER_CHIP_LABEL (src/overlays/Toolbar.ts) and DELETE_PROFILE_DATA_LABEL (ProfileOverlay.ts); importing them would load Pixi into Node. */
const USER_CHIP_LABEL = "user chip";
const DELETE_PROFILE_DATA_LABEL = "delete profile data";
/** The user card's export and import rows (their fixed ids in src/overlays/profile/UserCard.ts). */
const EXPORT_DATA_ROW = "export data";
const IMPORT_DATA_ROW = "import data";
/** Lazer's dangerous hold is 500 ms; hold well past it (headless frames are slow). */
const FULL_HOLD_MS = 1500;
/** Long enough for a card's elastic pop-in to settle before its buttons are measured. */
const POP_IN_SETTLE_MS = 800;
/** A short window, so card C has to shrink to fit (its buttons must stay on screen and holdable). */
const SHORT_WINDOW = { width: 900, height: 480 };
/** How long a card may take to appear: every step round-trips through SwiftShader, slow under load. */
const CARD_WAIT_MS = 20_000;
/** Same-origin path the test serves the fixture archive at. */
const FIXTURE_PATH = "/__fixture.osz";
/** The imported user's id: not the local Guest's, so the file's user is someone new. */
const MIRA_ID = "00000000-0000-4000-8000-0000000000aa";
/** A pp no score on the fixture's Normal can be worth. */
const FAKED_PP = 99_999;
/** A 1×1 PNG: a picture an export file can carry. */
const TINY_PNG_DATA_URL =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

async function openGame(page: Page): Promise<void> {
    await page.goto("/");
    await page.waitForFunction(() => window.game?.statistics.current.value != null);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => window.game?.toolbarVisible.value === true);
    // The offline dev server's boot toasts sit above popups and would take the clicks.
    await page.evaluate(() => {
        for (const toast of [...(window.game?.toasts.children ?? [])]) {
            if ("close" in toast && typeof toast.close === "function") toast.close();
        }
    });
}

async function centreOfLabelled(page: Page, targetLabel: string): Promise<{ x: number; y: number }> {
    // Lazy overlays (the profile) build once their code has loaded.
    await page.waitForFunction((wanted) => window.game?.app.root.getChildByLabel(wanted, true) != null, targetLabel);
    return page.evaluate((wanted) => {
        const target = window.game?.app.root.getChildByLabel(wanted, true);
        if (target === null || target === undefined) throw new Error(`nothing labelled "${wanted}"`);
        const bounds = target.getBounds();
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    }, targetLabel);
}

async function clickLabelled(page: Page, targetLabel: string): Promise<void> {
    const centre = await centreOfLabelled(page, targetLabel);
    await page.mouse.click(centre.x, centre.y);
}

/** The open dialog's visible texts (title first), or null when it is closed. */
function dialogTexts(page: Page): Promise<string[] | null> {
    return page.evaluate(() => {
        const dialog = window.game?.dialog;
        if (dialog === undefined || !dialog.isOpen) return null;
        const texts: string[] = [];
        const visit = (node: { visible: boolean; children: readonly unknown[]; text?: unknown }): void => {
            if (!node.visible) return;
            if (typeof node.text === "string" && node.text !== "") texts.push(node.text);
            for (const child of node.children) visit(child as typeof node);
        };
        visit(dialog);
        return texts;
    });
}

/** Wait for a card whose texts include `title`, and let it settle. */
async function waitForCard(page: Page, title: string): Promise<void> {
    await expect.poll(() => dialogTexts(page), { timeout: CARD_WAIT_MS }).toEqual(expect.arrayContaining([title]));
    await page.waitForTimeout(POP_IN_SETTLE_MS);
}

async function dialogButtonCentre(page: Page, caption: string): Promise<{ x: number; y: number }> {
    return page.evaluate((wanted) => {
        const button = window.game?.dialog.buttons.find((candidate) => candidate.caption === wanted);
        if (button === undefined) throw new Error(`no dialog button "${wanted}"`);
        const bounds = button.getBounds();
        return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    }, caption);
}

async function pressDialogButton(page: Page, caption: string, holdMs = 0): Promise<void> {
    const centre = await dialogButtonCentre(page, caption);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    if (holdMs > 0) await page.waitForTimeout(holdMs);
    await page.mouse.up();
}

/**
 * Press and release a dialog button, or Space, inside one task, so no frame
 * runs in between: a tap that cannot have held. (Separate page.mouse calls
 * each round-trip to the page, which under load can outlast the hold itself.)
 */
async function tapWithinOneFrame(page: Page, caption: string | "Space"): Promise<void> {
    await page.evaluate((target) => {
        const game = window.game;
        if (game === undefined) throw new Error("window.game is missing");
        if (target === "Space") {
            window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true }));
            window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " ", bubbles: true }));
            return;
        }
        const button = game.dialog.buttons.find((candidate) => candidate.caption === target);
        if (button === undefined) throw new Error(`no dialog button "${target}"`);
        const bounds = button.getBounds();
        const canvas = game.app.pixi.canvas;
        const offset = canvas.getBoundingClientRect();
        const pointer = {
            clientX: offset.left + bounds.x + bounds.width / 2,
            clientY: offset.top + bounds.y + bounds.height / 2,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            button: 0,
            bubbles: true,
        };
        canvas.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
        canvas.dispatchEvent(new PointerEvent("pointerup", { ...pointer, buttons: 0 }));
    }, caption);
}

function latestNotification(page: Page): Promise<string | undefined> {
    return page.evaluate(() => window.game?.notifications.list[0]?.text.value);
}

/** Give the current user one score and one play on `beatmapKey`. */
async function addScore(page: Page, beatmapKey: string): Promise<void> {
    await page.evaluate(async (key) => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const userId = game.profile.currentId;
        const date = Date.now() - 60_000;
        const hits = { count300: 95, count100: 4, count50: 1, countMiss: 0, maxCombo: 100 };
        const map = { beatmapKey: key, title: `Map ${key}`, artist: "kosu", version: "Normal" };
        await game.scores.add(
            {
                ...map,
                ...hits,
                beatmapId: 1,
                setId: 1,
                creator: "kosu",
                mods: [],
                score: 900_000,
                accuracy: 0.97,
                grade: "S",
                passed: true,
                date,
                player: game.profile.name.value,
                userId,
                pp: 100,
            },
            undefined
        );
        await game.plays.add({
            ...map,
            ...hits,
            userId,
            date,
            outcome: "passed",
            playTimeMs: 90_000,
            score: 900_000,
            accuracy: 0.97,
            judgedObjects: 100,
            totalObjects: 100,
            mods: [],
            grade: "S",
            pp: 100,
        });
    }, beatmapKey);
}

function scoreKeys(page: Page): Promise<string[]> {
    return page.evaluate(async () => {
        const game = window.game;
        if (game === undefined) return [];
        return (await game.scores.forUser(game.profile.currentId)).map((score) => score.beatmapKey).sort();
    });
}

it("exports through the table, and a replace that would lose a score asks twice, each by holding", async ({ page }) => {
    // Several dialogs, each step a SwiftShader round trip.
    it.slow();
    await openGame(page);
    await addScore(page, "bid:1");

    await clickLabelled(page, USER_CHIP_LABEL);
    await clickLabelled(page, EXPORT_DATA_ROW);
    await waitForCard(page, "Export user data");
    const downloading = page.waitForEvent("download");
    await pressDialogButton(page, "Export 1 user");
    const exported = await (await downloading).path();

    // A score the backup doesn't have: replacing with the backup would lose it.
    await addScore(page, "bid:2");
    await clickLabelled(page, USER_CHIP_LABEL);
    const choosing = page.waitForEvent("filechooser");
    await clickLabelled(page, IMPORT_DATA_ROW);
    await (await choosing).setFiles(exported);
    await waitForCard(page, "Import user data");
    expect(await dialogTexts(page)).toEqual(expect.arrayContaining(["Update · +0 scores"]));
    await pressDialogButton(page, "Continue with 1 user");

    await waitForCard(page, "Update your profile?");
    // A tap on a hold button does nothing.
    await tapWithinOneFrame(page, "Hold to replace everything");
    await page.waitForTimeout(POP_IN_SETTLE_MS);
    expect(await dialogTexts(page)).toEqual(expect.arrayContaining(["Update your profile?"]));
    await pressDialogButton(page, "Hold to replace everything", FULL_HOLD_MS);

    await waitForCard(page, "Replace with a smaller backup?");
    expect(await dialogTexts(page)).toEqual(expect.arrayContaining(["1 (\u22121)"]));
    expect(await scoreKeys(page)).toEqual(["bid:1", "bid:2"]);
    await pressDialogButton(page, "Hold to replace and lose 1 score", FULL_HOLD_MS);

    await expect.poll(() => dialogTexts(page), { timeout: CARD_WAIT_MS }).toBeNull();
    await expect.poll(() => scoreKeys(page), { timeout: CARD_WAIT_MS }).toEqual(["bid:1"]);
    await expect.poll(() => latestNotification(page)).toMatch(/^Imported 1 user: .+ \(replaced\)\.$/);
});

it("an imported score claiming more pp than its hits allow on a library map is lowered, with a warning", async ({
    page,
}) => {
    // Several dialogs, each step a SwiftShader round trip.
    it.slow();
    const archive = packBeatmapFolder(FIXTURE_BEATMAP_FOLDER);
    await page.route(`**${FIXTURE_PATH}`, (route) =>
        route.fulfill({ body: Buffer.from(archive), contentType: "application/zip" })
    );
    await openGame(page);
    const beatmapKey = await page.evaluate(async (fixturePath) => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const response = await fetch(fixturePath);
        const [set] = await game.importFiles([new File([await response.blob()], "fixture.osz")]);
        const beatmapId = set?.difficulties[0]?.beatmapId ?? 0;
        if (beatmapId <= 0) throw new Error("the fixture beatmap didn't import with an online id");
        return `bid:${beatmapId}`;
    }, FIXTURE_PATH);
    await addScore(page, beatmapKey);
    const exported: unknown = JSON.parse(
        await page.evaluate(async () => {
            const game = window.game;
            if (game === undefined) throw new Error("window.game is missing");
            return JSON.stringify(await game.userData.exportFile([game.profile.currentId]));
        })
    );
    // The same file as someone new (another id and name), with the score's pp faked.
    const file = JSON.stringify(exported, (key, value: unknown) => {
        if (key === "pp" && value === 100) return FAKED_PP;
        if ((key === "id" || key === "userId") && typeof value === "string") return MIRA_ID;
        if (key === "name" && typeof value === "string") return "Mira";
        return value;
    });
    expect(file).toContain(`"pp":${FAKED_PP}`);

    await clickLabelled(page, USER_CHIP_LABEL);
    const choosing = page.waitForEvent("filechooser");
    await clickLabelled(page, IMPORT_DATA_ROW);
    // Note every notice the import posts (a progress notice is gone again by the time the import ends).
    await page.evaluate(() => {
        window.game?.notifications.posted.add((entry) => {
            document.body.dataset.postedNotices = `${document.body.dataset.postedNotices ?? ""}${entry.text.value}\n`;
        });
    });
    await (await choosing).setFiles({ name: "faked.json", mimeType: "application/json", buffer: Buffer.from(file) });
    await waitForCard(page, "Import user data");
    await page.keyboard.press("Enter");
    await expect
        .poll(() => page.evaluate(() => window.game?.notifications.list.map((entry) => entry.text.value) ?? []))
        .toContainEqual(expect.stringMatching(/^1 score claimed more pp than its hits are worth/));
    const importedPp = await page.evaluate(async (key) => {
        const game = window.game;
        if (game === undefined) throw new Error("window.game is missing");
        const mira = game.profile.users.value.find((user) => user.name === "Mira");
        if (mira === undefined) throw new Error("Mira wasn't imported");
        const scores = await game.scores.forBeatmap(key);
        return scores.filter((score) => score.userId === mira.id).map((score) => score.pp);
    }, beatmapKey);
    expect(importedPp).toHaveLength(1);
    expect(importedPp[0]).toBeLessThan(FAKED_PP);
    // The "Checking pp…" notice showed, and went once the import was written.
    expect(await page.evaluate(() => document.body.dataset.postedNotices?.split("\n"))).toContain("Checking pp\u2026");
    expect(
        await page.evaluate(
            () => window.game?.notifications.list.filter((entry) => entry.state.value === "active").length
        )
    ).toBe(0);
});

it("merging a file with nothing new writes nothing and says so; a damaged file gets card D", async ({ page }) => {
    // Several dialogs, each step a SwiftShader round trip.
    it.slow();
    await openGame(page);
    await addScore(page, "bid:1");
    const file = await page.evaluate(async () => {
        const game = window.game;
        if (game === undefined) throw new Error("window.game is missing");
        return JSON.stringify(await game.userData.exportFile([game.profile.currentId]));
    });

    await clickLabelled(page, USER_CHIP_LABEL);
    let choosing = page.waitForEvent("filechooser");
    await clickLabelled(page, IMPORT_DATA_ROW);
    await (await choosing).setFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(file) });
    await waitForCard(page, "Import user data");
    await page.keyboard.press("Enter");
    await waitForCard(page, "Update your profile?");
    await page.keyboard.press("Enter");
    await expect
        .poll(() => latestNotification(page))
        .toBe("Nothing new in this file: you already have all 1 score and 1 play.");
    expect(await scoreKeys(page)).toEqual(["bid:1"]);

    // The same records with a picture the user lacks: the merge has something new, and says what.
    const withPicture = file.replace('"avatar":null', `"avatar":"${TINY_PNG_DATA_URL}"`);
    expect(withPicture).not.toBe(file);
    await clickLabelled(page, USER_CHIP_LABEL);
    choosing = page.waitForEvent("filechooser");
    await clickLabelled(page, IMPORT_DATA_ROW);
    await (await choosing).setFiles({
        name: "pic.json",
        mimeType: "application/json",
        buffer: Buffer.from(withPicture),
    });
    await waitForCard(page, "Import user data");
    await page.keyboard.press("Enter");
    await waitForCard(page, "Update your profile?");
    await page.keyboard.press("Enter");
    await expect.poll(() => latestNotification(page)).toMatch(/^Imported 1 user: .+ \(new picture\)\.$/);

    // The same records with one setting changed: the tick box counts it, and the import applies it on its own.
    const withSetting = withPicture.replace('"showFps":false', '"showFps":true');
    expect(withSetting).not.toBe(withPicture);
    await clickLabelled(page, USER_CHIP_LABEL);
    choosing = page.waitForEvent("filechooser");
    await clickLabelled(page, IMPORT_DATA_ROW);
    await (await choosing).setFiles({
        name: "fps.json",
        mimeType: "application/json",
        buffer: Buffer.from(withSetting),
    });
    await waitForCard(page, "Import user data");
    expect(await dialogTexts(page)).toEqual(
        expect.arrayContaining(["Also import settings \u00b7 1 differs from yours"])
    );
    await page.keyboard.press("Enter");
    await waitForCard(page, "Update your profile?");
    await page.keyboard.press("Enter");
    await expect
        .poll(() => latestNotification(page))
        .toBe("1 setting imported; your scores and plays were already up to date.");
    expect(await page.evaluate(() => window.game?.settings.showFps.value)).toBe(true);

    await clickLabelled(page, USER_CHIP_LABEL);
    choosing = page.waitForEvent("filechooser");
    await clickLabelled(page, IMPORT_DATA_ROW);
    const damaged = file.replace('"accuracy":0.97', '"accuracy":7');
    await (await choosing).setFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from(damaged) });
    await waitForCard(page, "This file can't be imported");
    expect((await dialogTexts(page))?.join(" ")).toContain("accuracy must be a number from 0 to 1");
    await page.keyboard.press("Enter");
    await expect.poll(() => dialogTexts(page)).toBeNull();
});

it("Delete profile data… deletes the user only after a full hold of Space, in a window too short for the card", async ({
    page,
}) => {
    // Several dialogs, each step a SwiftShader round trip.
    it.slow();
    await page.setViewportSize(SHORT_WINDOW);
    await openGame(page);
    const doomed = await page.evaluate(async () => {
        const game = window.game;
        if (game === undefined) throw new Error("window.game is missing");
        const created = await game.profile.create("Doomed");
        if (!created.ok) throw new Error("couldn't create Doomed");
        const switched = await game.profile.switchTo(created.value.id);
        if (!switched.ok) throw new Error("couldn't switch");
        game.openProfile("edit");
        return created.value.id;
    });
    await page.waitForTimeout(POP_IN_SETTLE_MS);
    await clickLabelled(page, DELETE_PROFILE_DATA_LABEL);
    await waitForCard(page, "Delete Doomed?");
    const frame = await page.evaluate(() => window.game?.dialog.restingFrame);
    expect(frame?.top).toBeGreaterThanOrEqual(0);
    expect(frame?.bottom).toBeLessThanOrEqual(frame?.viewHeight ?? 0);

    await tapWithinOneFrame(page, "Hold to delete");
    await tapWithinOneFrame(page, "Space");
    await page.waitForTimeout(POP_IN_SETTLE_MS);
    expect(await page.evaluate((id) => window.game?.profile.users.value.some((user) => user.id === id), doomed)).toBe(
        true
    );

    await page.keyboard.down("Space");
    await page.waitForTimeout(FULL_HOLD_MS);
    await page.keyboard.up("Space");
    await expect
        .poll(() => page.evaluate((id) => window.game?.profile.users.value.some((user) => user.id === id), doomed))
        .toBe(false);
    await expect.poll(() => page.evaluate(() => window.game?.profile.name.value)).not.toBe("Doomed");
    await expect.poll(() => latestNotification(page)).toBe("Deleted Doomed.");
});
