import { Container, Sprite, type Texture } from "pixi.js";
import { Anim, Ease } from "@/app/cursor/transforms";
import { KangaColors } from "@/ui/theme";

/** osu-framework TextureStore's default ScaleAdjust: textures display at half their pixel size. */
const TEXTURE_SCALE_ADJUST = 2;
/** MenuCursorContainer.Cursor.base_scale. */
const BASE_SCALE = 0.15;
/** Tint of the additive press glow (lazer's OsuColour.Pink, kosu's brand pink). */
const PRESS_GLOW_TINT = KangaColors.strokeTo;
/** PopIn / PopOut: the fade both ways, the pop-in scale, and the pop-out scale and its duration (ms). */
const FADE_DURATION = 250;
const POP_IN_SCALE_DURATION = 400;
const POP_OUT_SCALE = 0.6;
const POP_OUT_SCALE_DURATION = 250;
/** Showing or hiding while not dragging eases the rotation back to 0 over this long (ms). */
const ROTATION_RESET_DURATION = 400;
/** Press: scale down to this over the duration (ms) while the additive layer fades in. */
const PRESSED_SCALE = 0.9;
const PRESS_DURATION = 800;
/** Release: the additive layer fades out and the scale springs back over this long (ms). */
const RELEASE_DURATION = 500;
/** A drag rotates the arrow once the pointer is this far (px) from the press point. */
const DRAG_ROTATION_THRESHOLD = 80;
/** The arrow's own lean (degrees), added so its tip points along the drag. */
const ARROW_ANGLE_OFFSET = 24.3;
/** Each drag move eases the rotation over this long (ms). */
const DRAG_ROTATION_DURATION = 120;
/** Release snap-back: base duration (ms) × (minimum factor + |rotation| / degree scale). */
const ROTATION_SNAP_BASE_DURATION = 400;
const ROTATION_SNAP_MIN_FACTOR = 0.5;
const ROTATION_SNAP_DEGREE_SCALE = 960;
/** lazer's floating rotation centre: Interpolation.ValueAt(0.04, down, last, 0, elapsed). */
const ROTATION_CENTRE_FOLLOW = 0.04;
/** Degrees in half a turn (π radians, for converting) and in a full turn (for wrapping the drag angle). */
const DEGREES_PER_HALF_TURN = 180;
const DEGREES_PER_TURN = 360;
/** At or below this alpha the cursor stops drawing. */
const VISIBLE_ALPHA_MIN = 0.001;

enum DragRotation {
    NotDragging,
    DragStarted,
    Rotating,
}

/**
 * osu!lazer's MenuCursor: the arrow cursor used everywhere outside active
 * gameplay. Ported from MenuCursorContainer, numbers unchanged:
 *
 * - press: scale 1 → 0.9 over 800ms OutQuint, pink additive layer fades in
 *   over 800ms OutQuint;
 * - release (no buttons left): additive layer fades out over 500ms
 *   OutQuint, scale back to 1 over 500ms OutElastic;
 * - dragging more than 80px rotates the arrow towards the drag direction
 *   (120ms OutQuint per move), snapping back on release with OutElasticQuarter;
 * - show: fade in 250ms OutQuint, scale to 1 over 400ms OutQuint;
 *   hide: fade out 250ms OutQuint, scale to 0.6 over 250ms In.
 *
 * The container's origin is the arrow's top-left corner (the hotspot), so
 * scale and rotation pivot there like lazer's top-left-origin cursor.
 */
export class MenuCursor extends Container {
    private readonly inner = new Container();
    private readonly additive: Sprite;
    private readonly scaleAnim = new Anim(1);
    private readonly alphaAnim = new Anim(0);
    private readonly additiveAnim = new Anim(0);
    /** Degrees, like Drawable.Rotation. */
    private readonly rotationAnim = new Anim(0);

    private drag = DragRotation.NotDragging;
    private downX = 0;
    private downY = 0;
    private lastMoveX = 0;
    private lastMoveY = 0;
    private shown = false;

    /** CursorContainer.State: whether the game currently wants the menu cursor. */
    stateVisible = false;
    /** OsuSetting.CursorRotation. */
    rotationEnabled = true;

    constructor(base: Texture, additive: Texture) {
        super();
        this.eventMode = "none";
        const sprite = new Sprite(base);
        this.additive = new Sprite(additive);
        this.additive.blendMode = "add";
        this.additive.tint = PRESS_GLOW_TINT;
        this.additive.alpha = 0;
        this.inner.addChild(sprite, this.additive);
        this.addChild(this.inner);
        this.alpha = 0;
        this.visible = false;
        this.setCursorSize(1);
    }

    /** OsuSetting.MenuCursorSize (0.5–2). */
    setCursorSize(size: number): void {
        this.inner.scale.set((size * BASE_SCALE) / TEXTURE_SCALE_ADJUST);
    }

    /** Combined visibility (state, idle, focus); animates like PopIn / PopOut. */
    setShown(shown: boolean): void {
        if (shown === this.shown) return;
        this.shown = shown;
        if (shown) {
            this.alphaAnim.to(1, FADE_DURATION, Ease.OutQuint);
            this.scaleAnim.to(1, POP_IN_SCALE_DURATION, Ease.OutQuint);
        } else {
            this.alphaAnim.to(0, FADE_DURATION, Ease.OutQuint);
            this.scaleAnim.to(POP_OUT_SCALE, POP_OUT_SCALE_DURATION, Ease.In);
        }
        if (this.drag === DragRotation.NotDragging) this.rotationAnim.to(0, ROTATION_RESET_DURATION, Ease.OutQuint);
    }

    /** OnMouseMove (positions in the cursor layer's space). */
    pointerMove(x: number, y: number): void {
        if (this.drag === DragRotation.NotDragging) return;
        this.lastMoveX = x;
        this.lastMoveY = y;
        const distance = Math.hypot(x - this.downX, y - this.downY);
        // Don't start rotating until the pointer moved away from the press point.
        if (this.drag === DragRotation.DragStarted && distance > DRAG_ROTATION_THRESHOLD) {
            this.drag = DragRotation.Rotating;
        }
        if (this.drag === DragRotation.Rotating && distance > 0) {
            const dx = x - this.downX;
            const dy = y - this.downY;
            let degrees = (Math.atan2(-dx, dy) * DEGREES_PER_HALF_TURN) / Math.PI + ARROW_ANGLE_OFFSET;
            // Always rotate in the direction of least distance.
            const current = this.rotationAnim.value;
            let diff = (degrees - current) % DEGREES_PER_TURN;
            if (diff < -DEGREES_PER_HALF_TURN) diff += DEGREES_PER_TURN;
            if (diff > DEGREES_PER_HALF_TURN) diff -= DEGREES_PER_TURN;
            degrees = current + diff;
            this.rotationAnim.to(degrees, DRAG_ROTATION_DURATION, Ease.OutQuint);
        }
    }

    /** OnMouseDown (any mouse button). */
    pointerDown(x: number, y: number): void {
        if (!this.stateVisible) return;
        this.scaleAnim.set(1).to(PRESSED_SCALE, PRESS_DURATION, Ease.OutQuint);
        this.additiveAnim.set(0).to(1, PRESS_DURATION, Ease.OutQuint);
        if (this.rotationEnabled && this.drag !== DragRotation.Rotating) {
            // If already rotating, keep the rotation origin.
            this.drag = DragRotation.DragStarted;
            this.downX = x;
            this.downY = y;
        }
    }

    /** OnMouseUp; lazer only reacts once no button is held any more. */
    pointerUp(anyButtonHeld: boolean): void {
        if (anyButtonHeld) return;
        this.additiveAnim.set(1).to(0, RELEASE_DURATION, Ease.OutQuint);
        this.scaleAnim.to(1, RELEASE_DURATION, Ease.OutElastic);
        if (this.drag !== DragRotation.NotDragging) {
            const r = this.rotationAnim.value;
            const snapDuration =
                ROTATION_SNAP_BASE_DURATION * (ROTATION_SNAP_MIN_FACTOR + Math.abs(r / ROTATION_SNAP_DEGREE_SCALE));
            this.rotationAnim.to(0, snapDuration, Ease.OutElasticQuarter);
            this.drag = DragRotation.NotDragging;
        }
    }

    update(dt: number): void {
        if (
            this.drag !== DragRotation.NotDragging &&
            Math.hypot(this.lastMoveX - this.downX, this.lastMoveY - this.downY) > 60
        ) {
            // Floating rotation centre: lazer's Interpolation.ValueAt(0.04, down, last, 0, elapsed).
            const t = dt > 0 ? Math.min(1, ROTATION_CENTRE_FOLLOW / dt) : 0;
            this.downX += (this.lastMoveX - this.downX) * t;
            this.downY += (this.lastMoveY - this.downY) * t;
        }
        this.alpha = this.alphaAnim.update(dt);
        this.scale.set(this.scaleAnim.update(dt));
        this.rotation = (this.rotationAnim.update(dt) * Math.PI) / DEGREES_PER_HALF_TURN;
        this.additive.alpha = this.additiveAnim.update(dt);
        this.visible = this.alpha > VISIBLE_ALPHA_MIN;
    }
}
