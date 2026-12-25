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
    const labels = strings().settings.gameplay;
    return {
        id: "gameplay",
        title: text.title,
        icon: "circlePlay",
        subsections: [
            {
                title: text.background,
                rows: [
                    sliderRow(backgroundDim.caption(), s.backgroundDim, backgroundDim.format, { keywords: "dark" }),
                    sliderRow(backgroundBlur.caption(), s.backgroundBlur, backgroundBlur.format),
                ],
            },
            {
                title: text.hitObjects,
                rows: [
                    checkboxRow(labels.snakingIn, s.snakingIn, { keywords: "slider snake" }),
                    checkboxRow(labels.snakingOut, s.snakingOut, { keywords: "slider snake" }),
                    checkboxRow(labels.instafadeCircles.caption, s.instafadeCircles, {
                        description: labels.instafadeCircles.description,
                        keywords: "instafade instant fade hitcircle explode animation",
                    }),
                    checkboxRow(labels.instafadeSliders.caption, s.instafadeSliders, {
                        description: labels.instafadeSliders.description,
                        keywords: "instafade instant fade slider body animation",
                    }),
                    checkboxRow(labels.hitLighting, s.hitLighting, { keywords: "glow flash" }),
                    checkboxRow(labels.hideNumbers, s.hideNumbers),
                    checkboxRow(labels.hideGreat, s.hideGreat, { keywords: "300" }),
                    checkboxRow(labels.hideFollowPoints, s.hideFollowPoints, { keywords: "connecting lines" }),
                    checkboxRow(labels.comboBursts.caption, s.comboBursts, {
                        description: labels.comboBursts.description,
                        keywords: "comboburst milestone pippi",
                    }),
                    checkboxRow(labels.kiaiFlash.caption, s.kiaiFlash, {
                        description: labels.kiaiFlash.description,
                        keywords: "beat pulse flash kiai",
                    }),
                ],
            },
            {
                title: text.hud,
                rows: [
                    dropdownRow(
                        labels.hudVisibility.caption,
                        labelledValues(HUD_VISIBILITIES, labels.hudVisibility.options),
                        s.hudVisibility,
                        {
                            description: labels.hudVisibility.description,
                            keywords: "interface overlay show hide hud",
                        }
                    ),
                    sliderRow(labels.hudScale, s.hudScale, formatMultiplier, { keywords: "interface size" }),
                    buttonRow(labels.skinEditor.caption, () => game.openSkinEditor(), {
                        icon: "brush",
                        description: labels.skinEditor.description(
                            actionLabel(game.input.bindings, "toggleSkinEditor")
                        ),
                        keywords: "hud layout skin editor position move drag pp unstable rate",
                    }),
                    checkboxRow(labels.hudScore, s.hudScore, { keywords: "hud counter" }),
                    checkboxRow(labels.hudAccuracy, s.hudAccuracy, { keywords: "hud percent" }),
                    checkboxRow(labels.hudCombo, s.hudCombo, { keywords: "hud" }),
                    checkboxRow(labels.hudHealthBar, s.hudHealthBar, { keywords: "hp hud" }),
                    checkboxRow(labels.hudHealthWhenCantFail, s.hudHealthWhenCantFail, {
                        keywords: "hp no fail autoplay relax hud",
                    }),
                    checkboxRow(labels.progressBar, s.progressBar, { keywords: "time hud" }),
                    checkboxRow(labels.progressGraph, s.progressGraph, {
                        keywords: "density strain hud",
                    }),
                    checkboxRow(labels.gameplayLeaderboard.caption, s.gameplayLeaderboard, {
                        description: labels.gameplayLeaderboard.description,
                        keywords: "leaderboard scores ranking hud tab",
                    }),
                    checkboxRow(labels.hitErrorMeter, s.hitErrorMeter, { keywords: "timing unstable rate hud" }),
                    checkboxRow(labels.keyOverlay, s.keyOverlay, { keywords: "keys counter hud" }),
                    dropdownRow(
                        labels.keyOverlayStyle.caption,
                        labelledValues(KEY_OVERLAY_STYLES, labels.keyOverlayStyle.options),
                        s.keyOverlayStyle,
                        { keywords: "keys counter mouse hud" }
                    ),
                    checkboxRow(labels.breakOverlay, s.hudBreakOverlay, { keywords: "countdown rest hud" }),
                ],
            },
            {
                title: text.general,
                rows: [
                    dropdownRow(
                        labels.mechanics.caption,
                        labelledValues(GAMEPLAY_MECHANICS, {
                            lazer: "osu!lazer",
                            stable: "osu!stable",
                        }),
                        s.gameplayMechanics,
                        {
                            description: labels.mechanics.description,
                            keywords:
                                "notelock note lock classic stable lazer slider spinner hp health drain mechanics rules",
                        }
                    ),
                    checkboxRow(labels.fullscreenOnPlay, s.fullscreenOnPlay),
                    sliderRow(
                        labels.holdToConfirm.caption,
                        s.holdToConfirmMs,
                        (milliseconds) => `${Math.round(milliseconds)} ms`,
                        {
                            description: labels.holdToConfirm.description,
                            keywords: "hold pause retry delay confirm",
                        }
                    ),
                ],
            },
        ],
    };
}
