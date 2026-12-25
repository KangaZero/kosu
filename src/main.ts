import { Game } from "@/app/Game";
import { watchLongFrames } from "@/debug/longFrames";
import { strings } from "@/localisation";

/**
 * Entry point: the whole game (menus included) is one PixiJS application
 * rendered into #app. See src/app/Game.ts for the service wiring.
 */
async function main(): Promise<void> {
    const host = document.getElementById("app");
    if (!host) throw new Error("#app host element missing");
    // Dev builds report freezes to the console (src/debug/longFrames.ts). Not under automation:
    // test browsers render on the CPU, so every frame would count as one.
    if (import.meta.env.DEV && !navigator.webdriver)
        watchLongFrames(() => window.game?.currentScreen?.constructor.name ?? "boot");
    try {
        const game = await Game.boot(host);
        if (import.meta.env.DEV) window.game = game;
    } catch (error) {
        console.error("failed to start", error);
        showFatal(host, error);
    }
}

/**
 * Last-resort message when no renderer can start (no WebGL/WebGPU). This
 * is the only text ever drawn outside the canvas, because without a
 * renderer there is no canvas to draw into. Game.boot sets the language
 * before it starts the renderer, so the message reads in it; a failure
 * before that point (loading settings) leaves the default, English.
 */
function showFatal(host: HTMLElement, error: unknown): void {
    const box = document.createElement("div");
    box.style.cssText =
        "position:fixed;inset:0;display:flex;align-items:center;justify-content:center;" +
        "color:#eee;font:16px system-ui,sans-serif;text-align:center;padding:24px;background:#111;";
    box.textContent = strings().app.bootFailed(error instanceof Error ? error.message : String(error));
    host.appendChild(box);
}

void main();
