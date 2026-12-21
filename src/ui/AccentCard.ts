import { Graphics } from "pixi.js";
import { Box, drawRoundedRect } from "@/ui/Box";
import type { ButtonAccent } from "@/ui/Button";
import { brandGradient } from "@/ui/brandGradient";
import { KangaColors, KangaMetrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Width of the card's outline, px, so it stands out on a panel of the same colour. */
const CARD_BORDER_WIDTH = 1;

/**
 * kosu's card surface (the U1 card rail): a KangaColors card with a border
 * and an accent strip along its top edge, in a colour or the brand
 * gradient. Like Button, the strip needs no mask: the accent shape sits
 * under the card, and the card starts accentEdgeHeight lower with the same
 * rounding, so the accent shows along the top and tapers around the
 * corners.
 */
export class AccentCard extends UIComponent {
    private readonly edge = new Graphics();
    private readonly card: Box;
    private accentPaint: ButtonAccent;

    constructor(
        accent: ButtonAccent,
        private readonly radius: number
    ) {
        super();
        this.accentPaint = accent;
        this.card = new Box({
            color: KangaColors.card,
            radius,
            border: { width: CARD_BORDER_WIDTH, color: KangaColors.border },
        });
        this.card.y = KangaMetrics.accentEdgeHeight;
        this.addChild(this.edge, this.card);
        this.eventMode = "none";
    }

    set accent(accent: ButtonAccent) {
        this.accentPaint = accent;
        this.drawEdge();
    }

    /** The card's fill (hover tints change it; the border keeps its colour). */
    get cardColor(): number {
        return this.card.color;
    }

    set cardColor(color: number) {
        this.card.color = color;
    }

    /** The accent, as a full-size rounded shape under the card (which covers all but its top). */
    private drawEdge(): void {
        const edge = this.edge.clear();
        if (this._w <= 0 || this._h <= 0) return;
        drawRoundedRect(edge, 0, 0, this._w, this._h, Math.min(this.radius, this._w / 2, this._h / 2)).fill(
            this.accentPaint === "brand" ? brandGradient("horizontal") : this.accentPaint
        );
    }

    protected override onResize(width: number, height: number): void {
        this.drawEdge();
        this.card.resize(width, Math.max(0, height - KangaMetrics.accentEdgeHeight));
    }
}
