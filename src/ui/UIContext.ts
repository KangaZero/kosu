import type { Container, FederatedPointerEvent } from "pixi.js";
import type { UISampleName, UISampleSet } from "@/audio/UISounds";
import type { TapGuard } from "@/ui/TapGuard";
import type { UIComponent } from "@/ui/UIComponent";

/**
 * Services that leaf UI components need without threading them through
 * every constructor: popup layer (dropdowns must escape scroll masks),
 * tooltips, sounds, key routing, the drag guard and the text-entry bridge.
 * Installed once at boot.
 */

export interface UISoundsLike {
    /** `skin`: osu!stable sounds the menu skin may replace the set's sample with. */
    hover(set?: UISampleSet, skin?: readonly string[]): void;
    click(set: UISampleSet, skin?: readonly string[]): void;
    denied(): void;
    typed(): void;
    tick(normalized: number): void;
    play(
        name: UISampleName,
        opts?: { volume?: number; rate?: number; throttle?: number; skin?: readonly string[] | undefined }
    ): boolean;
    /** A sound only the menu skin provides (silent without one). */
    playSkin(names: readonly string[], opts: { volume?: number; rate?: number; throttle: number }): boolean;
    select(): void;
    back(): void;
    toggleOn(): void;
    toggleOff(): void;
    notify(): void;
    error(): void;
}

export interface TooltipHost {
    show(text: string, owner: UIComponent): void;
    hide(owner: UIComponent): void;
}

export interface TextInputHost {
    /** Start routing keyboard/IME text into `sink`; returns a release fn. */
    focus(sink: TextSink): () => void;
    readonly focused: TextSink | null;
    blur(): void;
    /**
     * Mirror a programmatic value/caret change into the native input.
     * `caret` is the moving end of the selection, `anchor` the fixed end.
     */
    sync(value: string, caret: number, anchor: number): void;
    /** Keep native focus on the text input through the current pointer press. */
    holdFocus(): void;
}

export interface TextSink {
    readonly value: string;
    /** Replace the whole value (from IME/proxy input): caret = moving end, anchor = fixed end of the selection. */
    applyInput(value: string, caret: number, anchor: number): void;
    /** Special keys not producing text (Enter, Escape, arrows...). Return true if handled. */
    onSpecialKey(e: KeyboardEvent): boolean;
    onFocusLost(): void;
    readonly multiline?: boolean;
}

/** Handles a raw key press; returns true when it used the key. */
export type KeyConsumer = (event: KeyboardEvent) => boolean;

export interface PopupHost {
    /** Show `menu` in the popup layer over a click-away blocker; `close` runs on a click outside or Back. */
    open(menu: UIComponent, close: () => void): void;
    /** Remove the blocker `open` added (the menu fades itself out). */
    close(menu: UIComponent): void;
}

export interface KeyRouter {
    /** Keys for a control in focus (a hovered slider's arrows), ahead of screens and overlays; returns a release function. */
    popup(consumer: KeyConsumer): () => void;
    /** Every key, ahead of everything (waiting for a key to bind); returns a release function. */
    capture(consumer: KeyConsumer): () => void;
}

export interface UIContextServices {
    popupLayer: Container;
    popups: PopupHost;
    keys: KeyRouter;
    tapGuard: TapGuard;
    tooltips: TooltipHost;
    sounds: UISoundsLike | null;
    textInput: TextInputHost;
    /** Logical (CSS px) viewport size. */
    viewport(): { width: number; height: number };
    /** Current pointer position in logical px. */
    pointer(): { x: number; y: number };
}

let services: UIContextServices | null = null;

export function installUIContext(installed: UIContextServices): void {
    services = installed;
}

export function uiContext(): UIContextServices {
    if (!services) throw new Error("UI context not installed");
    return services;
}

export function uiSounds(): UISoundsLike | null {
    return services?.sounds ?? null;
}

/**
 * A click on a plain display object, with UIComponent's rules: the primary
 * button only, and never the end of a scroll drag.
 */
export function onTap(target: Container, handler: (event: FederatedPointerEvent) => void): void {
    target.on("pointertap", (event: FederatedPointerEvent) => {
        if (event.button > 0 || uiContext().tapGuard.swallows(event)) return;
        handler(event);
    });
}
