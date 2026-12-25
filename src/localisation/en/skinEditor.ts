import type { Anchor, HudComponentType } from "@/gameplay/hud/layout/HudLayout";
import { counted } from "@/localisation/en/grammar";
import type { SkinArchiveProblem } from "@/skin/SkinImport";

/** The keys the skin editor's hint line names: key names stay in code, each language words the sentence. */
export interface SkinEditorHintKeys {
    /** Held while dragging to move freely ("Shift"). */
    readonly noSnap: string;
    readonly remove: string;
    readonly undo: string;
    readonly redo: string;
    readonly save: string;
    /** Whatever the "toggle skin editor" action is bound to. */
    readonly toggle: string;
    readonly back: string;
}

export const skinEditor = {
    title: "Skin layout editor",
    loadingPreview: "Loading preview…",
    /** The skin name shown while kosu's own skin is selected. */
    defaultSkinName: "kosu (default skin)",
    /** Top bar: skin name, which layout is in effect, and whether it is saved. */
    subtitle: (skinName: string, builtIn: boolean, unsaved: boolean) =>
        `${skinName} · ${builtIn ? "built-in layout" : "custom layout"}${unsaved ? " · unsaved changes" : ""}`,
    hint: (keys: SkinEditorHintKeys) =>
        `Drag to move (${keys.noSnap}: no snapping) · drag a corner to scale · arrows nudge · ${keys.remove} removes · ${keys.undo} / ${keys.redo} · ${keys.save} saves · ${keys.toggle} or ${keys.back} closes`,
    toolbar: {
        undo: (keys: string) => `Undo (${keys})`,
        redo: (keys: string) => `Redo (${keys})`,
        reset: "Reset to default",
        resetTooltip: "Go back to the skin's built-in layout (save to keep it)",
        revert: "Revert",
        revertTooltip: "Undo every change since the last save",
        save: "Save",
        saveTooltip: (keys: string) => `Save this layout for the skin (${keys})`,
        close: "Close",
    },
    saved: {
        builtIn: (skinName: string) => `${skinName} uses its built-in HUD layout again.`,
        custom: (skinName: string) => `Saved the HUD layout for ${skinName}.`,
    },
    unsavedDialog: {
        title: "Save layout changes?",
        text: (skinName: string) => `You have unsaved changes to the HUD layout of ${skinName}.`,
        confirm: "Save and close",
        cancel: "Discard changes",
    },
    list: {
        components: "Components",
        addComponent: "Add component",
        empty: "No components. Add some below.",
        /** A second copy of a component, by its number. */
        numbered: (name: string, number: string) => `${name} (${number})`,
        hiddenBySettings: "Hidden by the HUD settings (Settings → Gameplay → HUD)",
        hide: "Hide",
        show: "Show",
        remove: "Remove",
    },
    properties: {
        selectedComponent: "Selected component",
        help: 'Click a component in the preview (or the list) to select it.\n\nDrag to move it; it snaps to the screen edges and centre (hold Shift to move freely). Drag a corner to resize it.\n\nLayouts are saved per skin. "Reset to default" goes back to the skin\'s built-in layout.',
        hiddenBySettings: "Hidden by the HUD settings (Settings → Gameplay → HUD).",
        anchor: "Anchor",
        origin: "Origin",
        closest: "Closest",
        scale: "Scale",
        rotation: "Rotation",
        visible: "Visible",
        bringToFront: "Bring to front",
        sendToBack: "Send to back",
        removeComponent: "Remove component",
    },
    /** lazer's Anchor names, spaced. */
    anchors: {
        TopLeft: "Top left",
        TopCentre: "Top centre",
        TopRight: "Top right",
        CentreLeft: "Centre left",
        Centre: "Centre",
        CentreRight: "Centre right",
        BottomLeft: "Bottom left",
        BottomCentre: "Bottom centre",
        BottomRight: "Bottom right",
    } satisfies Record<Anchor, string>,
    /** The HUD components as the editor lists them. */
    components: {
        score: { name: "Score", description: "The score, in the skin's score font." },
        accuracy: { name: "Accuracy", description: "Accuracy so far, in the skin's score font." },
        combo: { name: "Combo counter", description: "The current combo, in the skin's combo font." },
        health: { name: "Health bar", description: "The skin's health bar (scorebar)." },
        songProgress: {
            name: "Song progress bar",
            description: "Elapsed / remaining time across the screen, with the difficulty graph.",
        },
        legacySongProgress: { name: "Song progress pie", description: "osu!stable's progress pie." },
        hitErrorMeter: {
            name: "Hit error meter",
            description: "kosu's hit error meter: the timing windows with a tick per hit.",
        },
        legacyHitErrorMeter: { name: "Hit error bar (stable)", description: "osu!stable's hit error bar." },
        keyCounter: { name: "Key overlay", description: "Key and mouse button presses." },
        leaderboard: { name: "Gameplay leaderboard", description: "Your local scores on this difficulty, live." },
        beatmapInfo: { name: "Beatmap info", description: "Artist, title, difficulty, mapper, star rating and mods." },
        unstableRate: {
            name: "Unstable rate",
            description: "Hit timing consistency: 10 × the standard deviation of your hit errors (lower is better).",
        },
        performancePoints: {
            name: "Performance points (pp)",
            description:
                "A live estimate of the pp for what you have played so far (osu!standard formula, kosu's own difficulty calculation).",
        },
        judgementCounter: { name: "Judgement counter", description: "How many 300s, 100s, 50s and misses so far." },
        modDisplay: {
            name: "Mod display",
            description:
                "The mods in play: the skin's selection-mod icons where it has them, otherwise kosu's mod badges.",
        },
    } satisfies Record<HudComponentType, { readonly name: string; readonly description: string }>,
    /** The stand-in beatmap the preview plays when none is selected. */
    sampleBeatmap: { title: "Sample beatmap", version: "Preview" },
    /** The preview leaderboard's made-up players, by letter. */
    samplePlayer: (letter: string) => `Player ${letter}`,
    /** Skin import, loading and export notices. */
    imports: {
        importing: (count: number) => `Importing ${counted(count, "skin", "skins")}…`,
        importedSome: (imported: number, total: number) => `Imported ${imported} of ${total} skins. Click to view.`,
        importedMany: (count: number) => `Imported ${count} skins! Click to view.`,
        importedOne: (skinName: string) => `Imported ${skinName}! Click to view.`,
        failed: "Skin import failed.",
        fileFailed: (fileName: string, reason: string) => `${fileName}: ${reason}`,
        loadFailed: (skinName: string) => `Couldn't load the skin "${skinName}", so the default skin is used instead.`,
        problems: {
            invalidArchive: "Not a valid skin archive",
            beatmapNotSkin: "This is a beatmap, not a skin",
            noSkinIni: "No skin.ini in archive",
            emptyArchive: "The skin archive is empty",
            filesMissing: "The skin files are missing",
        } satisfies Record<SkinArchiveProblem, string>,
    },
} as const;
