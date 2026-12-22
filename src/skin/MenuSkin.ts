import { Bindable } from "@/core/Bindable";
import type { ModAcronym } from "@/gameplay/mods";
import type { LegacySkin, SkinTexture } from "@/skin/LegacySkin";
import { modIconElement } from "@/skin/modIcons";

/**
 * The osu! skin the menus draw from, like osu!stable (where a skin also
 * changes the menus): the selected imported skin while Settings → Skin →
 * "Use skin in menus" is on, otherwise null (kosu's own lazer-style
 * menus). Game keeps it in sync; menu components read it and follow its
 * changes. Only the parts that fit kosu's lazer layout use it: the menu
 * cursor, interface sounds, the menu background, MenuGlow and mod icons.
 * (skin.ini's SongSelectActiveText / SongSelectInactiveText aren't read:
 * lazer ignores them too.)
 */
export const menuSkin = new Bindable<LegacySkin | null>(null);

/** The menu skin's icon for a mod (selection-mod-*), or null for kosu's badge. */
export function menuModIcon(acronym: ModAcronym, skin: LegacySkin | null = menuSkin.value): SkinTexture | null {
    const name = modIconElement(acronym);
    return name && skin ? skin.texture(name) : null;
}
