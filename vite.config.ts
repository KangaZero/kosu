/// <reference types="vitest/config" />
import { execSync } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import { assetPacks } from "./tools/assetPacks.ts";
import { iconFont } from "./tools/iconFont.ts";
import { pixiBindGroupCache } from "./tools/pixiBindGroupCache.ts";

/** Git's usual short commit id length. */
const SHORT_COMMIT_LENGTH = 7;

function buildInfo(): string {
    const sha = process.env.GITHUB_SHA?.slice(0, SHORT_COMMIT_LENGTH);
    if (sha) return sha;
    try {
        return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
            .toString()
            .trim();
    } catch {
        return "dev";
    }
}

const root = fileURLToPath(new URL(".", import.meta.url));
const packs = assetPacks(root);
const icons = await iconFont(root);

export default defineConfig({
    // Relative base: the build works from the site root and from any
    // sub-path preview without rebuilding.
    base: "./",
    // Warn when our plugins (tools/) use APIs slated for removal in the next major.
    future: "warn",
    define: {
        __BUILD_INFO__: JSON.stringify(buildInfo()),
        ...packs.define,
        ...icons.define,
    },
    plugins: [packs.plugin, icons.plugin, pixiBindGroupCache],
    // The dependency pre-bundle resolves pixi's internal imports itself (dev only).
    optimizeDeps: { rolldownOptions: { plugins: [pixiBindGroupCache] } },
    // `@/*` comes from tsconfig.json `paths`: one source of truth for tsc and Vite.
    resolve: { tsconfigPaths: true },
    build: {
        target: "es2022",
        sourcemap: true,
        chunkSizeWarningLimit: 1500,
        // Emit dist/.vite/license.md with every bundled dependency's license.
        license: true,
        rolldownOptions: {
            output: {
                codeSplitting: {
                    // Keep the renderer library in its own long-cached chunk.
                    groups: [{ name: "pixi", test: /node_modules[\\/]pixi\.js[\\/]/ }],
                },
            },
        },
    },
    // Dev server stays on localhost; use `just dev-host` to expose it on the LAN.
    server: {
        // Added to Vite's own list (.git, node_modules, test-results, cacheDir). direnv's flake profile
        // links into the dev shell's Nix store closure (~40k paths), and the watcher follows symlinks:
        // crawling it held the first page load for ~53 s (0.9 s without it).
        watch: { ignored: ["**/.direnv/**"] },
    },
    test: {
        include: ["tests/**/*.test.ts"],
        environment: "node",
        // Undo vi.spyOn / vi.fn implementations and vi.stubGlobal after every test.
        restoreMocks: true,
        unstubGlobals: true,
    },
});
