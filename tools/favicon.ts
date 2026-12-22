/**
 * Writes kosu's icon files from src/app/tabIconArt.ts, so their colours come
 * from theme.ts like everything else (`just favicon`; commit the results):
 *
 * - public/favicon.svg: the tab icon, for browsers with SVG favicons;
 * - public/favicon-32.png: the same at 32 × 32, for those without;
 * - public/apple-touch-icon.png: a 180 × 180 home-screen tile (iOS wants
 *   PNG, with its own background and padding).
 *
 * Vite loads the module (it resolves the `@/` alias); Playwright's Chromium,
 * already pinned by the flake, rasterises the PNGs with a transparent page.
 * tests/app/tabIcon.test.ts fails when favicon.svg drifts from the module.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const ROOT = path.resolve(import.meta.dirname, "..");
const PUBLIC = path.join(ROOT, "public");
/** Pixel sizes: the classic favicon, and Apple's home-screen icon. */
const FAVICON_PX = 32;
const TOUCH_ICON_PX = 180;

interface IconModule {
    tabIconSvg(scale: number, options?: { tile: boolean }): string;
}

/** The module Vite loaded is data from outside the type system: check it has the renderer. */
function isIconModule(loaded: Record<string, unknown>): loaded is Record<string, unknown> & IconModule {
    return typeof loaded.tabIconSvg === "function";
}

async function loadIconModule(): Promise<IconModule> {
    const server = await createServer({
        root: ROOT,
        configLoader: "native",
        server: { middlewareMode: true },
        logLevel: "error",
    });
    try {
        const loaded: Record<string, unknown> = await server.ssrLoadModule("/src/app/tabIconArt.ts");
        if (!isIconModule(loaded)) throw new Error("src/app/tabIconArt.ts: tabIconSvg not found");
        return loaded;
    } finally {
        await server.close();
    }
}

async function rasterise(svg: string, sizePx: number): Promise<Buffer> {
    const browser = await chromium.launch();
    try {
        const page = await browser.newPage({ viewport: { width: sizePx, height: sizePx } });
        const imageUrl = `data:image/svg+xml,${encodeURIComponent(svg)}`;
        await page.setContent(`<img src="${imageUrl}" width="${sizePx}" height="${sizePx}" style="display:block">`);
        await page.locator("img").evaluate((image: HTMLImageElement) => image.decode());
        return await page.locator("img").screenshot({ omitBackground: true });
    } finally {
        await browser.close();
    }
}

const icons = await loadIconModule();
const favicon = icons.tabIconSvg(1);
writeFileSync(path.join(PUBLIC, "favicon.svg"), `${favicon}\n`);
writeFileSync(path.join(PUBLIC, "favicon-32.png"), await rasterise(favicon, FAVICON_PX));
writeFileSync(
    path.join(PUBLIC, "apple-touch-icon.png"),
    await rasterise(icons.tabIconSvg(1, { tile: true }), TOUCH_ICON_PX)
);
console.log("wrote public/favicon.svg, favicon-32.png, apple-touch-icon.png");
