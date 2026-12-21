import { Graphics, type Text } from "pixi.js";
import type { Bindable } from "@/core/Bindable";
import { clamp } from "@/core/math";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";
import { uiSounds } from "@/ui/UIContext";

/** Checkbox size until its owner resizes it, px. */
const INITIAL_WIDTH = 300;
const INITIAL_HEIGHT = 34;
/** Highest fill progress the elastic toggle ease may overshoot to; above 1 stretches the nub past full width. */
const MAX_FILL_OVERSHOOT = 1.15;
/** Duration of the nub's colour change on hover and unhover, ms. */
const HOVER_TINT_DURATION = 200;
/** Colour of the nub's outline and fill (the hover colour aside). */
const NUB_ACCENT = KangaColors.strokeFrom;

/**
 * osu!lazer's OsuCheckbox: label on the left, a pill "nub" on the right
 * that fills and stretches when enabled.
 */
export class Checkbox extends UIComponent {
    private readonly nub = new Graphics();
    private readonly nubFill = new Graphics();
    private readonly text: Text;
    private unbind: () => void;
    private fillProgress = 0;
    private readonly fullLabel: string;

    constructor(
        caption: string,
        private readonly bindable: Bindable<boolean>
    ) {
        super();
        this.fullLabel = caption;
        this.text = label(caption, { size: 15, weight: "500" });
        this.text.anchor.set(0, ANCHOR_CENTRE);
        this.addChild(this.text, this.nubFill, this.nub);
        this.makeInteractive({ sounds: false });
        this.unbind = bindable.bind((v) => this.animate(v, true), false);
        this.fillProgress = bindable.value ? 1 : 0;
        this.disposer.add(() => this.unbind());
        this.resize(INITIAL_WIDTH, INITIAL_HEIGHT);
    }

    protected override onResize(w: number, h: number): void {
        fitText(this.text, w - 60, this.fullLabel);
        this.text.position.set(0, h / 2);
        this.drawNub();
    }

    private drawNub(): void {
        const h = this._h;
        const nubH = 16;
        const baseW = 30;
        const fullW = 40;
        const w = baseW + (fullW - baseW) * this.fillProgress;
        const x = this._w - w;
        const y = (h - nubH) / 2;
        this.nub
            .clear()
            .roundRect(x + 1, y + 1, w - 2, nubH - 2, nubH / 2)
            .stroke({ width: 2, color: Colors.white });
        this.nub.tint = this.hovered ? KangaColors.foreground : NUB_ACCENT;
        this.nubFill
            .clear()
            .roundRect(x, y, w, nubH, nubH / 2)
            .fill(Colors.white);
        this.nubFill.alpha = this.fillProgress;
        this.nubFill.tint = NUB_ACCENT;
    }

    private animate(on: boolean, sound: boolean): void {
        if (sound && this.isOnScreen()) {
            if (on) uiSounds()?.toggleOn();
            else uiSounds()?.toggleOff();
        }
        const proxy = { p: this.fillProgress };
        tween(
            proxy,
            { p: on ? 1 : 0 },
            {
                owner: this,
                duration: 400,
                ease: "OutElastic",
                onUpdate: () => {
                    this.fillProgress = clamp(proxy.p, 0, MAX_FILL_OVERSHOOT);
                    this.drawNub();
                },
            }
        );
    }

    protected override onHoverChange(hovered: boolean): void {
        tweenTint(this.nub, hovered ? KangaColors.foreground : NUB_ACCENT, HOVER_TINT_DURATION);
    }

    protected override onClick(): void {
        this.bindable.value = !this.bindable.value;
    }
}
