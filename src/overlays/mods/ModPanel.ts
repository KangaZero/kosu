import { Container, type FederatedPointerEvent, Graphics, Sprite, type Text, Texture } from "pixi.js";
import { lerpColor, scaleColor } from "@/core/color";
import { tween } from "@/core/Tweener";
import { hasSettings, type ModInfo } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { modCategoryColor } from "@/overlays/mods/ModIcon";
import { menuModIcon, menuSkin } from "@/skin/MenuSkin";
import { icon } from "@/ui/icons";
import { drawSheared, shearedHitArea } from "@/ui/ShearedButton";
import { fitText, label } from "@/ui/text";
import { ColorProvider, Colors, SHEAR, UiColors } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";
import { onTap, uiSounds } from "@/ui/UIContext";

export const MOD_PANEL_HEIGHT = 44;
const RADIUS = 7;
const SWITCH_IDLE = 54;
const SWITCH_EXPANDED = 66;
/** Box a skin's selection-mod-* image is fitted into, on the switch strip. */
const SKIN_ICON_W = 46;
const SKIN_ICON_H = 36;
/** Width (px) a panel starts at, before its column sizes it. */
const INITIAL_WIDTH = 300;
/** Size (px) of the gear (customise) icon. */
const GEAR_ICON_SIZE = 14;
/** Half the side (px) of the gear's square hit area, around its centre. */
const GEAR_HIT_HALF_SIZE = 14;
/** Width (px) kept free at the right of the description for the gear. */
const GEAR_SPACE = 26;
/** Distance (px) from the gear's centre to the panel's right edge, past half the lean. */
const GEAR_RIGHT_INSET = 22;
/** Gap (px) from the switch strip, at mid-lean, to the title and description. */
const TEXT_INDENT = 12;
/** Corner radius (px) of the acronym pill. */
const PILL_CORNER_RADIUS = 5;
/** Text layout (px): title top, gap from title to the extended value, extended value top, description top. */
const TITLE_TOP = 5;
const EXTENDED_GAP = 8;
const EXTENDED_TOP = 7;
const DESCRIPTION_TOP = 25;
/** Opacity (0–1) of a panel incompatible with the current selection. */
const INCOMPATIBLE_ALPHA = 0.55;
/** Tint durations (ms) for a selection change and a hover change. */
const STATE_TINT_DURATION = 200;
const HOVER_TINT_DURATION = 150;
/** How far (0–1) a hovered panel's fills mix toward white. */
const HOVER_LIGHTEN = 0.08;
/** Active colours, as brightness factors (0–1) of the mod-type accent: inner slab and acronym pill. */
const ACTIVE_SLAB_BRIGHTNESS = 0.77;
const ACTIVE_PILL_BRIGHTNESS = 0.3;
/** Acronym colour: how far (0–1) it mixes toward white when active, and its brightness factor (0–1) when idle. */
const ACTIVE_ACRONYM_LIGHTEN = 0.3;
const IDLE_ACRONYM_BRIGHTNESS = 0.8;
/** Tint of a skin's selection-mod-* image while the mod is off. */
const IDLE_SKIN_ICON_TINT = UiColors.modSkinIconIdle;
/** Body scale while pressed, and the press and release durations (ms). */
const PRESSED_SCALE = 0.98;
const PRESS_DURATION = 300;
const RELEASE_DURATION = 500;

/** lazer's mod select uses the green overlay palette. */
export const modColors = new ColorProvider("green");

/**
 * lazer's ModPanel: a sheared row whose left "switch" strip lights up in
 * the mod-type colour when active, with the acronym on a tiny pill and the
 * name + description on an inner slab that turns the accent colour too.
 * All fills are drawn white once and tinted, so state changes only tween
 * tints (the strip width animation redraws one shape).
 */
export class ModPanel extends UIComponent {
    private readonly body = new Container();
    private readonly switchBg = new Graphics();
    private readonly mainBg = new Graphics();
    private readonly pill = new Graphics();
    private readonly acronym: Text;
    /** The menu skin's selection-mod-* image, replacing the acronym pill (osu!stable skins). */
    private readonly skinIcon = new Sprite(Texture.EMPTY);
    private readonly title: Text;
    private readonly desc: Text;
    /** Customised value beside the title (a custom rate's "1.30x"). */
    private readonly extended: Text;
    /** Customisable mods: opens the customisation panel (shown while selected). */
    private readonly gear: Text | null = null;
    private readonly accent: number;
    private active = false;
    private incompatible = false;
    private switchW = SWITCH_IDLE;
    /** Called when the panel is clicked (the overlay toggles the mod). */
    onToggle: (() => void) | null = null;
    /** Called when the gear is clicked (the overlay opens the customisation panel). */
    onCustomise: (() => void) | null = null;

    constructor(readonly mod: ModInfo) {
        super();
        this.accent = modCategoryColor(mod.category);
        this.acronym = label(mod.acronym, { size: 12, weight: "800", color: Colors.white });
        this.acronym.anchor.set(ANCHOR_CENTRE);
        this.title = label(mod.name, { size: 16, weight: "700", color: Colors.white });
        this.desc = label("", { size: 12, weight: "500", color: Colors.white });
        this.extended = label("", { size: 13, weight: "700", color: Colors.white });
        this.skinIcon.anchor.set(ANCHOR_CENTRE);
        this.body.addChild(
            this.switchBg,
            this.mainBg,
            this.pill,
            this.acronym,
            this.skinIcon,
            this.title,
            this.extended,
            this.desc
        );
        if (hasSettings(mod.acronym)) {
            const gear = icon("gear", GEAR_ICON_SIZE, Colors.white);
            this.gear = gear;
            gear.anchor.set(ANCHOR_CENTRE);
            gear.alpha = 0;
            gear.visible = false;
            gear.eventMode = "static";
            gear.cursor = "pointer";
            gear.hitArea = {
                contains: (x: number, y: number) =>
                    Math.abs(x) <= GEAR_HIT_HALF_SIZE && Math.abs(y) <= GEAR_HIT_HALF_SIZE,
            };
            const stop = (e: FederatedPointerEvent) => e.stopPropagation();
            gear.on("pointerdown", stop);
            onTap(gear, (event) => {
                event.stopPropagation();
                if (this.active) this.onCustomise?.();
            });
            this.body.addChild(gear);
        }
        this.addChild(this.body);
        this.tooltip = mod.description;
        // Sounds are the toggle sounds, played by the overlay.
        this.makeInteractive({ sounds: false });
        this.applyColors(0);
        this.resize(INITIAL_WIDTH, MOD_PANEL_HEIGHT);
        this.disposer.add(menuSkin.bind(() => this.applySkinIcon(), true));
    }

    private applySkinIcon(): void {
        const t = menuModIcon(this.mod.acronym);
        this.skinIcon.visible = !!t;
        this.pill.visible = this.acronym.visible = !t;
        this.skinIcon.texture = t?.texture ?? Texture.EMPTY;
        if (t) this.skinIcon.scale.set(Math.min(SKIN_ICON_W / t.texture.width, SKIN_ICON_H / t.texture.height));
    }

    /** lazer's ExtendedIconInformation beside the title ("" at the default configuration). */
    setExtended(text: string): void {
        if (this.extended.text === text) return;
        this.extended.text = text;
        this.drawMain();
    }

    /** Reflect selection + incompatibility with the current selection. */
    setState(active: boolean, incompatible: boolean, incompatibleWith: string): void {
        if (incompatible !== this.incompatible) {
            this.incompatible = incompatible;
            tween(this, { alpha: incompatible ? INCOMPATIBLE_ALPHA : 1 }, { duration: 200 });
        }
        this.tooltip = incompatible
            ? `${this.mod.description}\nIncompatible with ${incompatibleWith}`
            : this.mod.description;
        if (active === this.active) return;
        this.active = active;
        if (this.gear) {
            const gear = this.gear;
            gear.visible = true;
            tween(gear, { alpha: active ? 1 : 0 }, { duration: 200 }).finished.then(() => {
                if (!gear.destroyed && !this.active) gear.visible = false;
            });
        }
        this.applyColors(STATE_TINT_DURATION);
        this.animateSwitch();
    }

    protected override updateHitArea(): void {
        this.hitArea = shearedHitArea(this._w, this._h);
    }

    protected override onResize(w: number, h: number): void {
        this.body.pivot.set(w / 2, h / 2);
        this.body.position.set(w / 2, h / 2);
        drawSheared(this.switchBg.clear(), 0, 0, w, h, RADIUS).fill(Colors.white);
        // Truncate for the expanded strip so the text fits in both states.
        fitText(
            this.desc,
            w - this.textX(SWITCH_EXPANDED) - h * SHEAR - 10 - (this.gear ? GEAR_SPACE : 0),
            this.mod.description
        );
        this.drawMain();
    }

    private textX(switchW: number): number {
        return switchW + (this._h * SHEAR) / 2 + TEXT_INDENT;
    }

    /** Inner slab, pill, acronym and text follow the (animated) switch width. */
    private drawMain(): void {
        const w = this._w,
            h = this._h;
        const shear = h * SHEAR;
        drawSheared(this.mainBg.clear(), this.switchW, 0, w - this.switchW, h, RADIUS).fill(Colors.white);
        const cx = (this.switchW + shear) / 2;
        const pw = 34,
            ph = 18;
        drawSheared(this.pill.clear(), cx - pw / 2, h / 2 - ph / 2, pw, ph, PILL_CORNER_RADIUS, ph * SHEAR).fill(
            Colors.white
        );
        this.acronym.position.set(cx, h / 2);
        this.skinIcon.position.set(cx, h / 2);
        // Text lines step left with the lean.
        const x = this.textX(this.switchW);
        this.title.position.set(x + 2, TITLE_TOP);
        this.extended.position.set(x + 2 + this.title.width + EXTENDED_GAP, EXTENDED_TOP);
        this.desc.position.set(x - 2, DESCRIPTION_TOP);
        this.gear?.position.set(w - shear / 2 - GEAR_RIGHT_INSET, h / 2);
    }

    private animateSwitch(): void {
        const proxy = { w: this.switchW };
        const target = this.active || this.hovered ? SWITCH_EXPANDED : SWITCH_IDLE;
        tween(
            proxy,
            { w: target },
            {
                owner: this,
                duration: 300,
                ease: "OutQuint",
                onUpdate: () => {
                    // The proxy outlives the panel; never redraw destroyed graphics.
                    if (this.destroyed) return;
                    this.switchW = proxy.w;
                    this.drawMain();
                },
            }
        );
    }

    private applyColors(duration: number): void {
        const c = modColors;
        const hover = this.hovered ? HOVER_LIGHTEN : 0;
        const strip = this.active ? this.accent : c.background3;
        const main = this.active ? scaleColor(this.accent, ACTIVE_SLAB_BRIGHTNESS) : c.background2;
        const text = this.active ? c.background6 : Colors.white;
        const set = (target: Graphics | Text, color: number) => {
            if (duration > 0) tweenTint(target, color, duration);
            else target.tint = color;
        };
        set(this.switchBg, lerpColor(strip, Colors.white, hover));
        set(this.mainBg, lerpColor(main, Colors.white, hover));
        set(this.pill, this.active ? scaleColor(this.accent, ACTIVE_PILL_BRIGHTNESS) : c.background6);
        set(
            this.acronym,
            this.active
                ? lerpColor(this.accent, Colors.white, ACTIVE_ACRONYM_LIGHTEN)
                : scaleColor(this.accent, IDLE_ACRONYM_BRIGHTNESS)
        );
        const iconTint = this.active ? Colors.white : IDLE_SKIN_ICON_TINT;
        if (duration > 0) tweenTint(this.skinIcon, iconTint, duration);
        else this.skinIcon.tint = iconTint;
        set(this.title, text);
        set(this.extended, text);
        if (this.gear) set(this.gear, text);
        set(this.desc, this.active ? c.background5 : c.content2);
    }

    protected override onHoverChange(): void {
        this.applyColors(HOVER_TINT_DURATION);
        this.animateSwitch();
    }

    protected override onPressChange(pressed: boolean): void {
        tween(
            this.body,
            { scale: pressed ? PRESSED_SCALE : 1 },
            { duration: pressed ? PRESS_DURATION : RELEASE_DURATION, ease: pressed ? "OutQuint" : "OutElastic" }
        );
    }

    protected override onClick(): void {
        this.onToggle?.();
    }

    /** Play the lazer toggle sound for the new state. */
    static playToggleSound(on: boolean): void {
        if (on) uiSounds()?.toggleOn();
        else uiSounds()?.toggleOff();
    }
}
