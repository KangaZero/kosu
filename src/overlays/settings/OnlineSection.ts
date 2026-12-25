import type { Game } from "@/app/Game";
import { strings } from "@/localisation";
import { browseProviders, downloadProviders, type ProviderId } from "@/online/providers";
import { buttonRow, dropdownRow, textRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { KangaColors } from "@/ui/theme";

export function onlineSection(game: Game): SectionDef {
    const s = game.settings;
    const items = (list: { id: ProviderId; name: string }[]) => list.map((p) => ({ value: p.id, label: p.name }));
    const text = strings().settings.sections.online;
    return {
        id: "online",
        title: text.title,
        icon: "globe",
        subsections: [
            {
                title: text.beatmapMirrors,
                rows: [
                    dropdownRow("Browse beatmaps with", items(browseProviders()), s.browseProvider, {
                        keywords: "provider sayobot mino search listing",
                    }),
                    dropdownRow("Download beatmaps with", items(downloadProviders()), s.downloadProvider, {
                        keywords: "provider mino nerinyan mirror",
                    }),
                    textRow("Covers and audio previews always come from SayoBot.", {
                        color: KangaColors.muted,
                        size: 12,
                    }).row,
                ],
            },
            {
                title: text.profile,
                rows: [
                    buttonRow("Edit profile", () => game.openProfile("edit"), {
                        icon: "user",
                        color: "brand",
                        keywords: "player name username nickname avatar picture banner cover",
                    }),
                ],
            },
        ],
    };
}
