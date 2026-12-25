import type { Game } from "@/app/Game";
import { labelledValues } from "@/core/labelled";
import type { Disposer } from "@/core/Signal";
import { strings } from "@/localisation";
import { actionBindingSubsections } from "@/overlays/settings/ActionBindings";
import { checkboxRow, dropdownRow, keyBindRow, sliderRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { CONFINE_MOUSE_MODES } from "@/settings/Settings";
import type { Slider } from "@/ui/Slider";
import type { UIComponent } from "@/ui/UIComponent";

/** Alpha (0–1) of the raw input row while High precision mouse is off. */
const DISABLED_ROW_ALPHA = 0.5;

/** lazer's `{v:0.##}x`. */
const sensitivity = (v: number): string => `${Number(v.toFixed(2))}x`;

export function inputSection(game: Game, owner: Disposer): SectionDef {
    const s = game.settings;
    const labels = strings().settings.input;
    const sensitivityRow = sliderRow(labels.sensitivity.caption, s.cursorSensitivity, sensitivity, {
        keywords: "speed velocity mouse raw",
        description: labels.sensitivity.description,
    });
    const rawRow = checkboxRow(labels.rawInput.caption, s.rawInput, {
        keywords: "acceleration unadjusted enhance pointer precision",
        description: labels.rawInput.description,
    });
    // lazer disables sensitivity unless high precision (relative) mode is on.
    owner.add(
        s.highPrecisionMouse.bind((on) => {
            (sensitivityRow.control as Slider).enabled = on;
            const raw = rawRow.control as UIComponent;
            raw.enabled = on;
            raw.alpha = on ? 1 : DISABLED_ROW_ALPHA;
        }, true)
    );
    const text = strings().settings.sections.input;
    return {
        id: "input",
        title: text.title,
        icon: "keyboard",
        subsections: [
            {
                title: text.keyboard,
                rows: [
                    keyBindRow(labels.leftButton, s.keyLeft, { keywords: "k1 z" }),
                    keyBindRow(labels.rightButton, s.keyRight, { keywords: "k2 x" }),
                    keyBindRow(labels.smoke, s.keySmoke, { keywords: "smoke c draw" }),
                ],
            },
            {
                title: text.mouse,
                rows: [
                    checkboxRow(labels.highPrecision.caption, s.highPrecisionMouse, {
                        keywords: "raw input relative cursor sensitivity speed velocity pointer lock",
                        description: labels.highPrecision.description,
                        tooltip: labels.highPrecision.tooltip,
                    }),
                    rawRow,
                    sensitivityRow,
                    dropdownRow(
                        labels.confineMouse.caption,
                        labelledValues(CONFINE_MOUSE_MODES, labels.confineMouse.options),
                        s.confineMouse,
                        {
                            keywords: "pointer lock capture monitor",
                            description: labels.confineMouse.description,
                        }
                    ),
                    checkboxRow(labels.mouseButtons.caption, s.mouseButtons, {
                        keywords: "click m1 m2",
                        description: labels.mouseButtons.description,
                    }),
                    checkboxRow(labels.wheelVolume, s.wheelVolumeInGameplay, {
                        keywords: "scroll",
                    }),
                ],
            },
            // lazer's global action bindings (song select, in game, replay…), each rebindable.
            ...actionBindingSubsections(game),
        ],
    };
}
