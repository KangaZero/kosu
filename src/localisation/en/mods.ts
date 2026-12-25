import type { ModAcronym, ModCategory } from "@/gameplay/mods";

/**
 * Mod descriptions and setting captions, word for word from osu!lazer's
 * mod classes (OsuModEasy, ModDoubleTime, OsuModFlashlight…). Mod names
 * stay in `@/gameplay/mods`: lazer keeps them in English in every language.
 */
export const mods = {
    descriptions: {
        EZ: "Larger circles, more forgiving HP drain, less accuracy required, and extra lives!",
        NF: "You can't fail, no matter what.",
        HT: "Less zoom...",
        DC: "Whoaaaaa...",
        HR: "Everything just got a bit harder...",
        SD: "Miss and fail.",
        PF: "SS or quit.",
        DT: "Zoooooooooom...",
        NC: "Uguuuuuuuu...",
        HD: "Play with no approach circles and fading circles/sliders.",
        FL: "Restricted view area.",
        DA: "Override a beatmap's difficulty settings.",
        RX: "You don't need to click. Give your clicking/tapping fingers a break from the heat of things.",
        AP: "Automatic cursor movement - just follow the rhythm.",
        SO: "Spinners will be automatically completed.",
        AT: "Watch a perfect automated play through the song.",
    } satisfies Record<ModAcronym, string>,
    /** lazer's [SettingSource] label and description of each mod setting. */
    settings: {
        speedIncrease: { caption: "Speed increase", description: "The actual increase to apply" },
        speedDecrease: { caption: "Speed decrease", description: "The actual decrease to apply" },
        adjustPitch: { caption: "Adjust pitch", description: "Should pitch be adjusted with speed" },
        restart: { caption: "Restart on fail", description: "Automatically restarts when failed." },
        retries: { caption: "Extra Lives", description: "Number of extra lives" },
        onlyFadeApproachCircles: {
            caption: "Only fade approach circles",
            description: "The main object body will not fade when enabled.",
        },
        cs: { caption: "Circle Size", description: "Override a beatmap's set CS." },
        hp: { caption: "HP Drain", description: "Override a beatmap's set HP." },
        od: { caption: "Accuracy", description: "Override a beatmap's set OD." },
        ar: { caption: "Approach Rate", description: "Override a beatmap's set AR." },
        extendedLimits: { caption: "Extended Limits", description: "Adjust difficulty beyond sane limits." },
        sizeMultiplier: {
            caption: "Flashlight size",
            description: "Multiplier applied to the default flashlight size.",
        },
        comboBasedSize: {
            caption: "Change size based on combo",
            description: "Decrease the flashlight size as combo increases.",
        },
        followDelay: { caption: "Follow delay", description: "Milliseconds until the flashlight reaches the cursor" },
    },
    /** A toggle setting's value, as the customisation panel reads it. */
    toggle: { on: "On", off: "Off" },
    /** lazer's ModSelectOverlay. */
    select: {
        title: "Mod Select",
        description:
            "Mods provide different ways to enjoy gameplay. Some have an effect on the score you can achieve. Others are just for fun.",
        deselectAll: "Deselect All",
        scoreMultiplier: "Score Multiplier",
        /** A mod's tooltip while a selected mod rules it out. */
        incompatible: (description: string, names: readonly string[]) =>
            `${description}\nIncompatible with ${names.join(", ")}`,
    },
    /** lazer's ModColumn headers, by ModType. */
    categories: {
        reduction: "Difficulty Reduction",
        increase: "Difficulty Increase",
        conversion: "Conversion",
        automation: "Automation",
    } satisfies Record<ModCategory, string>,
    customisation: {
        title: "Customise",
        disabled: "No mod selected which can be customised.",
    },
} as const;
