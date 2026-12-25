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
    return {
        id: "audio",
        title: text.title,
        icon: "volumeHigh",
        subsections: [
            {
                title: text.volume,
                rows: [
                    sliderRow("Master", s.masterVolume, formatPercent, { keywords: "volume" }),
                    sliderRow("Music", s.musicVolume, formatPercent, { keywords: "volume song" }),
                    sliderRow("Effects", s.effectsVolume, formatPercent, { keywords: "volume hitsounds sfx" }),
                ],
            },
            {
                title: text.offset,
                rows: [
                    sliderRow(audioOffset.caption, s.audioOffset, audioOffset.format, {
                        description:
                            "Positive values delay hit timing (hit objects appear later). 0 ms suits most setups; if every map feels early, increase it; if late, decrease it. The music's own sounds (slider ticks and ends) stay on the music.",
                        keywords: "latency sync delay",
                    }),
                ],
            },
            {
                title: text.sounds,
                rows: [
                    checkboxRow("Interface sounds", s.uiSounds, { keywords: "ui click hover" }),
                    checkboxRow("Menu music", s.menuMusic, { keywords: "background song" }),
                    checkboxRow("Beatmap hitsounds", s.beatmapHitsounds, { keywords: "whistle clap finish" }),
                ],
            },
        ],
    };
}
