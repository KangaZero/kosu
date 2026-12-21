import { type Container, Graphics } from "pixi.js";
import { packColor } from "@/core/color";
import { clamp01 } from "@/core/math";
import { tween, tweener } from "@/core/Tweener";
import { Colors, PlayColors } from "@/ui/theme";

/** lazer's fail animation length (ms). */
export const FAIL_DURATION = 2500;
/** lazer: an additive red flash from this opacity down to none. */
const FLASH_ALPHA = 0.6;
const FLASH_FADE_MS = 1000;
const FLASH_COLOR = PlayColors.failFlash;
/** The gameplay card ends at this scale, tilted by one degree. */
const END_SCALE = 0.85;
/** Degrees in a half turn (π radians), to express the one-degree tilt in radians. */
const DEGREES_PER_HALF_TURN = 180;
const END_ROTATION = Math.PI / DEGREES_PER_HALF_TURN;
/** Everything greys from white down to this channel value. */
const END_GREY = 128;
const WHITE_CHANNEL = 255;
const BACKING_COLOR = Colors.black;

/**
 * lazer's FailAnimationContainer: a red flash, then the gameplay becomes
 * a black card that shrinks, tilts and greys out. `content` is what
 * shrinks; the flash goes above it and the backing at its bottom.
 */
export class FailAnimation {
    /** Above the gameplay, additive. */
    readonly flash = new Graphics();
    /** The card's black face, the content's bottom child. */
    readonly backing = new Graphics();
    private elapsed = 0;

    constructor(private readonly content: Container) {
        this.flash.alpha = 0;
        this.flash.blendMode = "add";
        this.backing.visible = false;
    }

    /** 0 at the fail, 1 once the animation is over. */
    get progress(): number {
        return clamp01(this.elapsed / FAIL_DURATION);
    }

    layout(width: number, height: number): void {
        this.flash.clear().rect(0, 0, width, height).fill(FLASH_COLOR);
        this.backing.clear().rect(0, 0, width, height).fill(BACKING_COLOR);
    }

    /** Start from the fail, around the centre of a `width` × `height` screen. */
    start(width: number, height: number): void {
        this.elapsed = 0;
        this.flash.alpha = FLASH_ALPHA;
        tween(this.flash, { alpha: 0 }, { duration: FLASH_FADE_MS, ease: "None" });
        this.backing.visible = true;
        this.content.pivot.set(width / 2, height / 2);
        this.content.position.set(width / 2, height / 2);
        tween(
            this.content,
            { scale: END_SCALE, rotation: END_ROTATION },
            { duration: FAIL_DURATION, ease: "OutQuart" }
        );
    }

    /** Jump to the end (Back during the animation). */
    skipToEnd(): void {
        tweener.kill(this.content);
        this.content.scale.set(END_SCALE);
        this.content.rotation = END_ROTATION;
        this.elapsed = FAIL_DURATION;
    }

    /** Advance by `deltaMs` and grey the content to match; returns the progress. */
    update(deltaMs: number): number {
        this.elapsed += deltaMs;
        const progress = this.progress;
        const grey = Math.round(WHITE_CHANNEL - (WHITE_CHANNEL - END_GREY) * progress);
        this.content.tint = packColor(grey, grey, grey);
        return progress;
    }
}
