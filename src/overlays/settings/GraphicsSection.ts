import { frameLimitOptions } from "@/app/frameLimit";
import type { Game } from "@/app/Game";
import { formatMultiplier, formatPercent } from "@/core/format";
import { labelledValues } from "@/core/labelled";
import { strings } from "@/localisation";
import { checkboxRow, dropdownRow, noticeRow, sliderRow, textRow } from "@/overlays/settings/rows";
import type { SectionDef } from "@/overlays/settings/types";
import { REDUCE_MOTION_MODES, RENDERER_PREFERENCES } from "@/settings/Settings";
import { KangaColors, KangaStatusColors } from "@/ui/theme";

export function graphicsSection(game: Game): SectionDef {
    const s = game.settings;
    const text = strings().settings.sections.graphics;
    const labels = strings().settings.graphics;
    const status = labels.status({
        renderer: game.app.rendererKind === "webgpu" ? "WebGPU" : "WebGL",
        fellBack: game.app.fellBackFrom === "webgpu",
        lowLatency: game.app.lowLatency ? "on" : game.app.lowLatencyUnsupported ? "unsupported" : "off",
    });
    return {
        id: "graphics",
        title: text.title,
        icon: "desktop",
        subsections: [
            {
                title: text.renderer,
                rows: [
                    dropdownRow(
                        labels.renderer.caption,
                        labelledValues(RENDERER_PREFERENCES, {
                            auto: labels.renderer.auto,
                            webgl: "WebGL",
                            webgpu: "WebGPU",
                        }),
                        s.renderer,
                        { keywords: "webgpu webgl gpu", description: labels.renderer.description }
                    ),
                    textRow(status, {
                        color: KangaColors.muted,
                        size: 12,
                    }).row,
                    noticeRow(labels.restartNotice, KangaStatusColors.warning, "warning", {
                        visibleWhen: s.restartRequired,
                        action: { text: labels.restartNow, onClick: () => game.restart() },
                        keywords: "restart reload",
                    }),
                    dropdownRow(labels.frameLimiter.caption, frameLimitOptions(), s.frameLimit, {
                        keywords: "fps framerate vsync unlimited uncapped",
                        description: labels.frameLimiter.description,
                    }),
                    checkboxRow(labels.lowLatency.caption, s.lowLatency, {
                        keywords: "latency input lag desynchronized tearing vsync",
                        description: labels.lowLatency.description,
                    }),
                    checkboxRow(labels.uncappedInMenus.caption, s.uncappedInMenus, {
                        keywords: "fps framerate power battery",
                        description: labels.uncappedInMenus.description,
                    }),
                    checkboxRow(labels.showFps, s.showFps, { keywords: "framerate frame time" }),
                    checkboxRow(labels.antialias.caption, s.antialias, {
                        keywords: "msaa smooth edges",
                        description: labels.antialias.description,
                    }),
                ],
            },
            {
                title: text.layout,
                rows: [
                    sliderRow(labels.resolution.caption, s.resolutionScale, formatPercent, {
                        description: labels.resolution.description,
                    }),
                    sliderRow(labels.uiScale, s.uiScale, formatMultiplier, { keywords: "size interface" }),
                    checkboxRow(labels.parallax, s.parallax, { keywords: "parallax motion" }),
                    checkboxRow(labels.animatedTabIcon.caption, s.animatedTabIcon, {
                        keywords: "favicon tab icon pulse beat motion",
                        description: labels.animatedTabIcon.description,
                    }),
                    dropdownRow(
                        labels.reduceMotion.caption,
                        labelledValues(REDUCE_MOTION_MODES, labels.reduceMotion.options),
                        s.reduceMotion,
                        {
                            keywords: "motion animation accessibility vestibular reduced",
                            description: labels.reduceMotion.description,
                        }
                    ),
                ],
            },
        ],
    };
}
