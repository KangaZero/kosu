import { Assets, BufferImageSource, Texture } from "pixi.js";
import { canvasTexture } from "@/graphics/canvasTexture";
import { BALL_SIZE, makeSliderBallData } from "@/skin/ballData";

const BASE = import.meta.env.BASE_URL;
/** Generated shape textures (px): the circle, ring, glow and hexagon-outline squares, and the triangle (equilateral, rounded height). */
const SHAPE_TEXTURE_SIZE = 256;
const TRIANGLE_TEXTURE_HEIGHT = 222;
const RING_STROKE_WIDTH = 16;
/** Generated outline hexagon (pointy top): its stroke width (px), and its number of corners. */
const HEXAGON_STROKE_WIDTH = 14;
const HEXAGON_CORNERS = 6;
/** The glow's gradient stop where it has faded to 45% (fraction of the radius). */
const GLOW_FALLOFF_STOP = 0.35;
/** Fade ramp textures (px): the length the ramp runs and the thickness across it. */
const RAMP_TEXTURE_LENGTH = 256;
const RAMP_TEXTURE_THICKNESS = 4;
/** Flashlight texture size (px), and how far out (fraction of the radius) its hole stays fully clear. */
const FLASHLIGHT_TEXTURE_SIZE = 512;
const FLASHLIGHT_CLEAR_STOP = 0.7;

/**
 * kosu's own UI textures: procedurally generated shapes (drawn once with
 * Canvas 2D for clean anti-aliased edges, then uploaded), the default
 * menu background and the Venera bitmap font.
 *
 * Only the generated textures exist before the intro: the intro shows no
 * background (it is fully dimmed) and Venera is a gameplay/results font,
 * so their downloads wait until after the first screen (loadDeferred).
 */
export class Skin {
    readonly generated = new Map<string, Texture>();
    defaultBackground: Texture = Texture.EMPTY;
    private background: Promise<Texture> | null = null;
    private deferred: Promise<void> | null = null;

    load(): void {
        this.generate();
    }

    /** The default menu background (the main menu needs it first). Idempotent. */
    loadBackground(): Promise<Texture> {
        this.background ??= Assets.load<Texture>(`${BASE}assets/skin/defaultbg.jpg`)
            .catch(() => Texture.EMPTY)
            .then((t) => (this.defaultBackground = t));
        return this.background;
    }

    /** The default background and Venera; resolves once both settled. Idempotent. */
    loadDeferred(): Promise<void> {
        this.deferred ??= Promise.all([
            this.loadBackground(),
            Assets.load(`${BASE}assets/fonts/venera.fnt`).catch((e) => console.warn("venera font failed to load", e)),
        ]).then(() => undefined);
        return this.deferred;
    }

    /** Generated texture by name (e.g. "sliderb.png"). */
    get(name: string): Texture {
        return this.generated.get(name) ?? Texture.EMPTY;
    }

    has(name: string): boolean {
        return this.generated.has(name);
    }

    tex(name: GeneratedTexture): Texture {
        return this.generated.get(name) ?? Texture.WHITE;
    }

    private generate(): void {
        const ball = makeSliderBallData();
        this.generated.set("sliderb.png", premultipliedTexture(ball.data, BALL_SIZE, BALL_SIZE));

        this.generated.set(
            "triangle",
            canvasTexture(SHAPE_TEXTURE_SIZE, TRIANGLE_TEXTURE_HEIGHT, (g, w, h) => {
                g.beginPath();
                g.moveTo(w / 2, 1);
                g.lineTo(w - 1, h - 1);
                g.lineTo(1, h - 1);
                g.closePath();
                g.fillStyle = "#fff";
                g.fill();
            })
        );
        this.generated.set(
            "hexagonOutline",
            canvasTexture(SHAPE_TEXTURE_SIZE, SHAPE_TEXTURE_SIZE, (context, width) => {
                const centre = width / 2;
                const radius = centre - HEXAGON_STROKE_WIDTH / 2 - 1;
                context.beginPath();
                for (let corner = 0; corner < HEXAGON_CORNERS; corner++) {
                    // Start at the top corner (−90°) and go clockwise.
                    const angle = -Math.PI / 2 + (corner * 2 * Math.PI) / HEXAGON_CORNERS;
                    context.lineTo(centre + radius * Math.cos(angle), centre + radius * Math.sin(angle));
                }
                context.closePath();
                context.lineJoin = "round";
                context.lineWidth = HEXAGON_STROKE_WIDTH;
                context.strokeStyle = "#fff";
                context.stroke();
            })
        );
        this.generated.set(
            "circle",
            canvasTexture(SHAPE_TEXTURE_SIZE, SHAPE_TEXTURE_SIZE, (g, w) => {
                g.beginPath();
                g.arc(w / 2, w / 2, w / 2 - 1, 0, Math.PI * 2);
                g.fillStyle = "#fff";
                g.fill();
            })
        );
        this.generated.set(
            "ring",
            canvasTexture(SHAPE_TEXTURE_SIZE, SHAPE_TEXTURE_SIZE, (g, w) => {
                g.beginPath();
                g.arc(w / 2, w / 2, w / 2 - 10, 0, Math.PI * 2);
                g.lineWidth = RING_STROKE_WIDTH;
                g.strokeStyle = "#fff";
                g.stroke();
            })
        );
        this.generated.set(
            "glow",
            canvasTexture(SHAPE_TEXTURE_SIZE, SHAPE_TEXTURE_SIZE, (g, w) => {
                const grad = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
                grad.addColorStop(0, "rgba(255,255,255,1)");
                grad.addColorStop(GLOW_FALLOFF_STOP, "rgba(255,255,255,0.45)");
                grad.addColorStop(1, "rgba(255,255,255,0)");
                g.fillStyle = grad;
                g.fillRect(0, 0, w, w);
            })
        );
        // Horizontal/vertical alpha ramps for fades and panel shading.
        this.generated.set(
            "fadeRight",
            canvasTexture(RAMP_TEXTURE_LENGTH, RAMP_TEXTURE_THICKNESS, (g, w, h) => {
                const grad = g.createLinearGradient(0, 0, w, 0);
                grad.addColorStop(0, "rgba(255,255,255,1)");
                grad.addColorStop(1, "rgba(255,255,255,0)");
                g.fillStyle = grad;
                g.fillRect(0, 0, w, h);
            })
        );
        this.generated.set(
            "fadeDown",
            canvasTexture(RAMP_TEXTURE_THICKNESS, RAMP_TEXTURE_LENGTH, (g, w, h) => {
                const grad = g.createLinearGradient(0, 0, 0, h);
                grad.addColorStop(0, "rgba(255,255,255,1)");
                grad.addColorStop(1, "rgba(255,255,255,0)");
                g.fillStyle = grad;
                g.fillRect(0, 0, w, h);
            })
        );
        // Flashlight: transparent hole with a soft rim in an opaque field.
        this.generated.set(
            "flashlight",
            canvasTexture(FLASHLIGHT_TEXTURE_SIZE, FLASHLIGHT_TEXTURE_SIZE, (g, w) => {
                const grad = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
                grad.addColorStop(0, "rgba(0,0,0,0)");
                grad.addColorStop(FLASHLIGHT_CLEAR_STOP, "rgba(0,0,0,0)");
                grad.addColorStop(1, "rgba(0,0,0,1)");
                g.fillStyle = grad;
                g.fillRect(0, 0, w, w);
            })
        );
    }
}

export type GeneratedTexture =
    | "triangle"
    | "hexagonOutline"
    | "circle"
    | "ring"
    | "glow"
    | "fadeRight"
    | "fadeDown"
    | "flashlight"
    | "sliderb.png";

function premultipliedTexture(data: Uint8Array, width: number, height: number): Texture {
    return new Texture({
        // RGBA bytes: Pixi's default BGRA format would swap channels on WebGPU.
        source: new BufferImageSource({
            resource: data,
            width,
            height,
            alphaMode: "premultiplied-alpha",
            format: "rgba8unorm",
        }),
    });
}
