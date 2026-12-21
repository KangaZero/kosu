import { Container, type Text } from "pixi.js";
import { tween } from "@/core/Tweener";
import { Box } from "@/ui/Box";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import type { UIComponent } from "@/ui/UIComponent";
import type { TooltipHost } from "@/ui/UIContext";

/** Space between the tooltip's edges and its text, px. */
const HORIZONTAL_PADDING = 8;
const VERTICAL_PADDING = 5;
/** Hover time before the tooltip appears (none when moving between owners while shown), ms. */
const SHOW_DELAY = 400;
/** Tooltip's top-left offset from the pointer, px. */
const POINTER_OFFSET_X = 14;
const POINTER_OFFSET_Y = 22;
/** Space kept between the tooltip and the viewport's right and bottom edges, px. */
const VIEWPORT_MARGIN = 4;
/** Width of the tooltip's outline, px. */
const BORDER_WIDTH = 1;
/** Gap between the pointer and the tooltip when it flips above the pointer, px. */
const ABOVE_POINTER_GAP = 10;

/**
 * Single shared tooltip (lazer's TooltipContainer): appears after a short
 * hover delay, follows the pointer and stays inside the viewport.
 */
export class TooltipLayer extends Container implements TooltipHost {
    private readonly bg = new Box({
        color: KangaColors.card,
        radius: 5,
        border: { width: BORDER_WIDTH, color: KangaColors.border },
    });
    private readonly text: Text;
    private owner: UIComponent | null = null;
    private showAt = 0;
    private clock = 0;
    private shown = false;

    constructor(
        private readonly pointer: () => { x: number; y: number },
        private readonly viewport: () => { width: number; height: number }
    ) {
        super();
        this.text = label("", { size: 13, weight: "600", color: KangaColors.foreground });
        this.addChild(this.bg, this.text);
        this.alpha = 0;
        this.visible = false;
        this.eventMode = "none";
    }

    show(content: string, owner: UIComponent): void {
        this.text.text = content;
        this.bg.resize(this.text.width + HORIZONTAL_PADDING * 2, this.text.height + VERTICAL_PADDING * 2);
        this.text.position.set(HORIZONTAL_PADDING, VERTICAL_PADDING);
        if (this.owner !== owner) this.showAt = this.clock + (this.shown ? 0 : SHOW_DELAY);
        this.owner = owner;
        this.visible = true;
    }

    hide(owner: UIComponent): void {
        if (this.owner !== owner) return;
        this.owner = null;
        this.shown = false;
        tween(this, { alpha: 0 }, { duration: 150 });
    }

    update(dt: number): void {
        this.clock += dt;
        if (!this.owner) {
            if (this.alpha <= 0) this.visible = false;
            return;
        }
        // The owner was hidden without a pointer-out (its overlay closed).
        const o = this.owner as { isOnScreen?: () => boolean };
        if (typeof o.isOnScreen === "function" && !o.isOnScreen()) {
            this.hide(this.owner);
            return;
        }
        if (this.clock >= this.showAt && !this.shown) {
            this.shown = true;
            tween(this, { alpha: 1 }, { duration: 150 });
        }
        const p = this.pointer();
        const vp = this.viewport();
        const w = this.bg.w,
            h = this.bg.h;
        let x = p.x + POINTER_OFFSET_X,
            y = p.y + POINTER_OFFSET_Y;
        if (x + w > vp.width - VIEWPORT_MARGIN) x = vp.width - w - VIEWPORT_MARGIN;
        if (y + h > vp.height - VIEWPORT_MARGIN) y = p.y - h - ABOVE_POINTER_GAP;
        this.position.set(Math.round(x), Math.round(y));
    }
}
