import type { FederatedPointerEvent, Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Bindable } from "@/core/Bindable";
import { clamp } from "@/core/math";
import { tween } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import {
    type Action,
    BINDING_SECTIONS,
    bindAction,
    bindingFromEvent,
    bindingLabel,
    captionOf,
    DEFAULT_BINDINGS,
    isModifierCode,
    MAX_BINDINGS_PER_ACTION,
    overridesFor,
    resolveBindings,
} from "@/input/bindings";
import { strings } from "@/localisation";
import { english } from "@/localisation/en";
import { buttonRow, INITIAL_CONTROL_WIDTH, SettingsRow } from "@/overlays/settings/rows";
import type { SubsectionDef } from "@/overlays/settings/types";
import { Box } from "@/ui/Box";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiContext } from "@/ui/UIContext";

const SEP = "\n";
const SLOT_GAP = 6;
const SLOT_MIN_W = 46;
const SLOT_MAX_W = 120;

/** Horizontal space (px) a slot adds around its label when sizing itself. */
const SLOT_LABEL_PADDING = 20;
/** Space (px) kept free around a label squeezed into the widest slot. */
const SLOT_LABEL_FIT_MARGIN = 12;
/** A slot's inset from the top and bottom of its row (px). */
const SLOT_VERTICAL_INSET = 3;
/** Slot background alpha (0–1) at rest and while hovered. */
const SLOT_IDLE_ALPHA = 0.5;
const SLOT_HOVER_ALPHA = 0.7;
/** Label alpha (0–1) on an empty slot that isn't listening. */
const EMPTY_SLOT_LABEL_ALPHA = 0.45;
/** Scale the label pops to when listening stops, before springing back to 1. */
const RELEASE_POP_SCALE = 1.2;
/** Height (px) of a key-binding row's control. */
const BINDING_CONTROL_HEIGHT = 36;
/** The action caption's minimum width and its gap before the leftmost slot (px). */
const CAPTION_MIN_WIDTH = 40;
const CAPTION_SLOT_GAP = 8;

/**
 * One key combination of an action (lazer's KeyButton): click, then press
 * the new combination (modifiers + key, or the middle / side mouse
 * buttons). Esc cancels (except for Back, which it binds); right-click
 * clears the slot.
 */
class BindingSlot extends UIComponent {
    private readonly box = new Box({ color: Colors.black, alpha: SLOT_IDLE_ALPHA, radius: 5 });
    private readonly text: Text;
    binding: string | null = null;
    listening = false;
    onStart: ((slot: BindingSlot) => void) | null = null;
    onClear: ((slot: BindingSlot) => void) | null = null;

    constructor() {
        super();
        this.text = label("", { size: 13, weight: "700" });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.addChild(this.box, this.text);
        this.makeInteractive();
        this.on("rightclick", (e: FederatedPointerEvent) => {
            e.stopPropagation();
            if (this.binding) this.onClear?.(this);
        });
        this.tooltip = strings().settings.bindings.slotTooltip;
    }

    /** Width this slot wants for its label. */
    get preferredWidth(): number {
        return clamp(this.text.width + SLOT_LABEL_PADDING, SLOT_MIN_W, SLOT_MAX_W);
    }

    setBinding(binding: string | null): void {
        this.binding = binding;
        this.refresh();
    }

    setListening(on: boolean): void {
        if (this.listening === on) return;
        this.listening = on;
        this.box.setBorder(on ? { width: 2, color: KangaColors.strokeFrom } : undefined);
        this.refresh();
        if (!on) {
            this.text.scale.set(RELEASE_POP_SCALE);
            tween(this.text, { scale: 1 }, { duration: 300, ease: "OutElastic" });
        }
    }

    private refresh(): void {
        const shown = this.listening
            ? strings().settings.bindings.pressKey
            : this.binding
              ? bindingLabel(this.binding)
              : "+";
        this.text.text = shown;
        fitText(this.text, SLOT_MAX_W - SLOT_LABEL_FIT_MARGIN, shown);
        this.text.alpha = this.binding || this.listening ? 1 : EMPTY_SLOT_LABEL_ALPHA;
    }

    protected override onResize(w: number, h: number): void {
        this.box.resize(w, h);
        this.text.position.set(w / 2, h / 2);
    }

    protected override onHoverChange(hovered: boolean): void {
        this.box.alpha = hovered ? SLOT_HOVER_ALPHA : SLOT_IDLE_ALPHA;
    }

    protected override onClick(): void {
        this.onStart?.(this);
    }
}

/** lazer's KeyBindingRow: the action's name, then its bindings as buttons (plus an empty slot to add one). */
export class ActionBindControl extends UIComponent {
    private readonly caption: Text;
    private readonly slots: BindingSlot[] = [];
    private release: (() => void) | null = null;
    private active: BindingSlot | null = null;

    constructor(
        private readonly game: Game,
        private readonly action: Action
    ) {
        super();
        this.caption = label(captionOf(action), { size: 15, weight: "500" });
        this.caption.anchor.set(0, ANCHOR_CENTRE);
        this.addChild(this.caption);
        for (let i = 0; i < MAX_BINDINGS_PER_ACTION; i++) {
            const slot = new BindingSlot();
            slot.onStart = (s) => this.start(s);
            slot.onClear = (s) => this.write(this.slots.indexOf(s), null);
            this.slots.push(slot);
            this.addChild(slot);
        }
        this.disposer.add(game.settings.keyBindings.bind(() => this.refresh(), true));
        this.resize(INITIAL_CONTROL_WIDTH, BINDING_CONTROL_HEIGHT);
    }

    private refresh(): void {
        const list = this.game.input.bindings[this.action];
        this.slots.forEach((s, i) => {
            s.setBinding(list[i] ?? null);
            // Bound slots, then one empty slot to add another.
            s.visible = i <= list.length;
        });
        this.layout();
    }

    private start(slot: BindingSlot): void {
        if (this.active === slot) {
            this.cancel();
            return;
        }
        this.cancel();
        this.active = slot;
        slot.setListening(true);
        this.layout();
        this.release = uiContext().keys.capture((event) => {
            if (isModifierCode(event.code)) return true; // wait for the key itself
            if (
                event.code === "Escape" &&
                !event.ctrlKey &&
                !event.altKey &&
                !event.shiftKey &&
                this.action !== "back"
            ) {
                this.cancel();
                return true;
            }
            this.write(this.slots.indexOf(slot), bindingFromEvent(event));
            this.cancel();
            return true;
        });
    }

    /** Stop waiting for a key (the panel closed, or another slot was clicked). */
    cancel(): void {
        this.release?.();
        this.release = null;
        const a = this.active;
        this.active = null;
        a?.setListening(false);
        this.layout();
    }

    private write(slot: number, binding: string | null): void {
        const s = this.game.settings;
        const { bindings, displaced } = bindAction(this.game.input.bindings, this.action, slot, binding);
        s.keyBindings.value = overridesFor(bindings);
        if (binding && displaced.length) {
            this.game.notifications.info(
                strings().settings.bindings.unbound(bindingLabel(binding), displaced.map(captionOf))
            );
        }
    }

    protected override onResize(): void {
        this.layout();
    }

    private layout(): void {
        if (!this.slots.length) return;
        const w = this._w,
            h = this._h;
        let x = w;
        for (let i = this.slots.length - 1; i >= 0; i--) {
            const s = elementAt(this.slots, i);
            if (!s.visible) continue;
            const sw = s.preferredWidth;
            x -= sw;
            s.resize(sw, h - SLOT_VERTICAL_INSET * 2);
            s.position.set(x, SLOT_VERTICAL_INSET);
            x -= SLOT_GAP;
        }
        this.caption.position.set(0, h / 2);
        fitText(this.caption, Math.max(CAPTION_MIN_WIDTH, x - CAPTION_SLOT_GAP), captionOf(this.action));
    }

    override destroy(options?: Parameters<UIComponent["destroy"]>[0]): void {
        this.release?.();
        super.destroy(options);
    }
}

/**
 * The action's bindings as one restorable value (joined), so the settings
 * row's restore-default pill shows while they differ from lazer's defaults.
 */
function actionBindable(game: Game, action: Action): { bindable: Bindable<string>; dispose: () => void } {
    const s = game.settings.keyBindings;
    const b = new Bindable(DEFAULT_BINDINGS[action].join(SEP));
    let syncing = false;
    const off = s.bind((v) => {
        syncing = true;
        b.value = resolveBindings(v)[action].join(SEP);
        syncing = false;
    }, true);
    const offB = b.bind((v) => {
        if (syncing) return;
        const next = resolveBindings(s.value);
        next[action] = v ? v.split(SEP) : [];
        s.value = overridesFor(next);
    });
    return {
        bindable: b,
        dispose: () => {
            off();
            offB();
        },
    };
}

export function actionBindRow(game: Game, action: Action, keywords: string): SettingsRow {
    const control = new ActionBindControl(game, action);
    const { bindable, dispose } = actionBindable(game, action);
    const row = new SettingsRow(control, `${captionOf(action)} key binding hotkey shortcut`, bindable, { keywords });
    row.onPanelHide = () => control.cancel();
    row.on("destroyed", dispose);
    return row;
}

/** lazer's global key binding sections, plus "reset all". */
export function actionBindingSubsections(game: Game): SubsectionDef[] {
    const text = strings().settings.bindings;
    const subsections: SubsectionDef[] = BINDING_SECTIONS.map((section) => {
        const title = text.sections[section.scope];
        return {
            title: text.sectionTitle(title),
            // English scope names stay searchable in every language, like the rows' keywords.
            rows: section.actions.map((entry) =>
                actionBindRow(
                    game,
                    entry.action,
                    `${title} ${english.settings.bindings.sections[section.scope]} ${entry.keywords ?? ""}`
                )
            ),
        };
    });
    elementAt(subsections, subsections.length - 1).rows.push(
        buttonRow(
            text.resetAll,
            () => {
                game.settings.keyBindings.value = {};
                game.notifications.info(text.resetDone);
            },
            { icon: "rotate", keywords: "restore default hotkeys shortcuts" }
        )
    );
    return subsections;
}
