import type { Game } from "@/app/Game";
import { Bindable } from "@/core/Bindable";
import type { Disposer } from "@/core/Signal";
import { type Bindings, type KeyedText, resolveBindings, withKeys } from "@/input/bindings";
import { activeLocale, LOCALE_NAMES, LOCALES, type Locale, strings } from "@/localisation";
import { buttonRow, dropdownRow, noticeRow, textRow } from "@/overlays/settings/rows";
import type { SectionDef, SubsectionDef } from "@/overlays/settings/types";
import { Colors, KangaColors, KangaStatusColors } from "@/ui/theme";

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
    const text = strings().settings;
    return {
        id: "general",
        title: text.sections.general.title,
        icon: "gear",
        subsections: [
            languageSubsection(game, owner),
            {
                title: text.sections.general.about,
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
                title: text.sections.general.shortcuts,
                rows: [shortcuts.row],
            },
        ],
    };
}

/**
 * lazer's General → Language: a dropdown of the languages kosu has, each in
 * its own name. The pick is saved at once but applies on reload, so a Reload
 * button shows while it differs from the language this page runs in.
 */
function languageSubsection(game: Game, owner: Disposer): SubsectionDef {
    const text = strings().settings.language;
    const picked = new Bindable<Locale>(activeLocale());
    const reloadPending = new Bindable(false);
    owner.add(
        picked.changed.add((locale) => {
            game.settings.language.value = locale;
            reloadPending.value = locale !== activeLocale();
        })
    );
    return {
        title: text.title,
        rows: [
            dropdownRow(
                text.caption,
                LOCALES.map((locale) => ({ value: locale, label: LOCALE_NAMES[locale] })),
                picked,
                { keywords: "language locale translation english japanese 言語 日本語" }
            ),
            noticeRow(text.reloadNotice, KangaStatusColors.warning, "globe", {
                visibleWhen: reloadPending,
                action: { text: text.reload, onClick: () => game.restart() },
                keywords: "reload restart language",
            }),
        ],
    };
}
