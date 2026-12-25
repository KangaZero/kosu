import { app } from "@/localisation/en/app";
import { listing } from "@/localisation/en/listing";
import { menu } from "@/localisation/en/menu";
import { mods } from "@/localisation/en/mods";
import { player } from "@/localisation/en/player";
import { profile } from "@/localisation/en/profile";
import { results } from "@/localisation/en/results";
import { actions, settings, sliders } from "@/localisation/en/settings";
import { skinEditor } from "@/localisation/en/skinEditor";
import { songSelect } from "@/localisation/en/songSelect";

export type { RendererStatus } from "@/localisation/en/settings";

/**
 * English, kosu's source language: its shape is the key surface every other
 * locale must match (`satisfies Strings` in each, see `@/localisation`).
 * `as const` keeps the nested literals so the shape can be inferred. Strings
 * that take values are functions, so each language orders its own words and
 * handles its own plurals. Product names (osu!lazer, WebGL, kosu) stay in
 * code, not here.
 */
export const english = {
    settings,
    sliders,
    actions,
    player,
    profile,
    songSelect,
    mods,
    results,
    skinEditor,
    listing,
    menu,
    app,
} as const;
