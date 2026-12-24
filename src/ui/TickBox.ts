import { Container, Graphics, type Text } from "pixi.js";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { icon } from "@/ui/icons";
import type { SelectionState } from "@/ui/selection";
import { KangaColors } from "@/ui/theme";

/** Tick box side, px. */
export const TICK_BOX_SIZE = 18;
/** Corner radius and outline width, px. */
const TICK_BOX_RADIUS = 4;
const TICK_BOX_OUTLINE = 2;
/** Glyph size inside the box, px. */
const TICK_GLYPH_SIZE = 11;

/**
 * A square tick box with three states: empty, ticked, or mixed (a dash, for a
 * header whose list is partly ticked). Only drawn: the row or header around it
 * takes the clicks, so the whole line is a target. Redraws only when the state
 * changes.
 */
export class TickBox extends Container {
    private readonly box = new Graphics();
    private readonly tick: Text;
    private readonly dash: Text;
    private current: SelectionState | null = null;

    constructor(state: SelectionState) {
        super();
        this.tick = icon("check", TICK_GLYPH_SIZE, KangaColors.background);
        this.dash = icon("minus", TICK_GLYPH_SIZE, KangaColors.background);
        for (const glyph of [this.tick, this.dash]) {
            glyph.anchor.set(ANCHOR_CENTRE);
            glyph.position.set(TICK_BOX_SIZE / 2, TICK_BOX_SIZE / 2);
        }
        this.addChild(this.box, this.tick, this.dash);
        this.eventMode = "none";
        this.state = state;
    }

    get state(): SelectionState {
        return this.current ?? "none";
    }

    /** "all" is ticked, "some" is the mixed dash, "none" is empty. */
    set state(state: SelectionState) {
        if (state === this.current) return;
        this.current = state;
        this.box.clear().roundRect(0, 0, TICK_BOX_SIZE, TICK_BOX_SIZE, TICK_BOX_RADIUS);
        if (state === "none") {
            this.box.stroke({ width: TICK_BOX_OUTLINE, color: KangaColors.muted, alignment: 1 });
        } else {
            this.box.fill(KangaColors.strokeFrom);
        }
        this.tick.visible = state === "all";
        this.dash.visible = state === "some";
    }
}
