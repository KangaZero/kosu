import { type Zippable, zipSync } from "fflate";
import type { Game } from "@/app/Game";
import { Bindable, BindableNumber } from "@/core/Bindable";
import { downloadBlob } from "@/core/download";
import { formatMultiplier } from "@/core/format";
import { labelledValues } from "@/core/labelled";
import type { Disposer } from "@/core/Signal";
import { PERCENT_PER_UNIT } from "@/core/units";
import { buttonRow, checkboxRow, dropdownRow, SettingsRow, sliderRow, textBoxRow } from "@/overlays/settings/rows";
import type { SubsectionDef } from "@/overlays/settings/types";
import { WosuSkinPreview } from "@/overlays/settings/WosuSkinPreview";
import { wosuSkinFiles } from "@/skin/wosu/export";
import {
    CIRCLE_STYLES,
    CURSOR_COLOURS,
    CURSOR_STYLES,
    DEFAULT_PRESET,
    DEFAULT_WOSU_SKIN,
    FOLLOW_POINT_STYLES,
    JUDGEMENT_STYLES,
    matchPreset,
    PALETTE_IDS,
    PRESET_IDS,
    PRESETS,
    RANGES,
    SLIDER_BODY_STYLES,
    SLIDER_BORDER_COLOURS,
    TRAIL_LENGTHS,
    type WosuSkinOptions,
} from "@/skin/wosu/options";
import { Colors } from "@/ui/theme";

/** The presets, then "custom" once any option differs from all of them. */
const PRESET_CHOICES = [...PRESET_IDS, "custom"] as const;
type PresetChoice = (typeof PRESET_CHOICES)[number];

/** Deflate level (0–9) for exported skin files other than PNGs; PNGs are stored as they are, already compressed. */
const EXPORT_DEFLATE_LEVEL = 6;

/**
 * Settings → Skin → wosu! skin: the options wosu!'s generated default
 * skin is drawn from, shown while it's the selected skin. Each row edits
 * one field of the `wosuSkin` setting through its own bindable (so each
 * gets its restore-default pill); the skin redraws live.
 */
export function wosuSkinSubsection(game: Game, visible: Bindable<boolean>, owner: Disposer): SubsectionDef {
    const s = game.settings;
    const opts = s.wosuSkin;

    /** A bindable for one option, kept in sync with the setting both ways. */
    function field<K extends keyof WosuSkinOptions>(
        key: K,
        b: Bindable<WosuSkinOptions[K]> = new Bindable(DEFAULT_WOSU_SKIN[key])
    ): Bindable<WosuSkinOptions[K]> {
        b.value = opts.value[key];
        b.changed.add((v) => {
            if (opts.value[key] !== v) opts.value = { ...opts.value, [key]: v };
        });
        owner.add(opts.changed.add((o) => (b.value = o[key])));
        return b;
    }
    const number = (key: "numberSize" | "approachWidth" | "sliderBorderWidth") => {
        const r = RANGES[key];
        return field(key, new BindableNumber(DEFAULT_WOSU_SKIN[key], r.min, r.max, r.step)) as BindableNumber;
    };

    // The preset shows which one the options match ("Custom" once changed); picking one applies it
    // (keeping any custom colours typed in).
    // Defaults to the default preset, so the row's restore button applies it.
    const currentPreset = (): PresetChoice => matchPreset(opts.value) ?? "custom";
    const preset = new Bindable<PresetChoice>(DEFAULT_PRESET);
    preset.value = currentPreset();
    owner.add(opts.changed.add(() => (preset.value = currentPreset())));
    preset.changed.add((id) => {
        if (id === "custom" || matchPreset(opts.value) === id) return;
        opts.value = { ...PRESETS[id], customColours: opts.value.customColours };
    });

    const palette = field("palette");
    const customVisible = new Bindable(false);
    const syncCustom = () => (customVisible.value = visible.value && palette.value === "custom");
    palette.changed.add(syncCustom);
    visible.changed.add(syncCustom);
    syncCustom();

    const when = { visibleWhen: visible };
    const exportSkin = () => {
        try {
            const files = wosuSkinFiles(opts.value);
            const zip: Zippable = {};
            for (const [name, bytes] of Object.entries(files))
                zip[name] = [bytes, { level: name.endsWith(".png") ? 0 : EXPORT_DEFLATE_LEVEL }];
            downloadBlob(
                new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: "application/x-osu-skin" }),
                `wosu! (${matchPreset(opts.value) ?? "custom"}).osk`
            );
            game.notifications.success("Exported the wosu! skin. Its images and skin.ini work in osu! too.");
        } catch (e) {
            console.warn("wosu! skin export failed", e);
            game.notifications.error("Couldn't export the wosu! skin.");
        }
    };

    const rows: SettingsRow[] = [
        dropdownRow(
            "Preset",
            labelledValues(PRESET_CHOICES, {
                clean: "Clean (flat circles, no 300s)",
                classic: "Classic (osu!-style, everything shown)",
                neon: "Neon (glowing rings, dark sliders)",
                minimal: "Minimal (outlines, no numbers)",
                custom: "Custom",
            }),
            preset,
            {
                ...when,
                keywords: "wosu skin preset style look theme",
                description: "Sets every option below at once. Change any of them to make it your own.",
            }
        ),
        new SettingsRow(new WosuSkinPreview(game.skins), "wosu skin preview", null, when),
        dropdownRow(
            "Hit circles",
            labelledValues(CIRCLE_STYLES, {
                flat: "Flat (filled, white rim)",
                ring: "Ring (coloured ring, see-through centre)",
                outline: "Outline (white rim only)",
                glossy: "Glossy (classic shading)",
                neon: "Neon (glowing ring)",
            }),
            field("circleStyle"),
            { ...when, keywords: "wosu skin hitcircle circle style overlay" }
        ),
        dropdownRow(
            "Combo colours",
            labelledValues(PALETTE_IDS, {
                wosu: "wosu! (pink, sky, lavender, yellow)",
                classic: "osu! classic (orange, green, blue, red)",
                pastel: "Pastel",
                neon: "Neon",
                mono: "Mono (white and grey)",
                custom: "Custom",
            }),
            palette,
            {
                ...when,
                keywords: "wosu skin combo colour color palette",
                description: "Beatmap colours (below) still win when a map has its own and that option is on.",
            }
        ),
        textBoxRow("Custom combo colours", field("customColours"), {
            visibleWhen: customVisible,
            placeholder: "#ff66aa, #66ccff, #b388ff",
            maxLength: 80,
            keywords: "wosu skin combo colour color custom hex",
            description: "Up to eight hex colours, separated by commas.",
        }),
        checkboxRow("Combo numbers", field("comboNumbers"), {
            ...when,
            keywords: "wosu skin numbers digits default font",
        }),
        sliderRow("Combo number size", number("numberSize"), formatMultiplier, {
            ...when,
            keywords: "wosu skin numbers digits size",
        }),
        sliderRow("Approach circle thickness", number("approachWidth"), (v) => `${v.toFixed(1)}px`, {
            ...when,
            keywords: "wosu skin approach circle ring width thin thick",
        }),
        dropdownRow(
            "Slider body",
            labelledValues(SLIDER_BODY_STYLES, {
                combo: "Combo colour",
                dark: "Dark",
                gradient: "Gradient (osu! classic)",
                hollow: "Hollow (see-through)",
            }),
            field("sliderBody"),
            { ...when, keywords: "wosu skin slider body track transparent" }
        ),
        dropdownRow(
            "Slider border",
            labelledValues(SLIDER_BORDER_COLOURS, {
                white: "White",
                combo: "Combo colour",
                accent: "Cursor colour",
            }),
            field("sliderBorder"),
            { ...when, keywords: "wosu skin slider border edge colour color" }
        ),
        sliderRow("Slider border width", number("sliderBorderWidth"), (v) => `${Math.round(v * PERCENT_PER_UNIT)}%`, {
            ...when,
            keywords: "wosu skin slider border width thick",
        }),
        dropdownRow(
            "Follow points",
            labelledValues(FOLLOW_POINT_STYLES, {
                dots: "Dots",
                arrows: "Arrows",
                off: "Off",
            }),
            field("followPoints"),
            { ...when, keywords: "wosu skin follow points connecting lines" }
        ),
        dropdownRow(
            "Judgements",
            labelledValues(JUDGEMENT_STYLES, {
                numbers: "Numbers (100, 50, ✕)",
                words: "Words (GREAT, OK, MEH, MISS)",
                minimal: "Minimal (small dots, ✕ for misses)",
            }),
            field("judgements"),
            { ...when, keywords: "wosu skin judgements hit100 hit50 miss text" }
        ),
        checkboxRow("Show 300s", field("show300"), { ...when, keywords: "wosu skin 300 great judgement hide" }),
        checkboxRow("Hit lighting", field("hitLighting"), { ...when, keywords: "wosu skin lighting glow flash" }),
        dropdownRow(
            "Cursor",
            labelledValues(CURSOR_STYLES, {
                dot: "Dot",
                ring: "Ring",
                classic: "Classic (glowing)",
            }),
            field("cursorStyle"),
            { ...when, keywords: "wosu skin cursor style" }
        ),
        dropdownRow<number>(
            "Cursor colour",
            CURSOR_COLOURS.map((c) => ({ value: c.value, label: c.label })),
            field("cursorColour"),
            {
                ...when,
                keywords: "wosu skin cursor colour color accent health bar",
                description: "Also the health bar's colour.",
            }
        ),
        dropdownRow(
            "Cursor trail",
            labelledValues(TRAIL_LENGTHS, {
                short: "Short",
                long: "Long",
                off: "Off",
            }),
            field("trail"),
            { ...when, keywords: "wosu skin cursor trail length" }
        ),
        buttonRow("Export wosu! skin", exportSkin, {
            ...when,
            icon: "download",
            color: Colors.blueDark,
            keywords: "wosu skin export osk download",
            description: "Download the skin as it looks now as an .osk, to play it in osu! or edit it.",
        }),
    ];
    return { title: "wosu! skin", rows };
}
