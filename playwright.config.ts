/**
 * Browser tests (`just e2e`): the real game in headless Chromium against a
 * dev server of their own. Docs: https://playwright.dev/docs/test-configuration
 */

import { env } from "node:process";
import { defineConfig } from "@playwright/test";

/** Off the default dev port (5173), so a running `just dev` doesn't clash. */
const PORT = 5198;
const BASE_URL = `http://127.0.0.1:${PORT}`;

/**
 * A test boots the game, imports a beatmap and starts it; SwiftShader renders
 * on the CPU. This only catches a hung test: a passing one ends as soon as it
 * is done, so the room matters only on a machine busy with other work.
 */
const TEST_TIMEOUT_MS = 120_000;
/**
 * How long an `expect` or `expect.poll` keeps retrying (Playwright's default
 * is 5 s). Every frame is drawn on the CPU, and under a load average of 10–15
 * an overlay's build and pop-in outlast 5 s; a poll that passes still returns
 * at once, so the headroom only costs time on a real failure.
 */
const EXPECT_TIMEOUT_MS = 15_000;

/** The dev shell's Chromium wrapper (flake.nix): no display needed, no hostname resolves. */
const offlineChrome = env.OFFLINE_CHROME;
if (offlineChrome === undefined) throw new Error("OFFLINE_CHROME is unset: run the browser tests inside nix develop");

export default defineConfig({
    testDir: "tests/e2e",
    timeout: TEST_TIMEOUT_MS,
    expect: { timeout: EXPECT_TIMEOUT_MS },
    forbidOnly: env.CI !== undefined,
    reporter: "list",
    outputDir: ".cache/playwright",
    use: {
        baseURL: BASE_URL,
        launchOptions: { executablePath: offlineChrome },
        trace: "retain-on-failure",
    },
    webServer: {
        command: `node_modules/.bin/vite --configLoader native --host 127.0.0.1 --port ${PORT} --strictPort`,
        url: BASE_URL,
        reuseExistingServer: env.CI === undefined,
    },
});
