import { Container, Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import { lerpColor } from "@/core/color";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { Action } from "@/input/bindings";
import { FOOTER_HEIGHT } from "@/screens/select/Footer";
import { shadeGradient } from "@/screens/select/visuals";
import { AccentCard } from "@/ui/AccentCard";
import { type IconName, icon } from "@/ui/icons";
import { label } from "@/ui/text";
import { KangaColors, KangaMetrics, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

const BAND = 120;
const BUTTON_W = 150;
const BUTTON_H = 74;
/** Gap between a button's bottom and the band's bottom (px). */
const BUTTON_BOTTOM_MARGIN = 18;
/** A button's resting y inside the band (px); the pop-in rises from the band's bottom to here. */
const BUTTON_REST_Y = BAND - BUTTON_H - BUTTON_BOTTOM_MARGIN;
/** Delay between successive buttons rising in (ms). */
const POP_IN_STAGGER = 30;
/** Bottom opacity (0–1) of the band's top-to-bottom darkening. */
const BAND_SHADE_BOTTOM_ALPHA = 0.8;
/** Opacity (0–1) of the backdrop dimming the screen behind the band. */
const BACKDROP_ALPHA = 0.2;
/** Icon size, and the y of the icon's centre and of each caption line's top, inside a button (px). */
const ICON_SIZE = 20;
const ICON_CENTRE_Y = 20;
const FIRST_LINE_TOP = 36;
const SECOND_LINE_TOP = 53;
/** Button scale while held down. */
const PRESSED_SCALE = 0.94;
/** Opacity (0–1) of a disabled button. */
const DISABLED_ALPHA = 0.4;

export interface BeatmapOption {
    icon: IconName;
    first: string;
    second: string;
    /** The card's accent strip. */
    color: number;
    action: () => void;
    /** Greyed out (e.g. nothing selected). */
    enabled?: () => boolean;
}

/** lazer's BeatmapOptionButton as a kosu card: accent strip, icon, two-line caption. */
class OptionButton extends UIComponent {
    private readonly body = new Container();
    private readonly card: AccentCard;
    private readonly glyph: Text;
    private readonly first: Text;
    private readonly second: Text;

    constructor(readonly option: BeatmapOption) {
        super();
        this.card = new AccentCard(option.color, Metrics.cornerRadius);
        this.glyph = icon(option.icon, ICON_SIZE, KangaColors.foreground);
        this.first = label(option.first, { size: 14, weight: "700", color: KangaColors.foreground });
        this.second = label(option.second, { size: 12, weight: "500", color: KangaColors.muted });
        this.first.anchor.set(ANCHOR_CENTRE, 0);
        this.second.anchor.set(ANCHOR_CENTRE, 0);
        this.body.addChild(this.card, this.glyph, this.first, this.second);
        this.addChild(this.body);
        this.makeInteractive({ sounds: "button" });
        this.resize(BUTTON_W, BUTTON_H);
    }

    protected override onResize(w: number, h: number): void {
        this.body.pivot.set(w / 2, h / 2);
        this.body.position.set(w / 2, h / 2);
        this.card.resize(w, h);
        this.glyph.position.set(w / 2, ICON_CENTRE_Y);
        this.first.position.set(w / 2, FIRST_LINE_TOP);
        this.second.position.set(w / 2, SECOND_LINE_TOP);
    }

    protected override onHoverChange(hovered: boolean): void {
        this.card.cardColor = hovered
            ? lerpColor(KangaColors.card, KangaColors.strokeMid, KangaMetrics.hoverAccent)
            : KangaColors.card;
    }

    protected override onPressChange(pressed: boolean): void {
        tween(
            this.body,
            { scale: pressed ? PRESSED_SCALE : 1 },
            pressed ? { duration: 1000, ease: "OutQuint" } : { duration: 500, ease: "OutElastic" }
        );
    }

    protected override onEnabledChange(enabled: boolean): void {
        this.alpha = enabled ? 1 : DISABLED_ALPHA;
        this.eventMode = enabled ? "static" : "none";
    }
}

/**
 * lazer's BeatmapOptionsOverlay: a band of big buttons that rises above
 * the footer's "options" button. Picking one closes the band first.
 */
export class BeatmapOptionsOverlay extends Overlay {
    protected override readonly popInSample = "SongSelect/options-pop-in";
    protected override readonly popOutSample = "SongSelect/options-pop-out";
    override readonly exclusive = false;
    private readonly band = new Container();
    private readonly shade = new Graphics();
    private readonly buttons: OptionButton[];

    constructor(game: Game, options: BeatmapOption[]) {
        super(game);
        this.backdropAlpha = BACKDROP_ALPHA;
        this.shade.eventMode = "static";
        this.band.addChild(this.shade);
        this.buttons = options.map((o) => {
            const b = new OptionButton(o);
            b.onActivate = () => {
                this.hide();
                o.action();
            };
            this.band.addChild(b);
            return b;
        });
        this.addChild(this.band);
    }

    protected layout(w: number, h: number): void {
        this.shade
            .clear()
            .rect(0, 0, w, BAND)
            .fill(shadeGradient(0, BAND_SHADE_BOTTOM_ALPHA, true));
        this.band.position.set(0, h - FOOTER_HEIGHT - BAND);
        const gap = 10;
        const total = this.buttons.length * BUTTON_W + (this.buttons.length - 1) * gap;
        let x = Math.round((w - total) / 2);
        for (const b of this.buttons) {
            b.position.set(x, BUTTON_REST_Y);
            x += BUTTON_W + gap;
        }
    }

    protected popIn(): void {
        for (const b of this.buttons) b.enabled = b.option.enabled?.() ?? true;
        this.band.alpha = 0;
        this.buttons.forEach((b, i) => {
            b.y = BAND;
            tween(b, { y: BUTTON_REST_Y }, { duration: 500, delay: i * POP_IN_STAGGER, ease: "OutQuint" });
        });
        tween(this.band, { alpha: 1 }, { duration: 250 });
    }

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        if (super.onKey(e, action)) return true;
        // Keep type-to-search from reaching song select underneath.
        return !e.ctrlKey && !e.metaKey && !e.altKey && e.key.length === 1;
    }

    protected async popOut(): Promise<void> {
        await tween(this.band, { alpha: 0 }, { duration: 200 }).finished;
    }
}
