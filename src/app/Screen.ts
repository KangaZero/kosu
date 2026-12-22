import type { Game } from "@/app/Game";
import type { BusyReason } from "@/app/Profile";
import { Signal } from "@/core/Signal";
import { elementAt } from "@/core/typeHelpers";
import type { Action } from "@/input/bindings";
import { KeyPriority } from "@/input/InputManager";
import { UIComponent } from "@/ui/UIComponent";

/** Screen transition fades (ms): entering or resuming, exiting, and being suspended by a pushed screen. */
const ENTER_FADE_MS = 300;
const EXIT_FADE_MS = 200;
const SUSPEND_FADE_MS = 250;

/**
 * A full-screen step of the game flow (menu, song select, gameplay...).
 * Lifecycle mirrors osu-framework's Screen:
 *
 *   push(B) while A is current:  A.onSuspending(B) → B.onEntering(A)
 *   B.exit():                     B.onExiting(A)   → A.onResuming(B)
 *
 * Transition methods start their own animations; `onExiting` returns how
 * long the stack should keep the screen alive before destroying it.
 */
export abstract class Screen extends UIComponent {
    game!: Game;
    /** The stack this screen is on; null until pushed (a prepared player waits off the stack). */
    stack: ScreenStack | null = null;

    /** Hide the toolbar while this screen is current. */
    readonly hideToolbar: boolean = false;
    /** Show the menu cursor (gameplay draws its own). */
    readonly showMenuCursor: boolean = true;
    /** Hide the menu cursor after keyboard input until the mouse moves (lazer's song select). */
    readonly hideMenuCursorOnNonMouseInput: boolean = false;
    /** The screen itself takes clicks (full-screen hit area), not just its children. */
    readonly catchesClicks: boolean = false;
    /** Overlays (settings, listing) may be opened over this screen. */
    readonly allowOverlays: boolean = true;
    /** Why the local user can't be switched or removed while this screen is up, or null when they can. */
    readonly userBusyReason: BusyReason | null = null;

    /** lazer's LocalUserPlaying: the player is aiming (what confining the mouse "during gameplay" means). */
    get localUserPlaying(): boolean {
        return false;
    }

    private keyOff: (() => void) | null = null;

    get isCurrent(): boolean {
        return this.stack?.current === this;
    }

    /**
     * Called once before first entering, with the game wired up. The stack runs it before the
     * screen's first resize, update or transition, so fields set here may be declared with `!:`.
     */
    load(): void {}

    onEntering(_previous: Screen | null): void {
        this.alpha = 0;
        this.fadeIn(ENTER_FADE_MS);
    }

    /** Return ms to wait before removal, or `false` to block the exit. */
    onExiting(_next: Screen | null): number | false {
        this.fadeOut(EXIT_FADE_MS);
        return EXIT_FADE_MS;
    }

    onSuspending(_next: Screen): void {
        this.fadeOut(SUSPEND_FADE_MS);
    }

    onResuming(_previous: Screen): void {
        this.visible = true;
        this.fadeIn(ENTER_FADE_MS);
    }

    update(_dt: number): void {}

    /** Key routing while current; return true if consumed. */
    onKey(_e: KeyboardEvent, _action: Action | null): boolean {
        return false;
    }

    onKeyUp(_e: KeyboardEvent): void {}

    push(screen: Screen): void {
        this.requireStack().push(screen);
    }

    exit(): void {
        this.requireStack().exit(this);
    }

    private requireStack(): ScreenStack {
        if (!this.stack) throw new Error(`${this.constructor.name} is not on a screen stack`);
        return this.stack;
    }

    /** @internal */
    attachKeys(off: () => void): void {
        this.keyOff?.();
        this.keyOff = off;
    }

    /** @internal */
    detachKeys(): void {
        this.keyOff?.();
        this.keyOff = null;
    }
}

export class ScreenStack {
    readonly screens: Screen[] = [];
    readonly changed = new Signal<[current: Screen | null, previous: Screen | null]>();
    private width = 0;
    private height = 0;

    constructor(private readonly game: Game) {}

    get current(): Screen | null {
        return this.screens[this.screens.length - 1] ?? null;
    }

    push(screen: Screen): void {
        const prev = this.current;
        screen.game = this.game;
        screen.stack = this;
        screen.load();
        screen.resize(this.width, this.height);
        this.game.app.screenLayer.addChild(screen);
        this.screens.push(screen);
        if (prev) {
            prev.detachKeys();
            prev.onSuspending(screen);
        }
        this.activate(screen);
        screen.onEntering(prev);
        this.changed.emit(screen, prev);
    }

    /** Exit `screen` and everything above it. */
    exit(screen: Screen): void {
        const idx = this.screens.indexOf(screen);
        if (idx === -1) return;
        // Exit screens above first (without resume transitions in between).
        while (this.screens.length - 1 > idx) this.removeTop(true);
        if (this.screens.length <= 1) return; // never exit the root screen
        this.removeTop(false);
    }

    /** Make `screen` current by exiting everything above it. */
    makeCurrent(screen: Screen): void {
        const idx = this.screens.indexOf(screen);
        if (idx === -1 || idx === this.screens.length - 1) return;
        this.exit(elementAt(this.screens, idx + 1));
    }

    private removeTop(silent: boolean): void {
        const top = elementAt(this.screens, this.screens.length - 1);
        const next = this.screens[this.screens.length - 2] ?? null;
        const wait = top.onExiting(next);
        if (wait === false && !silent) return;
        this.screens.pop();
        top.detachKeys();
        const ms = typeof wait === "number" ? wait : 0;
        setTimeout(() => {
            if (!top.destroyed) top.destroy({ children: true });
        }, ms);
        top.eventMode = "none";
        if (next && !silent) {
            this.activate(next);
            next.onResuming(top);
        }
        this.changed.emit(this.current, top);
    }

    private activate(screen: Screen): void {
        screen.eventMode = screen.catchesClicks ? "static" : "passive";
        screen.attachKeys(
            this.game.input.pushKeyHandler(
                (e, action) => screen.onKey(e, action),
                KeyPriority.screen,
                (e) => screen.onKeyUp(e)
            )
        );
    }

    resize(width: number, height: number): void {
        this.width = width;
        this.height = height;
        for (const s of this.screens) s.resize(width, height);
    }

    update(dt: number): void {
        // Suspended screens may still be fading; update all live ones.
        for (const s of this.screens) if (s.visible) s.update(dt);
    }
}
