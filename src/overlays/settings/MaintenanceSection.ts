import type { Game } from "@/app/Game";
import { formatBytes } from "@/core/format";
import type { Disposer } from "@/core/Signal";
import { strings } from "@/localisation";
import { buttonRow, textRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { KangaColors, KangaStatusColors } from "@/ui/theme";

export function maintenanceSection(game: Game, owner: Disposer): SectionDef {
    const stats = textRow("", { color: KangaColors.muted, size: 12, keywords: "library storage" });
    let scoreCount = 0;
    const refresh = () => {
        const sets = game.library.sets;
        const bytes = sets.reduce((a, s) => a + (s.sizeBytes || 0), 0);
        const diffs = sets.reduce((a, s) => a + s.difficulties.length, 0);
        stats.block.content = `${sets.length} beatmap sets (${diffs} difficulties, ${formatBytes(bytes)}) and ${scoreCount} local scores.`;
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
            game.notifications.info("Your library is already empty.");
            return;
        }
        const ok = await game.dialog.confirm({
            title: "Delete all beatmaps?",
            text: `This removes all ${n} beatmap sets stored in this browser. Scores are kept.`,
            confirmText: "Delete everything",
            danger: true,
        });
        if (!ok) return;
        // The library may have changed while the dialog was up (or a queued
        // second request already emptied it): delete what is there now.
        const sets = [...game.library.sets];
        if (!sets.length) return;
        const note = game.notifications.progress(`Deleting ${sets.length} beatmap sets…`);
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
        if (deleted === sets.length) note.complete(`Deleted ${deleted} beatmap sets.`);
        else note.fail(`Deleted ${deleted} of ${sets.length} beatmap sets; the rest could not be removed.`);
    };

    const clearScores = async () => {
        const ok = await game.dialog.confirm({
            title: "Clear all scores?",
            text: "Every local score and play history entry will be permanently removed.",
            confirmText: "Clear scores",
            danger: true,
        });
        if (!ok) return;
        try {
            await game.scores.clear();
        } catch (e) {
            console.warn("clearing scores failed", e);
            game.notifications.error("Could not clear scores.");
            return;
        }
        scoreCount = 0;
        refresh();
        game.notifications.success("All scores cleared.");
    };

    const resetSettings = async () => {
        const ok = await game.dialog.confirm({
            title: "Reset all settings?",
            text: "Every setting returns to its default value. Your beatmaps and scores are not affected.",
            confirmText: "Reset settings",
            danger: true,
        });
        if (!ok) return;
        game.settings.resetAll();
        game.notifications.success("Settings reset to defaults.");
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
                    buttonRow("Import beatmaps (.osz)", () => game.pickFiles(), {
                        icon: "fileImport",
                        color: "brand",
                        keywords: "add file drop",
                    }),
                    buttonRow("Delete all beatmaps", () => void deleteAll(), {
                        icon: "trash",
                        color: KangaStatusColors.danger,
                        keywords: "remove library clear",
                    }),
                ],
            },
            {
                title: text.scores,
                rows: [
                    buttonRow("Clear all scores", () => void clearScores(), {
                        icon: "eraser",
                        color: KangaStatusColors.danger,
                        keywords: "history delete",
                    }),
                ],
            },
            {
                title: text.settings,
                rows: [
                    buttonRow("Reset all settings", () => void resetSettings(), {
                        icon: "refresh",
                        color: KangaColors.border,
                        keywords: "defaults restore",
                    }),
                ],
            },
        ],
    };
}
