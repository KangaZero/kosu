import { type FederatedPointerEvent, type FederatedWheelEvent, Graphics, Matrix, type Text, Texture } from "pixi.js";
import { BindableNumber } from "@/core/Bindable";
import { formatMultiplier } from "@/core/format";
import { elementAt } from "@/core/typeHelpers";
import { strings } from "@/localisation";
import { CROP_ZOOM_MAX, CROP_ZOOM_MIN, type CropRect, cropRect, panCrop } from "@/storage/profile";
import { Slider } from "@/ui/Slider";
import { label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Live preview sizes (px), largest first: the crop at the sizes the avatar is shown. */
const LARGE_PREVIEW_SIZE = 72;
const MEDIUM_PREVIEW_SIZE = 40;
const SMALL_PREVIEW_SIZE = 26;
const PREVIEW_SIZES = [LARGE_PREVIEW_SIZE, MEDIUM_PREVIEW_SIZE, SMALL_PREVIEW_SIZE];
/** Gap between the frame and the preview column, and between two previews (px). */
const PREVIEW_COLUMN_GAP = 24;
const PREVIEW_GAP = 14;
/** Corner radius of a preview as a fraction of its size. */
const PREVIEW_CORNER_RATIO = 0.2;
/** Corner radius of the crop frame (px), and the width of its accent outline (px). */
const FRAME_CORNER_RADIUS = 8;
const FRAME_OUTLINE_WIDTH = 2;
/**
 * Below the frame (px): the zoom slider's gap above it and its height, the
 * hint's top, and the height the slider and hint take together.
 */
const SLIDER_TOP_GAP = 8;
const SLIDER_HEIGHT = 52;
const HINT_TOP = 62;
const CONTROLS_HEIGHT = 80;
/** Zoom slider step, and the zoom factor of one mouse-wheel notch. */
const ZOOM_STEP = 0.01;
const WHEEL_ZOOM_FACTOR = 1.1;

/**
 * The profile picture crop editor: the picked image in a square frame
 * (drag to move it, wheel or the slider to zoom), with live previews at
 * the sizes the avatar is shown. `crop` is the chosen square in image
 * pixels.
 */
export class AvatarCropper extends UIComponent {
    readonly zoom = new BindableNumber(1, CROP_ZOOM_MIN, CROP_ZOOM_MAX, ZOOM_STEP);
    private readonly texture: Texture;
    private readonly frame = new Graphics();
    private readonly outline = new Graphics();
    private readonly previews = PREVIEW_SIZES.map(() => new Graphics());
    private readonly hint: Text;
    private readonly slider: Slider;
    private centre: { x: number; y: number };
    private drag: { x: number; y: number } | null = null;

    constructor(
        private readonly image: ImageBitmap,
        private readonly frameSize: number
    ) {
        super();
        this.texture = Texture.from(image);
        this.centre = { x: image.width / 2, y: image.height / 2 };
        const text = strings().profile.overlay;
        this.slider = new Slider(text.zoom, this.zoom, { format: formatMultiplier });
        this.hint = label(text.cropHint, {
            size: 12,
            weight: "500",
            color: KangaColors.muted,
        });
        this.frame.eventMode = "static";
        this.frame.cursor = "grab";
        this.frame.on("pointerdown", this.onDown, this);
        this.frame.on("wheel", this.onWheel, this);
        this.addChild(this.frame, this.outline, ...this.previews, this.slider, this.hint);
        this.eventMode = "passive";
        this.disposer.add(this.zoom.bind(() => this.draw()));
        this.resize(frameSize + PREVIEW_COLUMN_GAP + LARGE_PREVIEW_SIZE, frameSize + CONTROLS_HEIGHT);
    }

    /** The chosen square, in image pixels. */
    get crop(): CropRect {
        return cropRect(this.image.width, this.image.height, 1, this.zoom.value, this.centre.x, this.centre.y);
    }

    protected override onResize(w: number, _h: number): void {
        const f = this.frameSize;
        let y = 0;
        const previewColumnX = f + PREVIEW_COLUMN_GAP;
        for (let i = 0; i < this.previews.length; i++) {
            elementAt(this.previews, i).position.set(previewColumnX, y);
            y += elementAt(PREVIEW_SIZES, i) + PREVIEW_GAP;
        }
        this.slider.resize(w, SLIDER_HEIGHT);
        this.slider.position.set(0, f + SLIDER_TOP_GAP);
        this.hint.position.set(0, f + HINT_TOP);
        this.draw();
    }

    private fill(g: Graphics, size: number, radius: number): void {
        const c = this.crop;
        const s = size / c.w;
        g.clear()
            .roundRect(0, 0, size, size, radius)
            .fill({
                texture: this.texture,
                matrix: new Matrix(s, 0, 0, s, -c.x * s, -c.y * s),
                textureSpace: "global",
            });
    }

    private draw(): void {
        if (this.texture.destroyed) return;
        const f = this.frameSize;
        this.fill(this.frame, f, FRAME_CORNER_RADIUS);
        this.outline
            .clear()
            .roundRect(0, 0, f, f, FRAME_CORNER_RADIUS)
            .stroke({ width: FRAME_OUTLINE_WIDTH, color: KangaColors.strokeFrom });
        this.previews.forEach((g, i) => {
            const previewSize = elementAt(PREVIEW_SIZES, i);
            this.fill(g, previewSize, Math.round(previewSize * PREVIEW_CORNER_RATIO));
        });
    }

    private onDown(e: FederatedPointerEvent): void {
        if (e.button > 0) return;
        this.drag = { x: e.global.x, y: e.global.y };
        this.frame.cursor = "grabbing";
        this.frame.on("globalpointermove", this.onMove, this);
        const up = () => {
            this.drag = null;
            this.frame.cursor = "grab";
            this.frame.off("globalpointermove", this.onMove, this);
            this.frame.off("pointerup", up);
            this.frame.off("pointerupoutside", up);
        };
        this.frame.on("pointerup", up);
        this.frame.on("pointerupoutside", up);
    }

    private onMove(e: FederatedPointerEvent): void {
        if (!this.drag) return;
        // Global pixels to this frame's pixels (the UI may be scaled).
        const k = this.frame.worldTransform.a || 1;
        const dx = (e.global.x - this.drag.x) / k;
        const dy = (e.global.y - this.drag.y) / k;
        this.drag = { x: e.global.x, y: e.global.y };
        this.centre = panCrop(this.crop, this.frameSize, dx, dy, this.image.width, this.image.height);
        this.draw();
    }

    private onWheel(e: FederatedWheelEvent): void {
        this.zoom.value = this.zoom.value * (e.deltaY < 0 ? WHEEL_ZOOM_FACTOR : 1 / WHEEL_ZOOM_FACTOR);
        e.preventDefault();
    }

    override destroy(): void {
        super.destroy({ children: true });
        this.texture.destroy(true);
    }
}
