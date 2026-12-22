import { type BitmapText, Container, Graphics, Sprite } from "pixi.js";
import { Easing } from "@/core/easing";
import { damp } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { fallbackBackgroundTexture, fallbackKeyTexture } from "@/gameplay/hud/keyOverlayFallback";
import { LegacyFont, LegacySpriteText } from "@/gameplay/hud/SpriteText";
import { GAMEPLAY_BUTTONS, type GameplayButton } from "@/gameplay/input/GameplayInput";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import type { KeyOverlayStyle } from "@/settings/Settings";
import type { SkinTexture } from "@/skin/LegacySkin";
import type { SkinChain } from "@/skin/SkinChain";
import { counterText } from "@/ui/text";
import { Colors, PlayColors } from "@/ui/theme";

const SIZE = 40;
const GAP = 6;
const KEY_COLOR = PlayColors.keyCounterKey;
const MOUSE_COLOR = PlayColors.keyCounterMouse;
/** Gap between the counter column and the screen's right edge, HUD units. */
const RIGHT_MARGIN = 8;
/** Half-life of a key's light fading after release, ms. */
const LIGHT_FADE_HALF_LIFE = 40;
/** Light changes (0–1) smaller than this skip the redraw. */
const LIGHT_REDRAW_EPSILON = 0.005;
/** Fraction of its size a fully lit key shrinks by. */
const PRESSED_SHRINK = 0.08;
/** Key box corner radius. */
const KEY_CORNER_RADIUS = 6;
/** Above this light level (0–1) the box fills with the key's colour instead of black. */
const LIT_FILL_THRESHOLD = 0.01;
/** Above this light level (0–1) the label turns black. */
const LABEL_INVERT_THRESHOLD = 0.5;
/** Box fill alpha (0–1) unlit, plus this much more when fully lit. */
const FILL_ALPHA = 0.35;
const FILL_ALPHA_LIT_GAIN = 0.5;
/** Box outline alpha (0–1) unlit, plus this much more when fully lit. */
const OUTLINE_ALPHA = 0.6;
const OUTLINE_ALPHA_LIT_GAIN = 0.4;

interface KeyDef {
    name: string;
    /** Physical buttons feeding this counter. */
    buttons: readonly GameplayButton[];
    color: number;
}

/** Counter layouts: stable shows every physical button, lazer one per action. */
const LAYOUTS: Record<KeyOverlayStyle, KeyDef[]> = {
    stable: [
        { name: "K1", buttons: ["K1"], color: KEY_COLOR },
        { name: "K2", buttons: ["K2"], color: KEY_COLOR },
        { name: "M1", buttons: ["M1"], color: MOUSE_COLOR },
        { name: "M2", buttons: ["M2"], color: MOUSE_COLOR },
    ],
    // lazer's RulesetInputManager attaches one counter per OsuAction, so Z
    // and left mouse both drive the first one, X and right mouse the second.
    lazer: [
        { name: "K1", buttons: ["K1", "M1"], color: KEY_COLOR },
        { name: "K2", buttons: ["K2", "M2"], color: KEY_COLOR },
    ],
};

/**
 * Press counting shared by both key overlays. A combined action is
 * pressed once however many of its buttons go down; a press while it is
 * already held doesn't count again. Display only: judgement never reads it.
 */
export class KeyTracker {
    readonly counts: number[];
    private lastDown: Partial<Record<GameplayButton, boolean>> = {};
    private lastCounts: Partial<Record<GameplayButton, number>> = {};
    private primed = false;

    constructor(readonly defs: readonly KeyDef[]) {
        this.counts = defs.map(() => 0);
    }

    /** Runs every frame: plain loops, so no arrays or closures are made per call. */
    update(down: Record<GameplayButton, boolean>, counts: Record<GameplayButton, number>): void {
        for (let i = 0; i < this.defs.length; i++) {
            const buttons = elementAt(this.defs, i).buttons;
            if (!this.primed) {
                // (Re)built mid-play: start from the totals so far.
                let highest = 0;
                for (const button of buttons) highest = Math.max(highest, counts[button]);
                this.counts[i] = highest;
                continue;
            }
            let presses = 0;
            let held = false;
            for (const button of buttons) {
                presses = Math.max(presses, counts[button] - (this.lastCounts[button] ?? counts[button]));
                held ||= this.lastDown[button] === true;
            }
            if (presses > 0)
                this.counts[i] = elementAt(this.counts, i) + (held && buttons.length > 1 ? presses - 1 : presses);
        }
        this.primed = true;
        for (const button of GAMEPLAY_BUTTONS) {
            this.lastCounts[button] = counts[button];
            this.lastDown[button] = down[button];
        }
    }

    isDown(i: number, down: Record<GameplayButton, boolean>): boolean {
        for (const button of elementAt(this.defs, i).buttons) if (down[button]) return true;
        return false;
    }
}

/** What HUDOverlay needs from a key overlay. */
export interface KeyOverlay extends Container {
    setStyle(style: KeyOverlayStyle): void;
    update(dt: number, down: Record<GameplayButton, boolean>, counts: Record<GameplayButton, number>): void;
    /** Place the overlay for a w×h screen; `unit` is the HUD's own scale, `legacyUnit` lazer's 1024×768 one. */
    place(w: number, h: number, unit: number, legacyUnit: number): void;
    /** Its box in its own units (for the layout editor). */
    box(): { x: number; y: number; w: number; h: number };
}

interface Key {
    box: Graphics;
    label: BitmapText;
    color: number;
    name: string;
    lit: number;
    shown: number;
    dirty: boolean;
}

/**
 * kosu's key overlay (right edge). "stable" style: K1 K2 M1 M2 boxes;
 * "lazer" style: two action counters where keyboard and mouse are
 * combined (a press counts once, like lazer's unique action bindings).
 */
export class KeyCounter extends Container implements KeyOverlay {
    private keys: Key[] = [];
    private tracker!: KeyTracker;
    private style: KeyOverlayStyle | null = null;

    constructor(style: KeyOverlayStyle) {
        super();
        this.eventMode = "none";
        this.setStyle(style);
    }

    setStyle(style: KeyOverlayStyle): void {
        if (style === this.style) return;
        this.style = style;
        for (const c of this.removeChildren()) c.destroy({ children: true });
        this.tracker = new KeyTracker(LAYOUTS[style]);
        this.keys = LAYOUTS[style].map((def, i) => {
            const box = new Graphics();
            const label = counterText(def.name, { size: 14 });
            label.anchor.set(ANCHOR_CENTRE);
            const c = new Container();
            c.y = i * (SIZE + GAP);
            label.position.set(SIZE / 2, SIZE / 2);
            c.addChild(box, label);
            this.addChild(c);
            return { box, label, color: def.color, name: def.name, lit: 0, shown: -1, dirty: true };
        });
    }

    get stackHeight(): number {
        return this.keys.length * SIZE + (this.keys.length - 1) * GAP;
    }

    box(): { x: number; y: number; w: number; h: number } {
        return { x: 0, y: 0, w: SIZE, h: this.stackHeight };
    }

    place(w: number, h: number, unit: number): void {
        const s = Math.min(1, unit);
        this.scale.set(s);
        this.position.set(w - SIZE * s - RIGHT_MARGIN * unit, h / 2 - (this.stackHeight * s) / 2);
    }

    update(dt: number, down: Record<GameplayButton, boolean>, counts: Record<GameplayButton, number>): void {
        this.tracker.update(down, counts);
        this.keys.forEach((k, i) => {
            const count = elementAt(this.tracker.counts, i);
            const target = this.tracker.isDown(i, down) ? 1 : 0;
            const lit = target > k.lit ? target : damp(k.lit, target, LIGHT_FADE_HALF_LIFE, dt);
            const changed = k.dirty || Math.abs(lit - k.lit) > LIGHT_REDRAW_EPSILON || k.shown !== count;
            k.lit = lit;
            k.dirty = false;
            if (k.shown !== count) {
                k.shown = count;
                k.label.text = count > 0 ? String(count) : k.name;
            }
            if (!changed) return;
            const scale = 1 - PRESSED_SHRINK * lit;
            const inset = (SIZE * (1 - scale)) / 2;
            k.box
                .clear()
                .roundRect(inset, inset, SIZE * scale, SIZE * scale, KEY_CORNER_RADIUS)
                .fill({
                    color: lit > LIT_FILL_THRESHOLD ? k.color : Colors.black,
                    alpha: FILL_ALPHA + FILL_ALPHA_LIT_GAIN * lit,
                })
                .roundRect(inset, inset, SIZE * scale, SIZE * scale, KEY_CORNER_RADIUS)
                .stroke({ width: 2, color: Colors.white, alpha: OUTLINE_ALPHA + OUTLINE_ALPHA_LIT_GAIN * lit });
            k.label.tint = lit > LABEL_INVERT_THRESHOLD ? Colors.black : Colors.white;
        });
    }
}

/** lazer's LegacyKeyCounterDisplay active colours: keys, then mouse buttons. */
const LEGACY_ACTIVE_TOP = PlayColors.legacyKeyActiveTop;
const LEGACY_ACTIVE_BOTTOM = PlayColors.legacyKeyActiveBottom;
const LEGACY_KEY_SIZE = 46;
const LEGACY_SPACING = 1.2;
const LEGACY_TOP = 7.35;
const LEGACY_TRANSITION = 160;
/** The background strip's stretch along the key column. */
const LEGACY_BACKGROUND_STRETCH = 1.05;
/** The display's top-right sits this far above the screen's middle right, lazer units. */
const LEGACY_TOP_ABOVE_MIDDLE = 64;
/** A pressed key's scale. */
const LEGACY_PRESSED_SCALE = 0.8;
/** Key name and count size, lazer's LegacyKeyCounter (OsuFont size 15). */
const LEGACY_TEXT_SIZE = 15;
/** What a key's count reads before its first press. */
const INITIAL_COUNT = "0";
/** Sprite tint that leaves the texture's colours as they are. */
const NO_TINT = Colors.white;

/** A key's press count: the skin's scoreentry font when it has one (lazer's LegacyFont.ScoreEntry), else kosu's. */
interface KeyCount {
    view: Container;
    show(text: string): void;
}

/** The count in the skin's scoreentry glyphs, centred on the key and tinted InputOverlayText. */
function scoreEntryCount(font: LegacyFont, colour: number): KeyCount {
    const text = new LegacySpriteText(font);
    text.tint = colour;
    const show = (value: string): void => {
        text.text = value;
        text.pivot.set(text.textWidth / 2, text.textHeight / 2);
    };
    show(INITIAL_COUNT);
    return { view: text, show };
}

/** The count in kosu's font, for skins without scoreentry glyphs. */
function fallbackCount(colour: number): KeyCount {
    const text = counterText(INITIAL_COUNT, { size: LEGACY_TEXT_SIZE, color: colour });
    text.anchor.set(ANCHOR_CENTRE);
    return {
        view: text,
        show: (value) => {
            text.text = value;
        },
    };
}

interface LegacyKey {
    holder: Container;
    sprite: Sprite;
    name: BitmapText;
    count: KeyCount;
    down: boolean;
    activatedOnce: boolean;
    /** Scale transform start (from → to over 160 ms, Easing.Out). */
    from: number;
    to: number;
    at: number;
    textAt: number;
    active: number;
}

/**
 * lazer's LegacyKeyCounterDisplay, for skins with inputoverlay-key and
 * inputoverlay-background: the background strip rotated 90° down the
 * right edge (stretched 1.05×), 46-unit keys stacked 1.2 apart from 7.35
 * down, the whole display's top-right 64 units above the screen's middle
 * right. A press shrinks the key to 0.8 (160 ms, Out) and tints it
 * yellow (keys) or pink (mouse buttons); the first press swaps the key's
 * name for its count. Text is the skin's InputOverlayText colour (black
 * by default). In the legacy HUD layout a skin without the images gets
 * kosu-drawn ones (keyOverlayFallback), so it always has this overlay.
 */
export class LegacyKeyCounter extends Container implements KeyOverlay {
    private readonly bgSprite = new Sprite();
    private readonly flow = new Container();
    private keys: LegacyKey[] = [];
    private tracker!: KeyTracker;
    private style: KeyOverlayStyle | null = null;
    private clock = 0;
    private measured: { x: number; y: number; w: number; h: number } | null = null;

    /**
     * The skin's key overlay. Outside the legacy layout, null when no skin
     * in the chain has both images (use kosu's); in it, missing images
     * are kosu's stand-ins.
     */
    static create(chain: SkinChain, style: KeyOverlayStyle, legacyLayout: boolean): LegacyKeyCounter | null {
        let key = chain.texture("inputoverlay-key");
        let bg = chain.texture("inputoverlay-background");
        if (legacyLayout) {
            key ??= fallbackKeyTexture();
            bg ??= fallbackBackgroundTexture();
        }
        if (!key || !bg) return null;
        const font = new LegacyFont(chain, "scoreEntry");
        return new LegacyKeyCounter(key, bg, style, chain.config("inputOverlayText"), font.glyph("0") ? font : null);
    }

    private constructor(
        private readonly keyTex: SkinTexture,
        bg: SkinTexture,
        style: KeyOverlayStyle,
        private readonly textColour: number,
        private readonly scoreEntryFont: LegacyFont | null
    ) {
        super();
        this.eventMode = "none";
        this.bgSprite.texture = bg.texture;
        this.bgSprite.scale.set(LEGACY_BACKGROUND_STRETCH * bg.scale, bg.scale);
        this.bgSprite.rotation = Math.PI / 2;
        this.bgSprite.x = 1;
        this.flow.y = LEGACY_TOP;
        this.addChild(this.bgSprite, this.flow);
        this.setStyle(style);
    }

    setStyle(style: KeyOverlayStyle): void {
        if (style === this.style) return;
        this.style = style;
        for (const c of this.flow.removeChildren()) c.destroy({ children: true });
        this.measured = null;
        const defs = LAYOUTS[style];
        this.tracker = new KeyTracker(defs);
        this.keys = defs.map((def, i) => {
            const holder = new Container();
            holder.position.set(-LEGACY_KEY_SIZE / 2, i * (LEGACY_KEY_SIZE + LEGACY_SPACING) + LEGACY_KEY_SIZE / 2);
            const sprite = new Sprite(this.keyTex.texture);
            sprite.anchor.set(ANCHOR_CENTRE);
            sprite.scale.set(this.keyTex.scale);
            const name = counterText(def.name, { size: LEGACY_TEXT_SIZE, color: this.textColour });
            name.anchor.set(ANCHOR_CENTRE);
            const count = this.scoreEntryFont
                ? scoreEntryCount(this.scoreEntryFont, this.textColour)
                : fallbackCount(this.textColour);
            count.view.alpha = 0;
            holder.addChild(sprite, name, count.view);
            this.flow.addChild(holder);
            const active =
                def.buttons.every((b) => b === "M1" || b === "M2") || (style === "stable" && i >= 2)
                    ? LEGACY_ACTIVE_BOTTOM
                    : LEGACY_ACTIVE_TOP;
            return {
                holder,
                sprite,
                name,
                count,
                down: false,
                activatedOnce: false,
                from: 1,
                to: 1,
                at: -1e9,
                textAt: -1e9,
                active,
            };
        });
    }

    box(): { x: number; y: number; w: number; h: number } {
        if (!this.measured) {
            const b = this.getLocalBounds();
            this.measured = { x: b.x, y: b.y, w: Math.max(1, b.width), h: Math.max(1, b.height) };
        }
        return this.measured;
    }

    place(w: number, h: number, _unit: number, lu: number): void {
        this.scale.set(lu);
        this.position.set(w, h / 2 - LEGACY_TOP_ABOVE_MIDDLE * lu);
    }

    update(dt: number, down: Record<GameplayButton, boolean>, counts: Record<GameplayButton, number>): void {
        this.clock += dt;
        const now = this.clock;
        this.tracker.update(down, counts);
        this.keys.forEach((k, i) => {
            const isDown = this.tracker.isDown(i, down);
            if (isDown !== k.down) {
                k.down = isDown;
                k.from = k.holder.scale.x;
                k.to = isDown ? LEGACY_PRESSED_SCALE : 1;
                k.at = now;
                k.sprite.tint = isDown ? k.active : NO_TINT;
                if (isDown) {
                    k.count.show(String(this.tracker.counts[i]));
                    if (!k.activatedOnce) {
                        k.activatedOnce = true;
                        k.textAt = now;
                    }
                }
            }
            const t = Math.min(1, (now - k.at) / LEGACY_TRANSITION);
            k.holder.scale.set(k.from + (k.to - k.from) * Easing.Out(t));
            if (k.activatedOnce) {
                const f = Easing.Out(Math.min(1, (now - k.textAt) / LEGACY_TRANSITION));
                k.name.alpha = 1 - f;
                k.count.view.alpha = f;
            }
        });
    }
}
