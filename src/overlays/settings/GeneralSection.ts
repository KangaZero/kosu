import type { Game } from "@/app/Game";
import type { Disposer } from "@/core/Signal";
import { type Bindings, type KeyedText, resolveBindings, withKeys } from "@/input/bindings";
import { buttonRow, textRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { Colors, KangaColors } from "@/ui/theme";

const REPO = "https://github.com/KangaZero/kosu";

/** The global shortcuts, each naming the keys bound now. */
const SHORTCUTS: readonly KeyedText[] = [
    (keys) => `${keys("toggleSettings")} — settings`,
    (keys) => `${keys("toggleBeatmapListing")} — beatmap listing`,
    (keys) => `${keys("toggleNotifications")} — notifications`,
    (keys) => `${keys("toggleNowPlaying")} — now playing`,
    (keys) => `${keys("toggleMods")} / ${keys("random")} — mods / random (song select)`,
    (keys) => `Alt + wheel, ${keys("volumeUp")} / ${keys("volumeDown")} — volume`,
    (keys) => `${keys("toggleFps")} — FPS counter`,
    (keys) => `${keys("fullscreen")} — fullscreen`,
    (keys) => `${keys("screenshot")} — screenshot`,
];

const shortcutList = (bindings: Bindings): string => SHORTCUTS.map((line) => withKeys(line, bindings)).join("\n");

export function generalSection(game: Game, owner: Disposer): SectionDef {
    const renderer = game.app.rendererKind === "webgpu" ? "WebGPU" : "WebGL";
    const shortcuts = textRow(shortcutList(game.input.bindings), { keywords: "keyboard shortcuts hotkeys fps" });
    // From the saved overrides, so it doesn't depend on Game having applied them first.
    owner.add(
        game.settings.keyBindings.changed.add((overrides) => {
            shortcuts.block.content = shortcutList(resolveBindings(overrides));
            shortcuts.row.onLayoutChange?.();
        })
    );
    return {
        id: "general",
        title: "General",
        icon: "gear",
        subsections: [
            {
                title: "About",
                rows: [
                    textRow(`kosu · build ${__BUILD_INFO__} · rendering with ${renderer}`, {
                        color: Colors.white,
                        size: 14,
                        keywords: "version build",
                    }).row,
                    textRow("An unofficial, open-source osu!std client that runs entirely in your browser.", {
                        keywords: "about",
                    }).row,
                    buttonRow(
                        "View source on GitHub",
                        () => game.input.withPointerReleased(() => window.open(REPO, "_blank", "noopener")),
                        { icon: "codeBranch", color: KangaColors.border, keywords: "github source code" }
                    ),
                    textRow(
                        "osu! is a trademark of ppy Pty Ltd. Beatmaps come from community mirrors (SayoBot, Mino, NeriNyan). PixiJS (MIT), Exo 2 (OFL), Font Awesome Free (CC BY 4.0 / OFL), Signalsmith Stretch (MIT).",
                        { color: KangaColors.muted, size: 12, keywords: "credits licences licenses" }
                    ).row,
                ],
            },
            {
                title: "Shortcuts",
                rows: [shortcuts.row],
            },
        ],
    };
}
