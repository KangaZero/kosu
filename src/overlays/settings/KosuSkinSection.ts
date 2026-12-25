import { type Zippable, zipSync } from "fflate";
import type { Game } from "@/app/Game";
import { Bindable, BindableNumber } from "@/core/Bindable";
import { downloadBlob } from "@/core/download";
import { formatMultiplier } from "@/core/format";
import { labelledValues } from "@/core/labelled";
import type { Disposer } from "@/core/Signal";
import { PERCENT_PER_UNIT } from "@/core/units";
import { strings } from "@/localisation";
import { KosuSkinPreview } from "@/overlays/settings/KosuSkinPreview";
import { buttonRow, checkboxRow, dropdownRow, SettingsRow, sliderRow, textBoxRow } from "@/overlays/settings/rows";
import type { SubsectionDef } from "@/overlays/settings/types";
import { kosuSkinFiles } from "@/skin/kosu/export";
import {
    CIRCLE_STYLES,
    CURSOR_COLOURS,
    CURSOR_STYLES,
    DEFAULT_KOSU_SKIN,
    DEFAULT_PRESET,
    FOLLOW_POINT_STYLES,
    JUDGEMENT_STYLES,
    type KosuSkinOptions,
    matchPreset,
    PALETTE_IDS,
    PRESET_IDS,
    PRESETS,
    RANGES,
    SLIDER_BODY_STYLES,
    SLIDER_BORDER_COLOURS,
    TRAIL_LENGTHS,
} from "@/skin/kosu/options";
import { KangaColors } from "@/ui/theme";

/** The presets, then "custom" once any option differs from all of them. */
const PRESET_CHOICES = [...PRESET_IDS, "custom"] as const;
type PresetChoice = (typeof PRESET_CHOICES)[number];

/** Deflate level (0–9) for exported skin files other than PNGs; PNGs are stored as they are, already compressed. */
const EXPORT_DEFLATE_LEVEL = 6;

/**
 * Settings → Skin → kosu skin: the options kosu's generated default
 * skin is drawn from, shown while it's the selected skin. Each row edits
 * one field of the `kosuSkin` setting through its own bindable (so each
 * gets its restore-default pill); the skin redraws live.
 */
export function kosuSkinSubsection(game: Game, visible: Bindable<boolean>, owner: Disposer): SubsectionDef {
    const s = game.settings;
    const opts = s.kosuSkin;
    const labels = strings().settings.kosuSkin;

    /** A bindable for one option, kept in sync with the setting both ways. */
    function field<K extends keyof KosuSkinOptions>(
        key: K,
        b: Bindable<KosuSkinOptions[K]> = new Bindable(DEFAULT_KOSU_SKIN[key])
    ): Bindable<KosuSkinOptions[K]> {
        b.value = opts.value[key];
        b.changed.add((v) => {
            if (opts.value[key] !== v) opts.value = { ...opts.value, [key]: v };
        });
        owner.add(opts.changed.add((o) => (b.value = o[key])));
        return b;
    }
    const number = (key: "numberSize" | "approachWidth" | "sliderBorderWidth") => {
        const r = RANGES[key];
        return field(key, new BindableNumber(DEFAULT_KOSU_SKIN[key], r.min, r.max, r.step)) as BindableNumber;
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
            const files = kosuSkinFiles(opts.value);
            const zip: Zippable = {};
            for (const [name, bytes] of Object.entries(files))
                zip[name] = [bytes, { level: name.endsWith(".png") ? 0 : EXPORT_DEFLATE_LEVEL }];
            downloadBlob(
                new Blob([zipSync(zip) as Uint8Array<ArrayBuffer>], { type: "application/x-osu-skin" }),
                `kosu (${matchPreset(opts.value) ?? "custom"}).osk`
            );
            game.notifications.success(labels.export.done);
        } catch (e) {
            console.warn("kosu skin export failed", e);
            game.notifications.error(labels.export.failed);
        }
    };

    const rows: SettingsRow[] = [
        dropdownRow(labels.preset.caption, labelledValues(PRESET_CHOICES, labels.preset.options), preset, {
            ...when,
            keywords: "kosu skin preset style look theme",
            description: labels.preset.description,
        }),
        new SettingsRow(new KosuSkinPreview(game.skins), "kosu skin preview", null, when),
        dropdownRow(
            labels.circles.caption,
            labelledValues(CIRCLE_STYLES, labels.circles.options),
            field("circleStyle"),
            { ...when, keywords: "kosu skin hitcircle circle style overlay" }
        ),
        dropdownRow(labels.palette.caption, labelledValues(PALETTE_IDS, labels.palette.options), palette, {
            ...when,
            keywords: "kosu skin combo colour color palette",
            description: labels.palette.description,
        }),
        textBoxRow(labels.customColours.caption, field("customColours"), {
            visibleWhen: customVisible,
            placeholder: "#ff66aa, #66ccff, #b388ff",
            maxLength: 80,
            keywords: "kosu skin combo colour color custom hex",
            description: labels.customColours.description,
        }),
        checkboxRow(labels.comboNumbers, field("comboNumbers"), {
            ...when,
            keywords: "kosu skin numbers digits default font",
        }),
        sliderRow(labels.numberSize, number("numberSize"), formatMultiplier, {
            ...when,
            keywords: "kosu skin numbers digits size",
        }),
        sliderRow(labels.approachWidth, number("approachWidth"), (width) => `${width.toFixed(1)}px`, {
            ...when,
            keywords: "kosu skin approach circle ring width thin thick",
        }),
        dropdownRow(
            labels.sliderBody.caption,
            labelledValues(SLIDER_BODY_STYLES, labels.sliderBody.options),
            field("sliderBody"),
            { ...when, keywords: "kosu skin slider body track transparent" }
        ),
        dropdownRow(
            labels.sliderBorder.caption,
            labelledValues(SLIDER_BORDER_COLOURS, labels.sliderBorder.options),
            field("sliderBorder"),
            { ...when, keywords: "kosu skin slider border edge colour color" }
        ),
        sliderRow(
            labels.sliderBorderWidth,
            number("sliderBorderWidth"),
            (fraction) => `${Math.round(fraction * PERCENT_PER_UNIT)}%`,
            {
                ...when,
                keywords: "kosu skin slider border width thick",
            }
        ),
        dropdownRow(
            labels.followPoints.caption,
            labelledValues(FOLLOW_POINT_STYLES, labels.followPoints.options),
            field("followPoints"),
            { ...when, keywords: "kosu skin follow points connecting lines" }
        ),
        dropdownRow(
            labels.judgements.caption,
            labelledValues(JUDGEMENT_STYLES, labels.judgements.options),
            field("judgements"),
            { ...when, keywords: "kosu skin judgements hit100 hit50 miss text" }
        ),
        checkboxRow(labels.show300, field("show300"), { ...when, keywords: "kosu skin 300 great judgement hide" }),
        checkboxRow(labels.hitLighting, field("hitLighting"), { ...when, keywords: "kosu skin lighting glow flash" }),
        dropdownRow(labels.cursor.caption, labelledValues(CURSOR_STYLES, labels.cursor.options), field("cursorStyle"), {
            ...when,
            keywords: "kosu skin cursor style",
        }),
        dropdownRow<number>(
            labels.cursorColour.caption,
            CURSOR_COLOURS.map((colour) => ({ value: colour.value, label: labels.cursorColour.colours[colour.name] })),
            field("cursorColour"),
            {
                ...when,
                keywords: "kosu skin cursor colour color accent health bar",
                description: labels.cursorColour.description,
            }
        ),
        dropdownRow(labels.trail.caption, labelledValues(TRAIL_LENGTHS, labels.trail.options), field("trail"), {
            ...when,
            keywords: "kosu skin cursor trail length",
        }),
        buttonRow(labels.export.caption, exportSkin, {
            ...when,
            icon: "download",
            color: KangaColors.strokeFrom,
            keywords: "kosu skin export osk download",
            description: labels.export.description,
        }),
    ];
    return { title: strings().settings.sections.skin.kosuSkin, rows };
}
