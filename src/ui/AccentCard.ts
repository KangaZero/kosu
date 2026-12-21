import { Box } from "@/ui/Box";
import { KangaColors, KangaMetrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Width of the card's outline, px, so it stands out on a panel of the same colour. */
const CARD_BORDER_WIDTH = 1;

/**
 * kosu's card surface (the U1 card rail): a KangaColors card with a border
 * and an accent strip along its top edge. Like Button, the strip needs no
 * mask: the accent box sits under the card, and the card starts
 * accentEdgeHeight lower with the same rounding, so the accent shows along
 * the top and tapers around the corners.
 */
export class AccentCard extends UIComponent {
    private readonly edge: Box;
    private readonly card: Box;

    constructor(accent: number, radius: number) {
        super();
        this.edge = new Box({ color: accent, radius });
        this.card = new Box({
            color: KangaColors.card,
            radius,
            border: { width: CARD_BORDER_WIDTH, color: KangaColors.border },
        });
        this.card.y = KangaMetrics.accentEdgeHeight;
        this.addChild(this.edge, this.card);
        this.eventMode = "none";
    }

    set accent(color: number) {
        this.edge.color = color;
    }

    /** The card's fill (hover tints change it; the border keeps its colour). */
    get cardColor(): number {
        return this.card.color;
    }

    set cardColor(color: number) {
        this.card.color = color;
    }

    protected override onResize(width: number, height: number): void {
        this.edge.resize(width, height);
        this.card.resize(width, Math.max(0, height - KangaMetrics.accentEdgeHeight));
    }
}
