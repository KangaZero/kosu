import { Rectangle, type Text } from "pixi.js";
import type { ModCategory, ModInfo } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { modCategoryColor } from "@/overlays/mods/ModIcon";
import { MOD_PANEL_HEIGHT, ModPanel } from "@/overlays/mods/ModPanel";
import { AccentCard } from "@/ui/AccentCard";
import { label } from "@/ui/text";
import { KangaColors, KangaMetrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Width of a column, px. */
export const MOD_COLUMN_SPAN = 300;
const HEADER = 40;
const PAD = 10;
const SPACING = 7;
const RADIUS = 10;
/** Indent (px) of the header title from the column's left edge. */
const TITLE_INDENT = 16;

const TITLES: Record<ModCategory, string> = {
    reduction: "Difficulty Reduction",
    increase: "Difficulty Increase",
    conversion: "Conversion",
    automation: "Automation",
};

/**
 * One mod-type column (lazer's ModColumn), as a kosu card: the category
 * colour runs along the top edge, the title sits under it, and that
 * category's mods stack below on the background colour.
 */
export class ModColumn extends UIComponent {
    readonly panels: ModPanel[];
    private readonly card: AccentCard;
    private readonly title: Text;

    constructor(
        readonly category: ModCategory,
        mods: readonly ModInfo[]
    ) {
        super();
        this.card = new AccentCard(modCategoryColor(category), RADIUS);
        this.card.cardColor = KangaColors.background;
        this.title = label(TITLES[category], { size: 16, weight: "700", color: KangaColors.foreground });
        this.title.anchor.set(0, ANCHOR_CENTRE);
        this.addChild(this.card, this.title);
        this.panels = mods.map((mod) => new ModPanel(mod));
        for (const panel of this.panels) this.addChild(panel);
        // Static so clicks on the column body don't reach the backdrop (close).
        this.eventMode = "static";
        this.setHeight(this.contentHeight);
    }

    /** Height needed to show every panel. */
    get contentHeight(): number {
        return HEADER + PAD + this.panels.length * (MOD_PANEL_HEIGHT + SPACING) - SPACING + PAD;
    }

    /** Columns share one height. */
    setHeight(height: number): void {
        this.resize(MOD_COLUMN_SPAN, height);
    }

    protected override onResize(width: number, height: number): void {
        this.card.resize(width, height);
        // The card ignores the pointer, so the column catches it itself.
        this.hitArea = new Rectangle(0, 0, width, height);
        // The title centres in the header band below the accent strip.
        this.title.position.set(TITLE_INDENT, (HEADER + KangaMetrics.accentEdgeHeight) / 2);
        const panelWidth = width - PAD * 2;
        let y = HEADER + PAD;
        for (const panel of this.panels) {
            panel.resize(panelWidth, MOD_PANEL_HEIGHT);
            panel.position.set(PAD, y);
            y += MOD_PANEL_HEIGHT + SPACING;
        }
    }
}
