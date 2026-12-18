import { Container, Graphics, type Text } from "pixi.js";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { icon } from "@/ui/icons";
import { fitText, label } from "@/ui/text";
import { Colors } from "@/ui/theme";

/** The "REPLAY" pill's height (px). */
const PILL_HEIGHT = 20;
/** Gap between the pill's play glyph and its "REPLAY" tag (px). */
const PILL_ICON_GAP = 5;
/** The pill's top edge sits this fraction of the view height down (at least 10 px). */
const PILL_TOP_FRACTION = 0.02;
/** The "Watching …" line's top, this far below the pill's top (px). */
const LINE_OFFSET = 26;
/** The "Watching …" line is never squeezed narrower than this (px). */
const LINE_MIN_WIDTH = 100;

/**
 * Shown while watching a replay: a "REPLAY" tag and osu!'s "Watching
 * <player> play <map>" line at the top centre of gameplay.
 */
export class ReplayIndicator extends Container {
    private readonly pill = new Graphics();
    private readonly glyph: Text;
    private readonly tag: Text;
    private readonly line: Text;

    constructor(private readonly text: string) {
        super();
        this.glyph = icon("play", 10, Colors.gray2);
        this.glyph.anchor.set(0, ANCHOR_CENTRE);
        this.tag = label("REPLAY", { size: 12, weight: "800", color: Colors.gray2, letterSpacing: 1 });
        this.tag.anchor.set(0, ANCHOR_CENTRE);
        this.line = label(text, { size: 15, weight: "600", shadow: true });
        this.line.anchor.set(ANCHOR_CENTRE, 0);
        this.addChild(this.pill, this.glyph, this.tag, this.line);
        this.eventMode = "none";
    }

    layout(w: number, h: number): void {
        const pillW = 10 + this.glyph.width + PILL_ICON_GAP + this.tag.width + 10;
        const top = Math.round(Math.max(10, h * PILL_TOP_FRACTION));
        this.pill
            .clear()
            .roundRect(-pillW / 2, top, pillW, PILL_HEIGHT, 10)
            .fill(Colors.yellow);
        this.glyph.position.set(-pillW / 2 + 10, top + 10);
        this.tag.position.set(this.glyph.x + this.glyph.width + PILL_ICON_GAP, top + 10);
        fitText(this.line, Math.max(LINE_MIN_WIDTH, w / 2), this.text);
        this.line.position.set(0, top + LINE_OFFSET);
        this.x = Math.round(w / 2);
    }
}
