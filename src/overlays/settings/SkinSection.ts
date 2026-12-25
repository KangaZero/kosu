import type { Game } from "@/app/Game";
import { Bindable } from "@/core/Bindable";
import { formatMultiplier } from "@/core/format";
import type { Labelled } from "@/core/labelled";
import type { Disposer } from "@/core/Signal";
import { formattingLocales, strings } from "@/localisation";
import { kosuSkinSubsection } from "@/overlays/settings/KosuSkinSection";
import { buttonRow, checkboxRow, dropdownRow, type SettingsRow, sliderRow, textRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { skinErrorText } from "@/skin/SkinImport";
import { Dropdown } from "@/ui/Dropdown";
import { KangaColors, KangaStatusColors } from "@/ui/theme";

/** Dropdown entry that picks a random skin (lazer's "<Random skin>"). */
const RANDOM = "\u0000random";

function skinItems(game: Game): Labelled<string>[] {
    const imported = game.skins.imported;
    const text = strings().settings.skin;
    // Same-named skins by different authors stay tellable apart.
    const named = new Map<string, number>();
    for (const s of imported) named.set(s.name.toLowerCase(), (named.get(s.name.toLowerCase()) ?? 0) + 1);
    const labelFor = (s: { name: string; author: string }) =>
        (named.get(s.name.toLowerCase()) ?? 0) > 1 ? `${s.name} (${s.author})` : s.name;
    return [
        ...(imported.length ? [{ value: RANDOM, label: text.randomSkin }] : []),
        { value: "", label: text.defaultSkin },
        ...imported.map((s) => ({ value: s.id, label: labelFor(s) })),
    ];
}

function dropdownIn(row: SettingsRow): Dropdown<string> | null {
    return (row.control.children.find((c) => c instanceof Dropdown) as Dropdown<string> | undefined) ?? null;
}

/**
 * lazer's skin section: the current skin (with a random pick), import,
 * export and delete, then the beatmap skin toggles and cursor settings.
 */
export function skinSection(game: Game, owner: Disposer): SectionDef {
    const s = game.settings;
    const skins = game.skins;
    const labels = strings().settings.skin;

    // The dropdown edits a proxy so "<Random skin>" never lands in settings.
    const choice = new Bindable<string>("");
    owner.add(s.skin.bind((v) => (choice.value = v), true));
    choice.bind((v) => {
        if (v === RANDOM) {
            choice.value = s.skin.value;
            skins.selectRandom();
        } else {
            s.skin.value = v;
        }
    });
    const current = dropdownRow(labels.current.caption, skinItems(game), choice, {
        keywords: "skin osk select theme",
        description: labels.current.description,
    });
    const dropdown = dropdownIn(current);

    const about = textRow("", { color: KangaColors.muted, size: 12, keywords: "skin author" });
    const describe = () => {
        const info = skins.currentInfo.value;
        const id = s.skin.value;
        const pending = id ? skins.store.get(id) : undefined;
        if (skins.loading.value && pending) about.block.content = labels.loading(pending.name);
        else if (info)
            about.block.content = labels.imported(
                info.name,
                info.author,
                new Date(info.addedAt).toLocaleDateString(formattingLocales())
            );
        else about.block.content = labels.builtIn;
        about.row.onLayoutChange?.();
    };

    // lazer's "Skin layout editor" button.
    const layoutEditor = buttonRow(labels.layoutEditor, () => game.openSkinEditor(), {
        icon: "brush",
        keywords: "hud layout editor position move drag components",
    });
    const importSkin = buttonRow(labels.importSkin, () => game.pickFiles(".osk,.zip"), {
        icon: "fileImport",
        color: "brand",
        keywords: "skin osk add file drop",
    });
    const exportSkin = buttonRow(
        labels.exportSkin,
        () => {
            const info = skins.currentInfo.value;
            if (!info) return;
            skins.exportSkin(info.id).then(
                () => game.notifications.success(labels.exported(info.name)),
                (error: unknown) => game.notifications.error(labels.exportFailed(info.name, skinErrorText(error)))
            );
        },
        { icon: "download", color: KangaColors.strokeFrom, keywords: "skin osk save download" }
    );
    const deleteSkin = buttonRow(
        labels.deleteSkin,
        () => {
            const info = skins.currentInfo.value;
            if (!info) return;
            void game.dialog
                .confirm({
                    title: labels.deleteDialog.title,
                    text: labels.deleteDialog.text(info.name),
                    confirmText: labels.deleteDialog.confirm,
                    danger: true,
                    icon: "trash",
                })
                .then(async (ok) => {
                    if (!ok) return;
                    try {
                        await skins.deleteSkin(info.id);
                        game.notifications.success(labels.deleted(info.name));
                    } catch (e) {
                        console.warn("skin delete failed", e);
                        game.notifications.error(labels.deleteFailed(info.name));
                    }
                });
        },
        { icon: "trash", color: KangaStatusColors.danger, keywords: "skin remove" }
    );

    // Export and delete only apply to imported skins (lazer: not the protected built-ins).
    const sync = () => {
        const imported = !!skins.currentInfo.value && !skins.loading.value;
        exportSkin.control.enabled = imported;
        deleteSkin.control.enabled = imported;
        describe();
    };
    owner.add(
        skins.store.changed.add(() => {
            dropdown?.setItems(skinItems(game));
            sync();
        })
    );
    owner.add(skins.currentInfo.bind(sync));
    owner.add(skins.loading.bind(sync));
    sync();

    const defaultSelected = new Bindable(s.skin.value === "");
    owner.add(s.skin.bind((v) => (defaultSelected.value = v === "")));

    const text = strings().settings.sections.skin;
    return {
        id: "skin",
        title: text.title,
        icon: "brush",
        subsections: [
            {
                title: text.currentSkin,
                rows: [current, about.row, layoutEditor, importSkin, exportSkin, deleteSkin],
            },
            // Only while kosu's own skin is selected. (Other skins still get its images for parts they
            // leave out, but never its colours.)
            kosuSkinSubsection(game, defaultSelected, owner),
            {
                title: text.results,
                rows: [
                    checkboxRow(labels.resultsScreen.caption, s.skinResultsScreen, {
                        description: labels.resultsScreen.description,
                        keywords: "skin ranking results score screen panel stable grade",
                    }),
                ],
            },
            {
                title: text.menus,
                rows: [
                    checkboxRow(labels.skinInMenus.caption, s.skinInMenus, {
                        description: labels.skinInMenus.description,
                        keywords: "skin menu cursor sounds background mod icons stable glow",
                    }),
                ],
            },
            {
                title: text.beatmap,
                rows: [
                    checkboxRow(labels.beatmapSkins.caption, s.beatmapSkin, {
                        description: labels.beatmapSkins.description,
                        keywords: "skin custom elements images",
                    }),
                    checkboxRow(labels.beatmapColours.caption, s.beatmapColours, {
                        description: labels.beatmapColours.description,
                        keywords: "skin custom colours colors combo",
                    }),
                ],
            },
            {
                title: text.cursor,
                rows: [
                    sliderRow(labels.menuCursorSize, s.menuCursorSize, formatMultiplier, { keywords: "cursor scale" }),
                    sliderRow(labels.cursorSize, s.cursorSize, formatMultiplier, { keywords: "cursor scale" }),
                    checkboxRow(labels.autoCursorSize, s.autoCursorSize, {
                        keywords: "cursor circle size auto",
                    }),
                    checkboxRow(labels.cursorTrail, s.cursorTrail, { keywords: "cursor trail" }),
                    checkboxRow(labels.cursorRipples, s.cursorRipples, { keywords: "cursor ripple click press" }),
                    checkboxRow(labels.cursorExpand, s.cursorExpand, { keywords: "cursor pulse click" }),
                    checkboxRow(labels.cursorRotation, s.cursorRotation, { keywords: "cursor rotation drag" }),
                    checkboxRow(labels.touchCursor, s.gameplayCursorDuringTouch, {
                        keywords: "cursor touchscreen mobile",
                    }),
                    checkboxRow(labels.systemCursor.caption, s.hardwareCursor, {
                        keywords: "cursor system hardware os mouse pointer latency lag",
                        description: labels.systemCursor.description,
                        tooltip: labels.systemCursor.tooltip,
                    }),
                ],
            },
        ],
    };
}
