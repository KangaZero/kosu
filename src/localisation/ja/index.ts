import type { Strings } from "@/localisation";
import { app } from "@/localisation/ja/app";
import { listing } from "@/localisation/ja/listing";
import { menu } from "@/localisation/ja/menu";
import { mods } from "@/localisation/ja/mods";
import { player } from "@/localisation/ja/player";
import { profile } from "@/localisation/ja/profile";
import { results } from "@/localisation/ja/results";
import { actions, settings, sliders } from "@/localisation/ja/settings";
import { skinEditor } from "@/localisation/ja/skinEditor";
import { songSelect } from "@/localisation/ja/songSelect";

/**
 * Japanese. Drafted by Claude, not yet reviewed by a native speaker. osu!
 * terms follow osu!lazer's Japanese UI (ppy/osu-resources, crowdin): game
 * words it writes in katakana are katakana here, and names it keeps in
 * English (HUD, pp, MOD, kosu, osu!stable) stay so.
 */
export const japanese = {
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
} as const satisfies Strings;
