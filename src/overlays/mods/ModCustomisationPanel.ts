import { Container, type FederatedPointerEvent, Graphics, type Text } from "pixi.js";
import { Bindable, BindableNumber } from "@/core/Bindable";
import { tween, tweener } from "@/core/Tweener";
import {
    type DifficultySettingDef,
    type DifficultyStat,
    extendedLimitsOn,
    formatSetting,
    MODS,
    type ModAcronym,
    type ModSet,
    type ModSettingDef,
    type ModSettingValue,
    modInfo,
    modSetting,
    modSettingDefs,
    modSettingText,
    settingRange,
} from "@/gameplay/mods";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { modCategoryColor } from "@/overlays/mods/ModIcon";
import { Box } from "@/ui/Box";
import { Checkbox } from "@/ui/Checkbox";
import { icon } from "@/ui/icons";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { Slider } from "@/ui/Slider";
import { label } from "@/ui/text";
import { Colors, HOVERED_CARD_COLOR, KangaColors } from "@/ui/theme";
import { tweenTint, UIComponent } from "@/ui/UIComponent";

/** lazer's ModCustomisationPanel constants. */
export const CUSTOMISATION_PANEL_WIDTH = 400;
const HEADER_HEIGHT = 42;
const CONTENT_PADDING = 20;
const BORDER = 1;
const RADIUS = 10;
/** ModCustomisationSection flow: 40 between sections, 8 between rows, title + 4. */
const SECTION_SPACING = 40;
const ROW_SPACING = 8;
const SECTION_LEFT = 7;
/** A section's title row height (px), and the extra gap (px) after it before the first setting row. */
const SECTION_TITLE_HEIGHT = 28;
const SECTION_TITLE_GAP = 4;
/** Distance (px) from the panel's right edge to a section's tiny switch. */
const SWITCH_RIGHT_INSET = 27;
/** Extra space (px) under the last section, before the content padding. */
const SECTIONS_BOTTOM_GAP = 5;
/** SettingsItem side margins inside a section. */
const ROW_MARGIN = 20;
/** FocusGrabbingContainer: collapse once the pointer stays this far out for this long. */
const COLLAPSE_GRACE_TIME = 180;
const COLLAPSE_GRACE_POSITION = 40;
/** Slider value a difficulty override shows while unset and no beatmap difficulty is known. */
const FALLBACK_DIFFICULTY_VALUE = 5;
/** Header opacity (0–1) while no selected mod can be customised, and its fade duration (ms). */
const DISABLED_HEADER_ALPHA = 0.5;
const ENABLED_FADE_DURATION = 300;
/** Body shadow: downward offset (px) and extra corner radius (px) beyond the body's. */
const SHADOW_OFFSET_Y = 5;
const SHADOW_EXTRA_RADIUS = 5;
/** Extra height (px) the content mask reaches below the body. */
const MASK_OVERHANG = 30;
/** Downward nudge (px) of the acronym on a tiny switch. */
const TINY_SWITCH_TEXT_NUDGE = 0.5;
/** Header layout (px): chevron icon size, side padding for the title and chevron, and the chevron centre's extra inset. */
const CHEVRON_SIZE = 16;
const HEADER_SIDE_PADDING = 20;
const CHEVRON_CENTRE_INSET = 8;
/** Duration (ms) of the header's hover and expanded/collapsed tint change. */
const HEADER_TINT_DURATION = 200;
/** Opacity (0–1) of the white flash when the header becomes enabled. */
const ENABLE_FLASH_ALPHA = 0.4;

export type CustomisationState = "collapsed" | "expanded" | "expandedByMod";

type SettingControl = { def: ModSettingDef; bindable: Bindable<boolean> | BindableNumber; row: Slider | Checkbox };

/** The selected beatmap's own difficulty, shown by settings that override it while unset. */
export type BeatmapDifficultyValues = Readonly<Record<DifficultyStat, number>>;

/**
 * lazer's ModCustomisationPanel: a "Customise" header at the top right of
 * mod select that expands (on hover, or from a panel's gear) into a list
 * of the selected mods' settings, one section per mod with its sliders
 * and toggles. It is disabled (greyed, with a tooltip) when no selected mod
 * has settings, collapses again when the pointer leaves it for a moment
 * (unless it was opened from a mod), and on Back or a click elsewhere.
 * Changes go out through `onSettingChanged`; `sync` reflects the selection.
 */
export class ModCustomisationPanel extends UIComponent {
    private readonly header: CustomisationHeader;
    private readonly content = new Container();
    private readonly contentBg = new Graphics();
    private readonly contentMask = new Graphics();
    private readonly scroll = new ScrollContainer();
    private readonly sections = new Container();
    private controls = new Map<string, SettingControl>();
    private sectionsKey = "";
    private sectionsHeight = 0;
    private _state: CustomisationState = "collapsed";
    private shownHeight = HEADER_HEIGHT;
    private maxHeight = 400;
    private collapseTimer = COLLAPSE_GRACE_TIME;
    private pointer: { x: number; y: number } | null = null;
    private customisable = false;
    private mods: ModSet | null = null;
    private beatmapDifficulty: BeatmapDifficultyValues | null = null;
    /** Controls are being set from the selection (not user changes). */
    private syncing = false;
    /** A setting was changed by the user. */
    onSettingChanged: ((acronym: ModAcronym, key: string, value: ModSettingValue) => void) | null = null;
    /** The panel expanded or collapsed (the overlay dims its columns). */
    onStateChanged: ((state: CustomisationState) => void) | null = null;

    constructor() {
        super();
        this.header = new CustomisationHeader();
        this.header.onActivate = () => {
            if (!this.customisable) return;
            this.state = this._state === "collapsed" ? "expanded" : "collapsed";
        };
        this.header.onHovered = () => {
            if (this.customisable && this._state === "collapsed") this.state = "expanded";
        };
        this.scroll.content.addChild(this.sections);
        this.content.addChild(this.contentBg, this.scroll, this.contentMask);
        this.content.mask = this.contentMask;
        this.content.alpha = 0;
        this.content.visible = false;
        // Clicks inside the content never reach the overlay's click-away blocker.
        this.content.eventMode = "static";
        this.addChild(this.content, this.header);
        this.eventMode = "static";
        this.on("globalpointermove", (e: FederatedPointerEvent) => (this.pointer = this.toLocal(e.global)));
        this.onFrame((dt) => this.update(dt));
        this.setCustomisable(false);
        this.resize(CUSTOMISATION_PANEL_WIDTH, HEADER_HEIGHT);
    }

    get state(): CustomisationState {
        return this._state;
    }

    set state(next: CustomisationState) {
        const v = this.customisable ? next : "collapsed";
        if (v === this._state) return;
        this._state = v;
        this.collapseTimer = COLLAPSE_GRACE_TIME;
        this.header.setExpanded(v !== "collapsed");
        this.animate();
        this.onStateChanged?.(v);
    }

    get expanded(): boolean {
        return this._state !== "collapsed";
    }

    /** Tallest the panel may grow (the space above the footer). */
    setMaxHeight(h: number): void {
        this.maxHeight = Math.max(HEADER_HEIGHT, h);
        this.layoutContent(false);
    }

    /**
     * Reflect the selection: rebuild the sections when the set of
     * customisable selected mods changes (collapsing, like lazer's
     * updateMods) and otherwise just update the controls' values.
     */
    sync(mods: ModSet): void {
        this.mods = mods;
        const list = MODS.map((m) => m.acronym).filter((a) => mods.has(a) && modSettingDefs(a).length > 0);
        const key = list.join(",");
        if (key !== this.sectionsKey) {
            this.sectionsKey = key;
            this.state = "collapsed";
            this.rebuild(list, mods);
            this.setCustomisable(list.length > 0);
        }
        this.syncing = true;
        try {
            for (const [id, control] of [...this.controls]) {
                const [a, k] = id.split(".") as [ModAcronym, string];
                let c = control;
                if (c.def.kind === "difficulty") {
                    // "Extended limits" widens the slider (lazer's DifficultyBindable extents).
                    const r = settingRange(c.def, extendedLimitsOn(mods, a));
                    const b = c.bindable as BindableNumber;
                    if (b.min !== r.min || b.max !== r.max) c = this.replaceControl(a, c, mods);
                }
                const v = modSetting(mods, a, k);
                if (c.def.kind === "toggle") (c.bindable as Bindable<boolean>).value = v === true;
                else if (c.def.kind === "difficulty")
                    (c.bindable as BindableNumber).value = this.difficultyValue(c.def, v);
                else (c.bindable as BindableNumber).value = Number(v);
            }
        } finally {
            this.syncing = false;
        }
    }

    /**
     * The selected beatmap's CS/AR/OD/HP: Difficulty Adjust's sliders show
     * them until changed (lazer's DifficultyBindable.ReadCurrentFromDifficulty).
     */
    setBeatmapDifficulty(d: BeatmapDifficultyValues | null): void {
        this.beatmapDifficulty = d ? { cs: d.cs, ar: d.ar, od: d.od, hp: d.hp } : null;
        if (this.mods) this.sync(this.mods);
    }

    /** A difficulty override's slider value: the override, else the beatmap's own value. */
    private difficultyValue(def: DifficultySettingDef, v: ModSettingValue | null): number {
        if (typeof v === "number") return v;
        return this.beatmapDifficulty?.[def.stat] ?? FALLBACK_DIFFICULTY_VALUE;
    }

    /** Swap a control for a fresh one (a slider whose range changed), in place. */
    private replaceControl(a: ModAcronym, old: SettingControl, mods: ModSet): SettingControl {
        const parent = old.row.parent;
        const next = this.createControl(a, old.def, mods);
        next.row.resize(old.row.w, next.row.h);
        next.row.position.copyFrom(old.row.position);
        if (parent) parent.addChildAt(next.row, parent.getChildIndex(old.row));
        old.row.destroy({ children: true });
        return next;
    }

    /** Open from a mod panel's gear (lazer's ExpandedByMod: no auto-collapse). */
    expandByMod(): void {
        if (this.customisable) this.state = "expandedByMod";
    }

    /** True while one of the panel's sliders is being dragged. */
    get dragging(): boolean {
        for (const c of this.controls.values()) if (c.row instanceof Slider && c.row.pressed) return true;
        return this.scroll.isDragging;
    }

    private setCustomisable(customisable: boolean): void {
        this.customisable = customisable;
        this.header.setEnabledLook(customisable);
        tween(this.header, { alpha: customisable ? 1 : DISABLED_HEADER_ALPHA }, { duration: ENABLED_FADE_DURATION });
    }

    private rebuild(list: ModAcronym[], mods: ModSet): void {
        for (const c of this.sections.removeChildren()) c.destroy({ children: true });
        this.controls.clear();
        const rowW = CUSTOMISATION_PANEL_WIDTH - SECTION_LEFT - ROW_MARGIN * 2;
        let y = CONTENT_PADDING;
        list.forEach((a, i) => {
            if (i > 0) y += SECTION_SPACING;
            const section = new Container();
            section.y = y;
            // Title row: name on the left, the mod's tiny switch on the right.
            const title = label(modInfo(a).name, { size: 20, weight: "600", color: KangaColors.foreground });
            title.anchor.set(0, ANCHOR_CENTRE);
            title.position.set(SECTION_LEFT + ROW_MARGIN, SECTION_TITLE_HEIGHT / 2);
            const pill = tinySwitch(a);
            pill.position.set(
                CUSTOMISATION_PANEL_WIDTH - SWITCH_RIGHT_INSET - pill.width,
                SECTION_TITLE_HEIGHT / 2 - pill.height / 2
            );
            section.addChild(title, pill);
            let sy = SECTION_TITLE_HEIGHT + SECTION_TITLE_GAP + ROW_SPACING;
            for (const def of modSettingDefs(a)) {
                const control = this.createControl(a, def, mods);
                control.row.resize(rowW, control.row.h);
                control.row.position.set(SECTION_LEFT + ROW_MARGIN, sy);
                section.addChild(control.row);
                sy += control.row.h + ROW_SPACING;
            }
            y += sy - ROW_SPACING;
            this.sections.addChild(section);
        });
        this.sectionsHeight = list.length ? y + SECTIONS_BOTTOM_GAP + CONTENT_PADDING : 0;
        this.scroll.contentHeight = this.sectionsHeight;
        this.scroll.scrollTo(0, false);
        this.layoutContent(false);
    }

    private createControl(a: ModAcronym, def: ModSettingDef, mods: ModSet): SettingControl {
        const id = `${a}.${def.key}`;
        let control: SettingControl;
        if (def.kind === "toggle") {
            const b = new Bindable<boolean>(def.default);
            b.value = modSetting(mods, a, def.key) === true;
            const text = modSettingText(def);
            const row = new Checkbox(text.caption, b);
            row.tooltip = text.description;
            b.bind((v) => this.onSettingChanged?.(a, def.key, v));
            control = { def, bindable: b, row };
        } else if (def.kind === "difficulty") {
            // Unset until moved: the slider sits at the beatmap's value meanwhile.
            const r = settingRange(def, extendedLimitsOn(mods, a));
            const b = new BindableNumber(r.min, r.min, r.max, def.precision);
            b.value = this.difficultyValue(def, modSetting(mods, a, def.key));
            const text = modSettingText(def);
            const row = new Slider(text.caption, b, {
                format: (value) => formatSetting(def, value),
                keyStep: def.precision,
            });
            row.tooltip = text.description;
            b.bind((v) => {
                if (!this.syncing) this.onSettingChanged?.(a, def.key, v);
            });
            control = { def, bindable: b, row };
        } else {
            const b = new BindableNumber(def.default, def.min, def.max, def.precision);
            b.value = Number(modSetting(mods, a, def.key));
            const row = new Slider(modSettingText(def).caption, b, {
                format: (value) => formatSetting(def, value),
                keyStep: def.precision,
            });
            b.bind((v) => this.onSettingChanged?.(a, def.key, v));
            control = { def, bindable: b, row };
        }
        this.controls.set(id, control);
        return control;
    }

    /** Expanded height: header + content, capped by the space available. */
    private get targetHeight(): number {
        if (!this.expanded) return HEADER_HEIGHT;
        return Math.min(this.maxHeight, HEADER_HEIGHT + BORDER * 2 + this.sectionsHeight);
    }

    private animate(): void {
        tweener.kill(this.content);
        const proxy = { h: this.shownHeight };
        tween(
            proxy,
            { h: this.targetHeight },
            {
                owner: this,
                duration: 400,
                ease: "OutQuint",
                onUpdate: () => {
                    if (this.destroyed) return;
                    this.shownHeight = proxy.h;
                    this.drawContent();
                },
            }
        );
        if (this.expanded) {
            this.content.visible = true;
            tween(this.content, { alpha: 1 }, { duration: 120, ease: "OutQuint" });
        } else {
            tween(this.content, { alpha: 0 }, { duration: 400, ease: "OutSine" }).finished.then(() => {
                if (!this.destroyed && !this.expanded) this.content.visible = false;
            });
        }
    }

    private layoutContent(animated: boolean): void {
        if (animated) this.animate();
        else {
            this.shownHeight = this.targetHeight;
            this.drawContent();
        }
    }

    private drawContent(): void {
        const w = CUSTOMISATION_PANEL_WIDTH;
        const h = Math.max(HEADER_HEIGHT, this.shownHeight);
        // Shadow, then the card with its outline.
        this.contentBg
            .clear()
            .roundRect(0, SHADOW_OFFSET_Y, w, h, RADIUS + SHADOW_EXTRA_RADIUS)
            .fill({ color: Colors.black, alpha: 0.25 })
            .roundRect(0, 0, w, h, RADIUS)
            .fill(KangaColors.border)
            .roundRect(BORDER, BORDER, w - BORDER * 2, h - BORDER * 2, RADIUS - BORDER)
            .fill(KangaColors.card);
        this.contentMask
            .clear()
            .roundRect(0, 0, w, h + MASK_OVERHANG, RADIUS)
            .fill(Colors.white);
        const viewH = Math.max(0, Math.min(this.sectionsHeight, this.maxHeight - HEADER_HEIGHT - BORDER * 2));
        this.scroll.position.set(0, HEADER_HEIGHT + BORDER);
        this.scroll.resize(w, viewH);
        this.content.hitArea = { contains: (x: number, y: number) => x >= 0 && x <= w && y >= 0 && y <= h };
    }

    /** FocusGrabbingContainer.Update: hover-opened panels close once the pointer wanders off. */
    private update(dt: number): void {
        if (this._state !== "expanded") return;
        const p = this.pointer;
        const h = this.shownHeight;
        const g = COLLAPSE_GRACE_POSITION;
        const inside = !!p && p.x >= -g && p.x <= CUSTOMISATION_PANEL_WIDTH + g && p.y >= -g && p.y <= h + g;
        if (!inside && !this.dragging) {
            if (this.collapseTimer <= 0) this.state = "collapsed";
            this.collapseTimer -= dt;
        } else {
            this.collapseTimer = COLLAPSE_GRACE_TIME;
        }
    }

    /** The full panel rectangle in local space (for click-away tests). */
    containsLocal(x: number, y: number): boolean {
        return x >= 0 && x <= CUSTOMISATION_PANEL_WIDTH && y >= 0 && y <= Math.max(HEADER_HEIGHT, this.shownHeight);
    }
}

/** lazer's ModSwitchTiny at 0.5 scale: the acronym on a small pill in the mod colour. */
function tinySwitch(a: ModAcronym): Container {
    const c = new Container();
    const color = modCategoryColor(modInfo(a).category);
    const text = label(a, { size: 11, weight: "800", color: KangaColors.background });
    text.anchor.set(ANCHOR_CENTRE);
    const w = 36,
        h = 18;
    c.addChild(new Graphics().roundRect(0, 0, w, h, h / 2).fill(color), text);
    text.position.set(w / 2, h / 2 + TINY_SWITCH_TEXT_NUDGE);
    return c;
}

/**
 * lazer's ModCustomisationHeader as a kosu card: "Customise" with a chevron
 * that flips when expanded. The card mixes toward the brand while hovered
 * or expanded, and flashes when it becomes enabled.
 */
class CustomisationHeader extends UIComponent {
    private readonly card = new Box({
        color: KangaColors.card,
        radius: RADIUS,
        border: { width: BORDER, color: KangaColors.border },
    });
    private readonly flash = new Graphics();
    private readonly title: Text;
    private readonly chevron: Text;
    private expanded = false;
    private enabledLook = false;
    onHovered: (() => void) | null = null;

    constructor() {
        super();
        this.title = label(strings().mods.customisation.title, {
            size: 20,
            weight: "600",
            color: KangaColors.foreground,
        });
        this.title.anchor.set(0, ANCHOR_CENTRE);
        this.chevron = icon("chevronDown", CHEVRON_SIZE, KangaColors.foreground);
        this.chevron.anchor.set(ANCHOR_CENTRE);
        this.flash.alpha = 0;
        this.flash.blendMode = "add";
        this.addChild(this.card, this.flash, this.title, this.chevron);
        this.makeInteractive({ sounds: false });
        this.resize(CUSTOMISATION_PANEL_WIDTH, HEADER_HEIGHT);
    }

    protected override onResize(width: number, height: number): void {
        this.card.resize(width, height);
        this.flash
            .clear()
            .roundRect(0, 0, width, height, RADIUS)
            .fill({ color: Colors.white, alpha: ENABLE_FLASH_ALPHA });
        this.title.position.set(HEADER_SIDE_PADDING, height / 2);
        this.chevron.position.set(width - HEADER_SIDE_PADDING - CHEVRON_CENTRE_INSET, height / 2);
    }

    setExpanded(expanded: boolean): void {
        this.expanded = expanded;
        tween(this.chevron.scale, { y: expanded ? -1 : 1 }, { duration: 300, ease: "OutQuint" });
        this.applyCardColor();
    }

    /** Card fill: mixed toward the brand while expanded, or hovered while enabled. */
    private applyCardColor(): void {
        const lit = this.expanded || (this.hovered && this.enabledLook);
        tweenTint(this.card.g, lit ? HOVERED_CARD_COLOR : KangaColors.card, HEADER_TINT_DURATION);
    }

    setEnabledLook(enabled: boolean): void {
        this.tooltip = enabled ? null : strings().mods.customisation.disabled;
        if (enabled && !this.enabledLook) {
            // lazer's backgroundFlash: in over 150 ms, out over 350 ms.
            tweener.kill(this.flash);
            this.flash.alpha = 0;
            tween(this.flash, { alpha: 1 }, { duration: 150, ease: "OutQuad" }).finished.then(() => {
                if (!this.destroyed) tween(this.flash, { alpha: 0 }, { duration: 350, ease: "OutQuad" });
            });
        }
        this.enabledLook = enabled;
        if (!enabled && this.expanded) this.setExpanded(false);
        else this.applyCardColor();
    }

    protected override onHoverChange(hovered: boolean): void {
        this.applyCardColor();
        if (hovered) this.onHovered?.();
    }
}
