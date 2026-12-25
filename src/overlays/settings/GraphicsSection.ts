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
    const kind = game.app.rendererKind === "webgpu" ? "WebGPU" : "WebGL";
    const fallback = game.app.fellBackFrom === "webgpu" ? " (WebGPU was requested but is unavailable here)" : "";
    const latency = game.app.lowLatency
        ? ", low latency"
        : game.app.lowLatencyUnsupported
          ? "; this browser can't do low latency mode"
          : "";
    const text = strings().settings.sections.graphics;
    return {
        id: "graphics",
        title: text.title,
        icon: "desktop",
        subsections: [
            {
                title: text.renderer,
                rows: [
                    dropdownRow(
                        "Renderer",
                        labelledValues(RENDERER_PREFERENCES, {
                            auto: "Automatic (WebGPU, else WebGL)",
                            webgl: "WebGL",
                            webgpu: "WebGPU",
                        }),
                        s.renderer,
                        { keywords: "webgpu webgl gpu", description: "Requires a restart." }
                    ),
                    textRow(`Currently rendering with ${kind}${fallback}${latency}.`, {
                        color: KangaColors.muted,
                        size: 12,
                    }).row,
                    noticeRow(
                        "Some graphics changes take effect after a restart.",
                        KangaStatusColors.warning,
                        "warning",
                        {
                            visibleWhen: s.restartRequired,
                            action: { text: "Restart now", onClick: () => game.restart() },
                            keywords: "restart reload",
                        }
                    ),
                    dropdownRow("Frame limiter", frameLimitOptions(), s.frameLimit, {
                        keywords: "fps framerate vsync unlimited uncapped",
                        description:
                            "Browsers show one frame per display refresh, so limits above your refresh rate only take effect " +
                            "with low latency mode (during gameplay), where the browser supports it. For truly unlimited frame rates, " +
                            "quit Chrome or Edge and start it with --disable-frame-rate-limit --disable-gpu-vsync, then pick VSync or " +
                            "Unlimited (expect tearing and more power use).",
                    }),
                    checkboxRow("Low latency mode", s.lowLatency, {
                        keywords: "latency input lag desynchronized tearing vsync",
                        description:
                            "Draws straight to the screen instead of through the browser's compositor, which can save a frame " +
                            "of input lag and lets the frame limiter go above your refresh rate. May show screen tearing. Chrome and " +
                            "Edge on Windows, ChromeOS and Android; other browsers ignore it. Uses WebGL. Requires a restart.",
                    }),
                    checkboxRow("Uncapped frame rate in menus", s.uncappedInMenus, {
                        keywords: "fps framerate power battery",
                        description:
                            "Off: the frame limiter only goes above your refresh rate during gameplay, saving power in menus.",
                    }),
                    checkboxRow("Show FPS counter", s.showFps, { keywords: "framerate frame time" }),
                    checkboxRow("Anti-aliasing (MSAA)", s.antialias, {
                        keywords: "msaa smooth edges",
                        description: "Smooths shape edges. Requires a restart.",
                    }),
                ],
            },
            {
                title: text.layout,
                rows: [
                    sliderRow("Render resolution", s.resolutionScale, formatPercent, {
                        description: "Lower values improve performance on slow devices.",
                    }),
                    sliderRow("UI scale", s.uiScale, formatMultiplier, { keywords: "size interface" }),
                    checkboxRow("Background parallax", s.parallax, { keywords: "parallax motion" }),
                    checkboxRow("Animated tab icon", s.animatedTabIcon, {
                        keywords: "favicon tab icon pulse beat motion",
                        description:
                            "While music plays, the browser tab's icon pulses on every bar. It stays still during gameplay, when muted, and with reduced motion.",
                    }),
                    dropdownRow(
                        "Reduce motion",
                        labelledValues(REDUCE_MOTION_MODES, {
                            auto: "Follow system setting",
                            on: "On",
                            off: "Off",
                        }),
                        s.reduceMotion,
                        {
                            keywords: "motion animation accessibility vestibular reduced",
                            description:
                                "Stills the menus' moving decoration: drifting triangles, the logo's beat pulse and bounce, " +
                                "and background parallax. Gameplay animations are unchanged.",
                        }
                    ),
                ],
            },
        ],
    };
}
