/**
 * English, kosu's source language: its shape is the key surface every other
 * locale must match (`satisfies Strings` in each, see `@/localisation`).
 * `as const` keeps the nested literals so the shape can be inferred. Strings
 * that take values are functions, so each language orders its own words.
 */
export const english = {
    settings: {
        header: {
            title: "settings",
            subtitle: "change the way kosu behaves",
            searchPlaceholder: "type to search",
            noMatches: "no matching settings",
        },
        language: {
            title: "Language",
            caption: "Language",
            reloadNotice: "Reload to switch the language.",
            reload: "Reload",
        },
        sections: {
            general: { title: "General", about: "About", shortcuts: "Shortcuts" },
            graphics: { title: "Graphics", renderer: "Renderer", layout: "Layout" },
            gameplay: {
                title: "Gameplay",
                background: "Background",
                hitObjects: "Hit objects",
                hud: "HUD",
                general: "General",
            },
            audio: { title: "Audio", volume: "Volume", offset: "Offset", sounds: "Sounds" },
            input: { title: "Input", keyboard: "Keyboard", mouse: "Mouse" },
            skin: {
                title: "Skin",
                currentSkin: "Current skin",
                results: "Results",
                menus: "Menus",
                beatmap: "Beatmap",
                cursor: "Cursor",
                kosuSkin: "kosu skin",
            },
            online: { title: "Online", beatmapMirrors: "Beatmap mirrors", profile: "Profile" },
            maintenance: { title: "Maintenance", beatmaps: "Beatmaps", scores: "Scores", settings: "Settings" },
        },
    },
} as const;
