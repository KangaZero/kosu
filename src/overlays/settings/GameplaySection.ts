import type { Game } from "@/app/Game";
import { formatMultiplier } from "@/core/format";
import { labelledValues } from "@/core/labelled";
import { GAMEPLAY_MECHANICS } from "@/gameplay/scoring/mechanics";
import { actionLabel } from "@/input/bindings";
import { strings } from "@/localisation";
import { buttonRow, checkboxRow, dropdownRow, sliderRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { HUD_VISIBILITIES, KEY_OVERLAY_STYLES } from "@/settings/Settings";
import { SETTING_SLIDERS } from "@/settings/settingSliders";

export function gameplaySection(game: Game): SectionDef {
    const s = game.settings;
    const { backgroundDim, backgroundBlur } = SETTING_SLIDERS;
    const text = strings().settings.sections.gameplay;
    return {
        id: "gameplay",
        title: text.title,
        icon: "circlePlay",
        subsections: [
            {
                title: text.background,
                rows: [
                    sliderRow(backgroundDim.caption, s.backgroundDim, backgroundDim.format, { keywords: "dark" }),
                    sliderRow(backgroundBlur.caption, s.backgroundBlur, backgroundBlur.format),
                ],
            },
            {
                title: text.hitObjects,
                rows: [
                    checkboxRow("Snaking sliders in", s.snakingIn, { keywords: "slider snake" }),
                    checkboxRow("Snaking sliders out", s.snakingOut, { keywords: "slider snake" }),
                    checkboxRow("Instant fade hit circles", s.instafadeCircles, {
                        description:
                            "Hit circles and slider head, repeat and tail circles disappear the moment they are hit, with no expand-and-fade (instafade). Judgements and hit lighting still show unless turned off here.",
                        keywords: "instafade instant fade hitcircle explode animation",
                    }),
                    checkboxRow("Instant fade sliders", s.instafadeSliders, {
                        description: "The whole slider disappears the moment it ends instead of fading out.",
                        keywords: "instafade instant fade slider body animation",
                    }),
                    checkboxRow("Hit lighting", s.hitLighting, { keywords: "glow flash" }),
                    checkboxRow("Hide combo numbers", s.hideNumbers),
                    checkboxRow('Hide "Great" judgements', s.hideGreat, { keywords: "300" }),
                    checkboxRow("Hide follow points", s.hideFollowPoints, { keywords: "connecting lines" }),
                    checkboxRow("Combo bursts", s.comboBursts, {
                        description:
                            "osu!stable's combo milestone art and sounds (30x, 60x, 100x, then every 50), when your skin or the beatmap has them.",
                        keywords: "comboburst milestone pippi",
                    }),
                    checkboxRow("Kiai flashes on hit objects", s.kiaiFlash, {
                        description:
                            "kosu's default skin: lazer's default-skin flash on circles every beat of a kiai section. Imported osu! skins always flash like osu!stable.",
                        keywords: "beat pulse flash kiai",
                    }),
                ],
            },
            {
                title: text.hud,
                rows: [
                    dropdownRow(
                        "HUD visibility mode",
                        labelledValues(HUD_VISIBILITIES, {
                            always: "Always",
                            hideDuringGameplay: "Hide during gameplay",
                            never: "Never",
                        }),
                        s.hudVisibility,
                        {
                            description:
                                '"Hide during gameplay" still shows it in breaks and while paused. Shift+Tab cycles the modes in game; hold Ctrl to peek.',
                            keywords: "interface overlay show hide hud",
                        }
                    ),
                    sliderRow("HUD scale", s.hudScale, formatMultiplier, { keywords: "interface size" }),
                    buttonRow("Open skin layout editor", () => game.openSkinEditor(), {
                        icon: "brush",
                        description: `Move, resize, hide and add HUD components (beatmap info, unstable rate, live pp…). Saved per skin. ${actionLabel(game.input.bindings, "toggleSkinEditor")} from the menus.`,
                        keywords: "hud layout skin editor position move drag pp unstable rate",
                    }),
                    checkboxRow("Score", s.hudScore, { keywords: "hud counter" }),
                    checkboxRow("Accuracy", s.hudAccuracy, { keywords: "hud percent" }),
                    checkboxRow("Combo counter", s.hudCombo, { keywords: "hud" }),
                    checkboxRow("Health bar", s.hudHealthBar, { keywords: "hp hud" }),
                    checkboxRow("Show health bar even when you can't fail", s.hudHealthWhenCantFail, {
                        keywords: "hp no fail autoplay relax hud",
                    }),
                    checkboxRow("Song progress bar", s.progressBar, { keywords: "time hud" }),
                    checkboxRow("Show difficulty graph on progress bar", s.progressGraph, {
                        keywords: "density strain hud",
                    }),
                    checkboxRow("Always show gameplay leaderboard", s.gameplayLeaderboard, {
                        description:
                            "Your score against this beatmap's local scores, on the left. Tab toggles it in game.",
                        keywords: "leaderboard scores ranking hud tab",
                    }),
                    checkboxRow("Hit error meter", s.hitErrorMeter, { keywords: "timing unstable rate hud" }),
                    checkboxRow("Key overlay", s.keyOverlay, { keywords: "keys counter hud" }),
                    dropdownRow(
                        "Key overlay style",
                        labelledValues(KEY_OVERLAY_STYLES, {
                            lazer: "lazer (2 keys, keyboard + mouse combined)",
                            stable: "stable (K1 K2 M1 M2)",
                        }),
                        s.keyOverlayStyle,
                        { keywords: "keys counter mouse hud" }
                    ),
                    checkboxRow("Break overlay", s.hudBreakOverlay, { keywords: "countdown rest hud" }),
                ],
            },
            {
                title: text.general,
                rows: [
                    dropdownRow(
                        "Gameplay mechanics",
                        labelledValues(GAMEPLAY_MECHANICS, {
                            lazer: "osu!lazer",
                            stable: "osu!stable",
                        }),
                        s.gameplayMechanics,
                        {
                            description:
                                "Note lock, slider, spinner and health rules. lazer: a later note is only locked until the earlier one's time, late slider heads keep the ticks they passed, missed slider ends cost no health. stable: classic note lock, the legacy slider end and stable's spinner and HP rules. Applies from the next play.",
                            keywords:
                                "notelock note lock classic stable lazer slider spinner hp health drain mechanics rules",
                        }
                    ),
                    checkboxRow("Fullscreen when playing", s.fullscreenOnPlay),
                    sliderRow("Hold-to-confirm activation time", s.holdToConfirmMs, (v) => `${Math.round(v)} ms`, {
                        description: "How long to hold the pause button or the quick retry key before it acts.",
                        keywords: "hold pause retry delay confirm",
                    }),
                ],
            },
        ],
    };
}
