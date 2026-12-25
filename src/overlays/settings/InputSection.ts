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
    const sensitivityRow = sliderRow("Cursor sensitivity", s.cursorSensitivity, sensitivity, {
        keywords: "speed velocity mouse raw",
        description:
            "Applies everywhere, menus included, while High precision mouse is on (a browser can only scale the cursor while it holds the pointer). With raw input, 1x moves the cursor like your system cursor with acceleration off (osu!'s raw input); without it, your system's speed and acceleration times this.",
    });
    const rawRow = checkboxRow("Raw input", s.rawInput, {
        keywords: "acceleration unadjusted enhance pointer precision",
        description:
            "Ignore your operating system's mouse acceleration, like osu!. Fast flicks then travel exactly as far as slow ones, so with macOS's strong default acceleration the cursor can feel slower until you raise the sensitivity. Turn off to keep your system's acceleration (scaled by the sensitivity).",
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
                    keyBindRow("Left button", s.keyLeft, { keywords: "k1 z" }),
                    keyBindRow("Right button", s.keyRight, { keywords: "k2 x" }),
                    keyBindRow("Smoke", s.keySmoke, { keywords: "smoke c draw" }),
                ],
            },
            {
                title: text.mouse,
                rows: [
                    checkboxRow("High precision mouse", s.highPrecisionMouse, {
                        keywords: "raw input relative cursor sensitivity speed velocity pointer lock",
                        description:
                            "Takes the pointer so Cursor sensitivity (and Raw input) apply. The game takes the pointer on your next click, in menus too, and draws its own cursor. Esc frees it (and pauses gameplay); click to take it back. Tablets and touch keep absolute positioning.",
                        tooltip:
                            "Uses the browser's pointer lock, like lazer's relative mouse mode. In fullscreen, hold Esc to leave.",
                    }),
                    rawRow,
                    sensitivityRow,
                    dropdownRow(
                        "Confine mouse cursor to window",
                        labelledValues(CONFINE_MOUSE_MODES, {
                            never: "Never",
                            duringGameplay: "During Gameplay",
                            always: "Always",
                        }),
                        s.confineMouse,
                        {
                            keywords: "pointer lock capture monitor",
                            description:
                                "Keeps the cursor inside the game (pointer lock), moving exactly like your system cursor. High precision mouse always confines it.",
                        }
                    ),
                    checkboxRow("Mouse buttons in gameplay", s.mouseButtons, {
                        keywords: "click m1 m2",
                        description: "Turn off to only hit with the keyboard.",
                    }),
                    checkboxRow("Mouse wheel changes volume in gameplay", s.wheelVolumeInGameplay, {
                        keywords: "scroll",
                    }),
                ],
            },
            // lazer's global action bindings (song select, in game, replay…), each rebindable.
            ...actionBindingSubsections(game),
        ],
    };
}
