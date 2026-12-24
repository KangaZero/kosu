/**
 * User data export and import on real IndexedDB: the current user's scores
 * and plays go out as a file, come back in as a second user, and are still
 * there after a reload, with the same local pp.
 */
import { expect, test as it } from "@playwright/test";

/** The name the copy is imported under (the original keeps its own). */
const COPY_NAME = "Copy";
/** The fixture score's pp. */
const SCORE_PP = 250;

it("exports the current user and imports them back as another user that survives a reload", async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => window.game?.statistics.current.value != null);

    const original = await page.evaluate(async (scorePp) => {
        const { game } = window;
        if (game === undefined) throw new Error("window.game is missing: test a dev build");
        const userId = game.profile.currentId;
        const date = Date.now() - 60_000;
        const hits = { count300: 95, count100: 4, count50: 1, countMiss: 0, maxCombo: 100 };
        const map = { beatmapKey: "bid:424242", title: "Export Test", artist: "kosu", version: "Normal" };
        await game.scores.add(
            {
                ...map,
                ...hits,
                beatmapId: 424242,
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
                pp: scorePp,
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
            pp: scorePp,
        });
        const file = await game.userData.exportFile([userId]);
        const parsed = await game.userData.readFile(new Blob([JSON.stringify(file)], { type: "application/json" }));
        if (!parsed.ok) throw new Error(parsed.error.message);
        const applied = await game.userData.apply(
            parsed.value,
            [{ action: "add", name: "Copy", replacing: null }],
            false
        );
        if (!applied.ok) throw new Error(applied.error.code);
        return { id: userId, pp: game.statistics.current.value?.performance.pp ?? 0 };
    }, SCORE_PP);
    expect(original.pp).toBeGreaterThan(0);

    await page.reload();
    await page.waitForFunction(() => window.game?.statistics.current.value != null);
    const copy = await page.evaluate(
        async ({ copyName, originalId }) => {
            const { game } = window;
            if (game === undefined) return null;
            const user = game.profile.users.value.find((candidate) => candidate.name === copyName);
            if (user === undefined) return null;
            const switched = await game.profile.switchTo(user.id);
            if (!switched.ok) return null;
            return {
                isNewId: user.id !== originalId,
                scores: (await game.scores.forUser(user.id)).map((score) => score.title),
                plays: game.plays.forUser(user.id).length,
            };
        },
        { copyName: COPY_NAME, originalId: original.id }
    );
    expect(copy).toEqual({ isNewId: true, scores: ["Export Test"], plays: 1 });
    await expect
        .poll(() => page.evaluate(() => window.game?.statistics.current.value?.performance.pp))
        .toBe(original.pp);
});
