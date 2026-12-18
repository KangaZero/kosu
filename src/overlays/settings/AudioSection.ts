import type { Game } from "@/app/Game";
import { formatOffsetMs, formatPercent } from "@/core/format";
import { checkboxRow, sliderRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";

export function audioSection(game: Game): SectionDef {
    const s = game.settings;
    return {
        id: "audio",
        title: "Audio",
        icon: "volumeHigh",
        subsections: [
            {
                title: "Volume",
                rows: [
                    sliderRow("Master", s.masterVolume, formatPercent, { keywords: "volume" }),
                    sliderRow("Music", s.musicVolume, formatPercent, { keywords: "volume song" }),
                    sliderRow("Effects", s.effectsVolume, formatPercent, { keywords: "volume hitsounds sfx" }),
                ],
            },
            {
                title: "Offset",
                rows: [
                    sliderRow("Audio offset", s.audioOffset, formatOffsetMs, {
                        description:
                            "Positive values delay hit timing (hit objects appear later). 0 ms suits most setups; if every map feels early, increase it; if late, decrease it. The music's own sounds (slider ticks and ends) stay on the music.",
                        keywords: "latency sync delay",
                    }),
                ],
            },
            {
                title: "Sounds",
                rows: [
                    checkboxRow("Interface sounds", s.uiSounds, { keywords: "ui click hover" }),
                    checkboxRow("Menu music", s.menuMusic, { keywords: "background song" }),
                    checkboxRow("Beatmap hitsounds", s.beatmapHitsounds, { keywords: "whistle clap finish" }),
                ],
            },
        ],
    };
}
