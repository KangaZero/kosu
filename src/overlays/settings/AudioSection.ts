import type { Game } from "@/app/Game";
import { formatPercent } from "@/core/format";
import { strings } from "@/localisation";
import { checkboxRow, sliderRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { SETTING_SLIDERS } from "@/settings/settingSliders";

export function audioSection(game: Game): SectionDef {
    const s = game.settings;
    const { audioOffset } = SETTING_SLIDERS;
    const text = strings().settings.sections.audio;
    const labels = strings().settings.audio;
    return {
        id: "audio",
        title: text.title,
        icon: "volumeHigh",
        subsections: [
            {
                title: text.volume,
                rows: [
                    sliderRow(labels.master, s.masterVolume, formatPercent, { keywords: "volume" }),
                    sliderRow(labels.music, s.musicVolume, formatPercent, { keywords: "volume song" }),
                    sliderRow(labels.effects, s.effectsVolume, formatPercent, { keywords: "volume hitsounds sfx" }),
                ],
            },
            {
                title: text.offset,
                rows: [
                    sliderRow(audioOffset.caption(), s.audioOffset, audioOffset.format, {
                        description: labels.offsetDescription,
                        keywords: "latency sync delay",
                    }),
                ],
            },
            {
                title: text.sounds,
                rows: [
                    checkboxRow(labels.uiSounds, s.uiSounds, { keywords: "ui click hover" }),
                    checkboxRow(labels.menuMusic, s.menuMusic, { keywords: "background song" }),
                    checkboxRow(labels.beatmapHitsounds, s.beatmapHitsounds, { keywords: "whistle clap finish" }),
                ],
            },
        ],
    };
}
