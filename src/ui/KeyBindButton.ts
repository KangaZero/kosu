import type { Text } from "pixi.js";
import type { Bindable } from "@/core/Bindable";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { codeLabel } from "@/input/bindings";
import { strings } from "@/localisation";
import { Box } from "@/ui/Box";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiContext } from "@/ui/UIContext";

/** Row size until its owner resizes it, px. */
const INITIAL_WIDTH = 300;
const INITIAL_HEIGHT = 36;
/** Widest the key label may get before it is shortened, px. */
const KEY_TEXT_MAX_WIDTH = 110;
/** Row width kept free beside the caption for the key box, px. */
const CAPTION_RESERVED_WIDTH = 140;
/** Key box width and its inset from the row's top and bottom, px. */
const KEY_BOX_WIDTH = 120;
const KEY_BOX_VERTICAL_INSET = 3;
/** Scale the key label pops to when listening stops, before springing back to 1. */
const RELEASE_POP_SCALE = 1.2;

/**
 * Settings row for one key binding (lazer KeyBindingRow): click, then
 * press a key. Escape cancels; the binding stores a KeyboardEvent.code.
 */
export class KeyBindButton extends UIComponent {
    private readonly caption: Text;
    private readonly keyBox: Box;
    private readonly keyText: Text;
    private listening = false;
    private release: (() => void) | null = null;

    constructor(
        captionText: string,
        private readonly bindable: Bindable<string>
    ) {
        super();
        this.caption = label(captionText, { size: 15, weight: "500" });
        this.caption.anchor.set(0, ANCHOR_CENTRE);
        this.keyBox = new Box({ color: Colors.black, alpha: 0.5, radius: 5 });
        this.keyText = label("", { size: 14, weight: "700" });
        this.keyText.anchor.set(ANCHOR_CENTRE);
        this.addChild(this.caption, this.keyBox, this.keyText);
        this.makeInteractive();
        this.disposer.add(bindable.bind(() => this.refresh(), true));
        this.resize(INITIAL_WIDTH, INITIAL_HEIGHT);
    }

    private refresh(): void {
        this.keyText.text = this.listening ? strings().settings.bindings.pressKey : codeLabel(this.bindable.value);
        fitText(this.keyText, KEY_TEXT_MAX_WIDTH, this.keyText.text);
    }

    protected override onResize(w: number, h: number): void {
        this.caption.position.set(0, h / 2);
        fitText(this.caption, w - CAPTION_RESERVED_WIDTH, this.caption.text);
        this.keyBox.position.set(w - KEY_BOX_WIDTH, KEY_BOX_VERTICAL_INSET);
        this.keyBox.resize(KEY_BOX_WIDTH, h - KEY_BOX_VERTICAL_INSET * 2);
        this.keyText.position.set(w - KEY_BOX_WIDTH / 2, h / 2);
    }

    protected override onClick(): void {
        if (this.listening) {
            this.stop();
            return;
        }
        this.listening = true;
        this.keyBox.setBorder({ width: 2, color: KangaColors.strokeFrom });
        this.refresh();
        this.release = uiContext().keys.capture((event) => {
            if (event.code !== "Escape") this.bindable.value = event.code;
            this.stop();
            return true;
        });
    }

    /** Stop waiting for a key (the panel closed). */
    cancel(): void {
        if (this.listening) this.stop();
    }

    private stop(): void {
        this.listening = false;
        this.release?.();
        this.release = null;
        this.keyBox.setBorder(undefined);
        this.refresh();
        this.keyText.scale.set(RELEASE_POP_SCALE);
        tween(this.keyText, { scale: 1 }, { duration: 300, ease: "OutElastic" });
    }

    override destroy(options?: Parameters<UIComponent["destroy"]>[0]): void {
        this.release?.();
        super.destroy(options);
    }
}
