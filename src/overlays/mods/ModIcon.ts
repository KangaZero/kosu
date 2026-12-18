import { Container, Graphics, Sprite, type Text } from "pixi.js";
import { extendedModInfo, type ModAcronym, type ModCategory, type ModSettingsMap, modInfo } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { menuModIcon } from "@/skin/MenuSkin";
import { label } from "@/ui/text";

/** A skin's selection-mod-* image is drawn this much taller than the row's badges (they are mostly glyph). */
const SKIN_ICON_SCALE = 1.5;
/** The skin-image row's custom-rate text size, as a fraction of the row's icon height. */
const SKIN_EXTENDED_TEXT_SCALE = 0.6;

/** Badge proportions, as fractions of the pill height: pill width, corner radius and acronym text size. */
const PILL_WIDTH_SCALE = 1.6;
const CORNER_RADIUS_SCALE = 0.35;
const ACRONYM_TEXT_SCALE = 0.55;
/**
 * Extended tab proportions, as fractions of the pill height: text size,
 * text indent past the pill, and padding added after the text.
 */
const EXTENDED_TEXT_SCALE = 0.5;
const EXTENDED_TEXT_INDENT_SCALE = 0.15;
const EXTENDED_TAB_PADDING_SCALE = 0.45;
/** Fill of the dark tab behind the extended text. */
const EXTENDED_TAB_COLOR = 0x1f1f24;
/** Inset (px) of the darker inner band from the pill's edges. */
const INNER_BAND_INSET = 2;

/** Accent colour per mod category, from lazer's OsuColour.ForModType. */
const MOD_CATEGORY_COLORS: Record<ModCategory, number> = {
    reduction: 0xb2ff66,
    increase: 0xff6666,
    conversion: 0x8c66ff,
    automation: 0x66ccff,
};

/** lazer's OsuColour.ForModType. */
export function modCategoryColor(category: ModCategory): number {
    return MOD_CATEGORY_COLORS[category];
}

export function modColor(acronym: ModAcronym): number {
    return modCategoryColor(modInfo(acronym).category);
}

/**
 * Compact mod badge: a rounded pill in the mod-type colour with the
 * acronym in a dark shade, like lazer's ModIcon. `size` is the pill height
 * (width follows at 1.6× size). `extended` is lazer's
 * ExtendedIconInformation (a custom rate's "1.30x"), shown on a dark tab
 * to the right of the pill.
 */
export class ModIcon extends Container {
    private readonly bg = new Graphics();
    private readonly text: Text;
    private readonly extendedText: Text | null = null;
    private readonly width_: number;

    constructor(
        readonly acronym: ModAcronym,
        readonly size: number,
        extended: string
    ) {
        super();
        const color = modColor(acronym);
        const w = Math.round(size * PILL_WIDTH_SCALE);
        const r = size * CORNER_RADIUS_SCALE;
        let total = w;
        if (extended) {
            const ext = label(extended, { size: Math.round(size * EXTENDED_TEXT_SCALE), weight: "700", color });
            ext.anchor.set(0, ANCHOR_CENTRE);
            const extW = Math.ceil(ext.width + size * EXTENDED_TAB_PADDING_SCALE + r);
            total = w + extW - r;
            this.bg.roundRect(w - r * 2, 0, extW + r, size, r).fill(EXTENDED_TAB_COLOR);
            ext.position.set(w + size * EXTENDED_TEXT_INDENT_SCALE, size / 2);
            this.extendedText = ext;
        }
        this.bg.roundRect(0, 0, w, size, r).fill(color);
        // Darker inner band gives the lazer "plate" look.
        this.bg
            .roundRect(
                INNER_BAND_INSET,
                INNER_BAND_INSET,
                w - 2 * INNER_BAND_INSET,
                size - 2 * INNER_BAND_INSET,
                Math.max(1, r - INNER_BAND_INSET)
            )
            .fill({ color: 0x000000, alpha: 0.12 });
        this.text = label(acronym, { size: Math.round(size * ACRONYM_TEXT_SCALE), weight: "800", color: 0x1f1f1f });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.text.position.set(w / 2, size / 2);
        this.addChild(this.bg, this.text);
        if (this.extendedText) this.addChild(this.extendedText);
        this.width_ = Math.round(total);
        this.eventMode = "none";
    }

    get iconWidth(): number {
        return this.width_;
    }
}

/** Horizontal row of mod icons (leaderboards, loader, results). */
export class ModIconRow extends Container {
    private icons: Container[] = [];
    rowWidth = 0;

    constructor(
        private readonly iconHeight: number,
        private readonly gap: number,
        /** Use the menu skin's selection-mod-* images where it has them (osu!stable skins). */
        private readonly skinned = false
    ) {
        super();
        this.eventMode = "none";
    }

    /** `settings` (customised mod settings) adds a custom rate beside its acronym. */
    setMods(mods: Iterable<ModAcronym>, settings: ModSettingsMap | undefined): void {
        for (const i of this.icons) i.destroy({ children: true });
        this.icons = [];
        let x = 0;
        for (const m of mods) {
            const extended = extendedModInfo(m, settings);
            const skin = this.skinned ? menuModIcon(m) : null;
            if (skin) {
                const h = this.iconHeight * SKIN_ICON_SCALE;
                const sprite = new Sprite(skin.texture);
                sprite.scale.set(h / skin.texture.height);
                sprite.position.set(x, (this.iconHeight - h) / 2);
                x += sprite.width + this.gap;
                this.icons.push(sprite);
                this.addChild(sprite);
                if (extended) {
                    const ext = label(extended, {
                        size: Math.round(this.iconHeight * SKIN_EXTENDED_TEXT_SCALE),
                        weight: "700",
                        color: modColor(m),
                    });
                    ext.anchor.set(0, ANCHOR_CENTRE);
                    ext.position.set(x, this.iconHeight / 2);
                    x += ext.width + this.gap;
                    this.icons.push(ext);
                    this.addChild(ext);
                }
                continue;
            }
            const icon = new ModIcon(m, this.iconHeight, extended);
            icon.x = x;
            x += icon.iconWidth + this.gap;
            this.icons.push(icon);
            this.addChild(icon);
        }
        this.rowWidth = Math.max(0, x - this.gap);
    }
}
