import { Container, type FederatedPointerEvent, Graphics, Sprite, type Text, Texture } from "pixi.js";
import { lerpColor } from "@/core/color";
import { tween } from "@/core/Tweener";
import { hasSettings, type ModInfo, modDescription } from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { modCategoryColor } from "@/overlays/mods/ModIcon";
import { menuModIcon, menuSkin } from "@/skin/MenuSkin";
import { Box, drawRoundedRect } from "@/ui/Box";
import { icon } from "@/ui/icons";
import { fitText, label } from "@/ui/text";
import { Colors, hoveredColor, KangaColors, UiColors } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";
import { onTap, uiSounds } from "@/ui/UIContext";

export const MOD_PANEL_HEIGHT = 44;
const RADIUS = 7;
const SWITCH_IDLE = 54;
const SWITCH_EXPANDED = 66;
/** Box a skin's selection-mod-* image is fitted into, on the acronym tile. */
const SKIN_ICON_W = 46;
const SKIN_ICON_H = 36;
/** Width (px) a panel starts at, before its column sizes it. */
const INITIAL_WIDTH = 300;
/** Width (px) of the card's outline. */
const CARD_BORDER_WIDTH = 1;
/** Width (px) of the ring in the category colour around a selected mod. */
const SELECTED_RING_WIDTH = 1.5;
/** How far (0–1) a selected mod's card mixes toward the category colour. */
const SELECTED_CARD_MIX = 0.2;
/** How far (0–1) an unselected mod's acronym tile mixes from the card toward the category colour. */
const ACRONYM_TILE_MIX = 0.16;
/** Size (px) of the gear (customise) icon. */
const GEAR_ICON_SIZE = 14;
/** Half the side (px) of the gear's square hit area, around its centre. */
const GEAR_HIT_HALF_SIZE = 14;
/** Width (px) kept free at the right of the description for the gear. */
const GEAR_SPACE = 26;
/** Distance (px) from the gear's centre to the panel's right edge. */
const GEAR_RIGHT_INSET = 22;
/** Gap (px) from the acronym tile to the title and description. */
const TEXT_INDENT = 12;
/** Space (px) kept free at the right of the description. */
const DESCRIPTION_RIGHT_PADDING = 10;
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
/** Tint of a skin's selection-mod-* image while the mod is off. */
const IDLE_SKIN_ICON_TINT = UiColors.modSkinIconIdle;
/** Body scale while pressed, and the press and release durations (ms). */
const PRESSED_SCALE = 0.98;
const PRESS_DURATION = 300;
const RELEASE_DURATION = 500;

/**
 * lazer's ModPanel as a kosu card: an acronym tile on the left tinted with
 * the mod-type colour, then the name and description. Selecting it fills
 * the tile, mixes the card toward the mod-type colour and rings it in that
 * colour; the tile widens on hover and while selected. Fills are drawn
 * white once and tinted, so state changes only tween tints (the tile's
 * width animation redraws one shape).
 */
export class ModPanel extends UIComponent {
    private readonly body = new Container();
    private readonly card = new Box({
        color: KangaColors.card,
        radius: RADIUS,
        border: { width: CARD_BORDER_WIDTH, color: KangaColors.border },
    });
    private readonly tile = new Graphics();
    private readonly ring = new Graphics();
    private readonly acronym: Text;
    /** The menu skin's selection-mod-* image, replacing the acronym (osu!stable skins). */
    private readonly skinIcon = new Sprite(Texture.EMPTY);
    private readonly title: Text;
    private readonly description: Text;
    /** Customised value beside the title (a custom rate's "1.30x"). */
    private readonly extended: Text;
    /** Customisable mods: opens the customisation panel (shown while selected). */
    private readonly gear: Text | null = null;
    private readonly accent: number;
    private active = false;
    private incompatible = false;
    private tileWidth = SWITCH_IDLE;
    /** Called when the panel is clicked (the overlay toggles the mod). */
    onToggle: (() => void) | null = null;
    /** Called when the gear is clicked (the overlay opens the customisation panel). */
    onCustomise: (() => void) | null = null;

    constructor(readonly mod: ModInfo) {
        super();
        this.accent = modCategoryColor(mod.category);
        this.acronym = label(mod.acronym, { size: 12, weight: "800", color: Colors.white });
        this.acronym.anchor.set(ANCHOR_CENTRE);
        this.title = label(mod.name, { size: 16, weight: "700", color: KangaColors.foreground });
        this.description = label("", { size: 12, weight: "500", color: KangaColors.muted });
        this.extended = label("", { size: 13, weight: "700", color: KangaColors.foreground });
        this.skinIcon.anchor.set(ANCHOR_CENTRE);
        this.ring.tint = this.accent;
        this.ring.alpha = 0;
        this.body.addChild(
            this.card,
            this.tile,
            this.ring,
            this.acronym,
            this.skinIcon,
            this.title,
            this.extended,
            this.description
        );
        if (hasSettings(mod.acronym)) {
            const gear = icon("gear", GEAR_ICON_SIZE, KangaColors.foreground);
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
            const stop = (event: FederatedPointerEvent) => event.stopPropagation();
            gear.on("pointerdown", stop);
            onTap(gear, (event) => {
                event.stopPropagation();
                if (this.active) this.onCustomise?.();
            });
            this.body.addChild(gear);
        }
        this.addChild(this.body);
        this.tooltip = modDescription(mod.acronym);
        // Sounds are the toggle sounds, played by the overlay.
        this.makeInteractive({ sounds: false });
        this.applyColors(0);
        this.resize(INITIAL_WIDTH, MOD_PANEL_HEIGHT);
        this.disposer.add(menuSkin.bind(() => this.applySkinIcon(), true));
    }

    private applySkinIcon(): void {
        const skinIcon = menuModIcon(this.mod.acronym);
        this.skinIcon.visible = !!skinIcon;
        this.acronym.visible = !skinIcon;
        this.skinIcon.texture = skinIcon?.texture ?? Texture.EMPTY;
        if (skinIcon)
            this.skinIcon.scale.set(
                Math.min(SKIN_ICON_W / skinIcon.texture.width, SKIN_ICON_H / skinIcon.texture.height)
            );
    }

    /** lazer's ExtendedIconInformation beside the title ("" at the default configuration). */
    setExtended(text: string): void {
        if (this.extended.text === text) return;
        this.extended.text = text;
        this.drawMain();
    }

    /** Reflect selection + incompatibility with the current selection (`incompatibleWith`: the clashing mods' names). */
    setState(active: boolean, incompatibleWith: readonly string[]): void {
        const incompatible = incompatibleWith.length > 0;
        if (incompatible !== this.incompatible) {
            this.incompatible = incompatible;
            tween(this, { alpha: incompatible ? INCOMPATIBLE_ALPHA : 1 }, { duration: 200 });
        }
        const description = modDescription(this.mod.acronym);
        this.tooltip = incompatible ? strings().mods.select.incompatible(description, incompatibleWith) : description;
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

    protected override onResize(width: number, height: number): void {
        this.body.pivot.set(width / 2, height / 2);
        this.body.position.set(width / 2, height / 2);
        this.card.resize(width, height);
        const ringInset = SELECTED_RING_WIDTH / 2;
        this.ring
            .clear()
            .roundRect(
                ringInset,
                ringInset,
                width - SELECTED_RING_WIDTH,
                height - SELECTED_RING_WIDTH,
                RADIUS - ringInset
            )
            .stroke({ width: SELECTED_RING_WIDTH, color: Colors.white });
        // Truncate for the expanded tile so the text fits in both states.
        fitText(
            this.description,
            width - this.textX(SWITCH_EXPANDED) - DESCRIPTION_RIGHT_PADDING - (this.gear ? GEAR_SPACE : 0),
            modDescription(this.mod.acronym)
        );
        this.drawMain();
    }

    private textX(tileWidth: number): number {
        return tileWidth + TEXT_INDENT;
    }

    /** Tile, acronym and text follow the (animated) tile width. */
    private drawMain(): void {
        const width = this._w,
            height = this._h;
        // Inside the card's outline, rounded on the left like the card.
        drawRoundedRect(
            this.tile.clear(),
            CARD_BORDER_WIDTH,
            CARD_BORDER_WIDTH,
            this.tileWidth - CARD_BORDER_WIDTH,
            height - CARD_BORDER_WIDTH * 2,
            RADIUS - CARD_BORDER_WIDTH,
            "left"
        ).fill(Colors.white);
        const tileCentreX = this.tileWidth / 2;
        this.acronym.position.set(tileCentreX, height / 2);
        this.skinIcon.position.set(tileCentreX, height / 2);
        const textX = this.textX(this.tileWidth);
        this.title.position.set(textX, TITLE_TOP);
        this.extended.position.set(textX + this.title.width + EXTENDED_GAP, EXTENDED_TOP);
        this.description.position.set(textX, DESCRIPTION_TOP);
        this.gear?.position.set(width - GEAR_RIGHT_INSET, height / 2);
    }

    private animateSwitch(): void {
        const proxy = { width: this.tileWidth };
        const target = this.active || this.hovered ? SWITCH_EXPANDED : SWITCH_IDLE;
        tween(
            proxy,
            { width: target },
            {
                owner: this,
                duration: 300,
                ease: "OutQuint",
                onUpdate: () => {
                    // The proxy outlives the panel; never redraw destroyed graphics.
                    if (this.destroyed) return;
                    this.tileWidth = proxy.width;
                    this.drawMain();
                },
            }
        );
    }

    /** Card fill: mixed toward the mod-type colour while selected, then toward the brand while hovered. */
    private cardColor(): number {
        const base = this.active ? lerpColor(KangaColors.card, this.accent, SELECTED_CARD_MIX) : KangaColors.card;
        return this.hovered ? hoveredColor(base) : base;
    }

    private applyColors(duration: number): void {
        const setTint = (target: Graphics | Text | Sprite, color: number) => {
            if (duration > 0) tweenTint(target, color, duration);
            else target.tint = color;
        };
        setTint(this.card.g, this.cardColor());
        setTint(this.tile, this.active ? this.accent : lerpColor(KangaColors.card, this.accent, ACRONYM_TILE_MIX));
        setTint(this.acronym, this.active ? KangaColors.background : this.accent);
        setTint(this.skinIcon, this.active ? Colors.white : IDLE_SKIN_ICON_TINT);
        const ringAlpha = this.active ? 1 : 0;
        if (duration > 0) tween(this.ring, { alpha: ringAlpha }, { duration });
        else this.ring.alpha = ringAlpha;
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
