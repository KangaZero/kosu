import { Graphics, type Text } from "pixi.js";
import { type ModAcronym, type ModCategory, modInfo } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { label } from "@/ui/text";
import { UIComponent } from "@/ui/UIComponent";

/** lazer mod-type colours, used for the small acronym pills. */
const CATEGORY_COLOR: Record<ModCategory, number> = {
    reduction: 0xb2ff66,
    increase: 0xff6666,
    conversion: 0x8c66ff,
    automation: 0x66ccff,
};

/** px: height of a results-panel pill (mod pills and the FAILED pill beside them). */
export const PILL_HEIGHT = 20;
/** px: a pill caption sits this far below the pill's centre so it reads as centred. */
export const PILL_CAPTION_NUDGE = 0.5;
/** px: width of a plain acronym pill. */
const PILL_WIDTH = 36;
/** px: horizontal padding (both sides together) around an extended caption such as "DT 1.30x". */
const EXTENDED_PILL_PADDING = 16;

/**
 * Compact mod acronym pill (results panel only). `extended` is lazer's
 * ExtendedIconInformation: a custom rate reads "DT 1.30x".
 */
export class ModPill extends UIComponent {
    private readonly bg = new Graphics();
    private readonly text: Text;

    constructor(acronym: ModAcronym, extended: string) {
        super();
        const caption = extended ? `${acronym} ${extended}` : acronym;
        this.text = label(caption, { size: 12, weight: "800", color: 0x16161c });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.addChild(this.bg, this.text);
        this.tooltip = extended ? `${modInfo(acronym).name} (${extended})` : modInfo(acronym).name;
        this.eventMode = "static";
        const width = extended ? Math.ceil(this.text.width + EXTENDED_PILL_PADDING) : PILL_WIDTH;
        this.bg.roundRect(0, 0, width, PILL_HEIGHT, 10).fill(CATEGORY_COLOR[modInfo(acronym).category]);
        this.resize(width, PILL_HEIGHT);
    }

    protected override onResize(w: number, h: number): void {
        this.text.position.set(w / 2, h / 2 + PILL_CAPTION_NUDGE);
    }
}
