import type { Game } from "@/app/Game";
import { formatBytes } from "@/core/format";
import type { Disposer } from "@/core/Signal";
import { strings } from "@/localisation";
import { buttonRow, textRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { KangaColors, KangaStatusColors } from "@/ui/theme";

export function maintenanceSection(game: Game, owner: Disposer): SectionDef {
    const labels = strings().settings.maintenance;
    const stats = textRow("", { color: KangaColors.muted, size: 12, keywords: "library storage" });
    let scoreCount = 0;
    const refresh = () => {
        const sets = game.library.sets;
        const bytes = sets.reduce((a, s) => a + (s.sizeBytes || 0), 0);
        const diffs = sets.reduce((a, s) => a + s.difficulties.length, 0);
        stats.block.content = labels.stats(sets.length, diffs, formatBytes(bytes), scoreCount);
        // The line can wrap differently now: re-measure the row.
        stats.row.onLayoutChange?.();
    };
    const countScores = () =>
        game.scores
            .all()
            .then((all) => {
                scoreCount = all.length;
                refresh();
            })
            .catch((error: unknown) => console.warn("settings: couldn't count local scores", error));
    owner.add(game.library.changed.add(refresh));
    owner.add(game.scores.changed.add(() => void countScores()));
    owner.add(game.scores.removed.add(() => void countScores()));
    refresh();
    void countScores();

    const deleteAll = async () => {
        const n = game.library.sets.length;
        if (!n) {
            game.notifications.info(labels.alreadyEmpty);
            return;
        }
        const ok = await game.dialog.confirm({
            title: labels.deleteAllDialog.title,
            text: labels.deleteAllDialog.text(n),
            confirmText: labels.deleteAllDialog.confirm,
            danger: true,
        });
        if (!ok) return;
        // The library may have changed while the dialog was up (or a queued
        // second request already emptied it): delete what is there now.
        const sets = [...game.library.sets];
        if (!sets.length) return;
        const note = game.notifications.progress(labels.deleting(sets.length));
        let done = 0,
            deleted = 0;
        for (const set of sets) {
            try {
                await game.library.delete(set.key);
                deleted++;
            } catch (e) {
                console.warn("delete failed", set.key, e);
            }
            note.progress.value = ++done / sets.length;
        }
        if (deleted === sets.length) note.complete(labels.deleted(deleted));
        else note.fail(labels.deletedSome(deleted, sets.length));
    };

    const clearScores = async () => {
        const ok = await game.dialog.confirm({
            title: labels.clearDialog.title,
            text: labels.clearDialog.text,
            confirmText: labels.clearDialog.confirm,
            danger: true,
        });
        if (!ok) return;
        try {
            await game.scores.clear();
        } catch (e) {
            console.warn("clearing scores failed", e);
            game.notifications.error(labels.clearFailed);
            return;
        }
        scoreCount = 0;
        refresh();
        game.notifications.success(labels.cleared);
    };

    const resetSettings = async () => {
        const ok = await game.dialog.confirm({
            title: labels.resetDialog.title,
            text: labels.resetDialog.text,
            confirmText: labels.resetDialog.confirm,
            danger: true,
        });
        if (!ok) return;
        game.settings.resetAll();
        game.notifications.success(labels.resetDone);
    };

    const text = strings().settings.sections.maintenance;
    return {
        id: "maintenance",
        title: text.title,
        icon: "wrench",
        subsections: [
            {
                title: text.beatmaps,
                rows: [
                    stats.row,
                    buttonRow(labels.importBeatmaps, () => game.pickFiles(), {
                        icon: "fileImport",
                        color: "brand",
                        keywords: "add file drop",
                    }),
                    buttonRow(labels.deleteAll, () => void deleteAll(), {
                        icon: "trash",
                        color: KangaStatusColors.danger,
                        keywords: "remove library clear",
                    }),
                ],
            },
            {
                title: text.scores,
                rows: [
                    buttonRow(labels.clearScores, () => void clearScores(), {
                        icon: "eraser",
                        color: KangaStatusColors.danger,
                        keywords: "history delete",
                    }),
                ],
            },
            {
                title: text.settings,
                rows: [
                    buttonRow(labels.resetSettings, () => void resetSettings(), {
                        icon: "refresh",
                        color: KangaColors.border,
                        keywords: "defaults restore",
                    }),
                ],
            },
        ],
    };
}
