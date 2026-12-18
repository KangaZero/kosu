import { Easing, type EasingFn, type EasingName } from "@/core/easing";
import { isRecord, typedKeys } from "@/core/typeHelpers";

/**
 * Property tween engine for UI animation (osu-framework "transforms").
 *
 * Gameplay visuals are NOT driven by this: they are computed analytically
 * from the audio clock every frame so they stay exact under pause/seek.
 * UI motion (menus, overlays, buttons) uses wall-clock tweens instead.
 *
 * Starting a tween on a property that is already tweening replaces the
 * old tween for that property only (later instruction wins, like
 * osu-framework's transform clearing), so hover in/out spam is safe.
 */
export interface TweenOptions {
    duration?: number;
    ease?: EasingName | EasingFn;
    delay?: number;
    onUpdate?: (progress: number) => void;
    onComplete?: () => void;
    /**
     * Stops the tween once destroyed. Use it when the target is a plain
     * proxy object whose callbacks draw into a display object.
     */
    owner?: { destroyed?: boolean };
}

/** Pixi's ObservablePoint, as far as a tween needs it. */
interface TweenPoint {
    x: number;
    y: number;
    set(x: number, y?: number): void;
}

/** A display object's points, which the point props below read and write. */
interface PointTarget {
    readonly scale: TweenPoint;
    readonly pivot: TweenPoint;
    readonly skew: TweenPoint;
}

interface PointAccess {
    read(target: PointTarget): number;
    write(target: PointTarget, value: number): void;
}

/** Props that animate one axis (or both, for `scale`) of a display object's point. */
const POINT_PROPS = {
    scale: {
        read: (target) => target.scale.x,
        write: (target, value) => target.scale.set(value, value),
    },
    scaleX: {
        read: (target) => target.scale.x,
        write: (target, value) => {
            target.scale.x = value;
        },
    },
    scaleY: {
        read: (target) => target.scale.y,
        write: (target, value) => {
            target.scale.y = value;
        },
    },
    pivotX: {
        read: (target) => target.pivot.x,
        write: (target, value) => {
            target.pivot.x = value;
        },
    },
    pivotY: {
        read: (target) => target.pivot.y,
        write: (target, value) => {
            target.pivot.y = value;
        },
    },
    skewX: {
        read: (target) => target.skew.x,
        write: (target, value) => {
            target.skew.x = value;
        },
    },
} satisfies Record<string, PointAccess>;

type PointProp = keyof typeof POINT_PROPS;

/**
 * A target `tween()` can animate the props named `Key` on: a number under each
 * plain prop, plus a display object's points when a point prop is named.
 */
export type Tweenable<Key extends string> = Record<Exclude<Key, PointProp>, number> &
    ([Extract<Key, PointProp>] extends [never] ? unknown : PointTarget);

/** Smallest delay that still waits for the next update: a zero delay finishes inside `to()`. */
const NEXT_UPDATE_DELAY_MS = 1e-6;

function isPointProp(prop: string): prop is PointProp {
    return Object.hasOwn(POINT_PROPS, prop);
}

function isPlainProp<Key extends string>(prop: Key): prop is Exclude<Key, PointProp> {
    return !isPointProp(prop);
}

function isTweenPoint<Value>(value: Value): value is Value & TweenPoint {
    return (
        isRecord(value) && typeof value.x === "number" && typeof value.y === "number" && typeof value.set === "function"
    );
}

function hasPoints<Target>(target: Target): target is Target & PointTarget {
    return isRecord(target) && isTweenPoint(target.scale) && isTweenPoint(target.pivot) && isTweenPoint(target.skew);
}

/** Pixi display objects flag `destroyed`; plain proxy objects never are. */
function isDestroyed<Target>(target: Target): boolean {
    return isRecord(target) && target.destroyed === true;
}

interface Track {
    readonly prop: string;
    readonly read: () => number;
    readonly write: (value: number) => void;
    from: number;
    readonly to: number;
}

function trackFor<Key extends string>(target: Tweenable<Key>, prop: Key, endValue: number): Track {
    if (isPlainProp(prop)) {
        const numbers: Record<Exclude<Key, PointProp>, number> = target;
        return {
            prop,
            read: () => numbers[prop],
            write: (value) => {
                numbers[prop] = value;
            },
            from: 0,
            to: endValue,
        };
    }
    // Not a plain prop, so a point prop; the target's type already promises the points.
    if (!isPointProp(prop) || !hasPoints(target)) throw new TypeError(`tween target has no point for "${prop}"`);
    const access = POINT_PROPS[prop];
    return {
        prop,
        read: () => access.read(target),
        write: (value) => access.write(target, value),
        from: 0,
        to: endValue,
    };
}

export class Tween {
    /** The animated object, held only as an identity key. */
    readonly target: WeakKey;
    readonly tracks: Track[];
    readonly duration: number;
    readonly delay: number;
    readonly ease: EasingFn;
    private elapsed = 0;
    private started = false;
    cancelled = false;
    done = false;
    private readonly resolveFinished: () => void;
    readonly finished: Promise<void>;

    constructor(
        target: WeakKey,
        tracks: Track[],
        private readonly options: TweenOptions,
        private readonly isTargetDestroyed: () => boolean
    ) {
        this.target = target;
        this.tracks = tracks;
        this.duration = Math.max(0, options.duration ?? 0);
        this.delay = Math.max(0, options.delay ?? 0);
        const ease = options.ease ?? "OutQuint";
        this.ease = typeof ease === "function" ? ease : Easing[ease];
        const { promise, resolve } = Promise.withResolvers<void>();
        this.finished = promise;
        this.resolveFinished = resolve;
    }

    hasProp(prop: string): boolean {
        return this.tracks.some((track) => track.prop === prop);
    }

    /** Drop one property (another tween took it over). Returns true if empty. */
    dropProp(prop: string): boolean {
        const index = this.tracks.findIndex((track) => track.prop === prop);
        if (index !== -1) this.tracks.splice(index, 1);
        return this.tracks.length === 0;
    }

    /** Advance; returns true when finished. */
    step(elapsedMs: number): boolean {
        if (this.cancelled || this.done) return true;
        if (this.isTargetDestroyed() || this.options.owner?.destroyed) {
            this.cancel();
            return true;
        }
        this.elapsed += elapsedMs;
        if (this.elapsed < this.delay) return false;
        if (!this.started) {
            this.started = true;
            for (const track of this.tracks) track.from = track.read();
        }
        const activeTime = this.elapsed - this.delay;
        const progress = this.duration <= 0 ? 1 : Math.min(1, activeTime / this.duration);
        const eased = this.ease(progress);
        for (const track of this.tracks) track.write(track.from + (track.to - track.from) * eased);
        this.options.onUpdate?.(progress);
        if (progress >= 1) {
            this.done = true;
            this.options.onComplete?.();
            this.resolveFinished();
            return true;
        }
        return false;
    }

    /** Jump to the end state immediately. */
    finish(): void {
        if (this.done || this.cancelled) return;
        if (!this.started) for (const track of this.tracks) track.from = track.read();
        for (const track of this.tracks) track.write(track.to);
        this.done = true;
        // Observers driven by onUpdate (e.g. blur levels) must see the end state too.
        this.options.onUpdate?.(1);
        this.options.onComplete?.();
        this.resolveFinished();
    }

    cancel(): void {
        if (this.done || this.cancelled) return;
        this.cancelled = true;
        // Resolve so awaiting code never hangs on an interrupted animation.
        this.resolveFinished();
    }
}

export class Tweener {
    private tweens: Tween[] = [];
    private readonly byTarget = new WeakMap<WeakKey, Tween[]>();

    to<Key extends string>(
        target: Tweenable<NoInfer<Key>> & WeakKey,
        props: Readonly<Record<Key, number>>,
        options: TweenOptions = {}
    ): Tween {
        const propNames = typedKeys(props);
        // Property-level override of running tweens on the same target.
        const running = this.byTarget.get(target);
        if (running) {
            for (const prop of propNames) {
                for (const other of running) {
                    if (other.hasProp(prop) && other.dropProp(prop)) other.cancel();
                }
            }
        }
        const tracks = propNames.map((prop) => trackFor(target, prop, props[prop]));
        const tween = new Tween(target, tracks, options, () => isDestroyed(target));
        if (tween.duration === 0 && tween.delay === 0) {
            tween.finish();
            return tween;
        }
        this.tweens.push(tween);
        let list = this.byTarget.get(target);
        if (!list) {
            list = [];
            this.byTarget.set(target, list);
        }
        list.push(tween);
        return tween;
    }

    /** Run a callback after `delayMs` of tweener time (cancellable via the Tween). */
    delay(delayMs: number, callback: () => void, owner: WeakKey = {}): Tween {
        return this.to(
            owner,
            {},
            {
                duration: 0,
                delay: Math.max(NEXT_UPDATE_DELAY_MS, delayMs),
                onComplete: callback,
            }
        );
    }

    kill<Key extends string = never>(target: Tweenable<NoInfer<Key>> & WeakKey, props?: readonly Key[]): void {
        const list = this.byTarget.get(target);
        if (!list) return;
        for (const running of list) {
            if (!props) running.cancel();
            else for (const prop of props) if (running.hasProp(prop) && running.dropProp(prop)) running.cancel();
        }
    }

    /** Finish (jump to end) all tweens on a target. */
    finishAll(target: WeakKey): void {
        const list = this.byTarget.get(target);
        if (!list) return;
        for (const running of list.slice()) running.finish();
    }

    isTweening<Key extends string = never>(target: Tweenable<NoInfer<Key>> & WeakKey, prop?: Key): boolean {
        const list = this.byTarget.get(target);
        if (!list) return false;
        return list.some((running) => !running.done && !running.cancelled && (!prop || running.hasProp(prop)));
    }

    update(elapsedMs: number): void {
        if (this.tweens.length === 0) return;
        const list = this.tweens;
        let kept = 0;
        // Tweens started inside callbacks append to `list`; iterate by index
        // over the live array so they begin stepping next frame.
        const steppedCount = list.length;
        for (let index = 0; index < steppedCount; index++) {
            const running = list[index];
            if (running === undefined) continue;
            let finished: boolean;
            try {
                finished = running.step(elapsedMs);
            } catch (error) {
                // One broken animation must not take the whole frame loop down.
                console.error("[tween] callback failed; tween dropped", error);
                running.cancel();
                finished = true;
            }
            if (finished) {
                this.untrack(running);
            } else {
                list[kept] = running;
                kept++;
            }
        }
        for (let index = steppedCount; index < list.length; index++) {
            const appended = list[index];
            if (appended === undefined) continue;
            list[kept] = appended;
            kept++;
        }
        list.length = kept;
    }

    private untrack(finished: Tween): void {
        const list = this.byTarget.get(finished.target);
        if (!list) return;
        const index = list.indexOf(finished);
        if (index !== -1) list.splice(index, 1);
        if (list.length === 0) this.byTarget.delete(finished.target);
    }

    get activeCount(): number {
        return this.tweens.length;
    }
}

/** Global UI tweener, stepped once per frame by the App. */
export const tweener = new Tweener();

export const tween = <Key extends string>(
    target: Tweenable<NoInfer<Key>> & WeakKey,
    props: Readonly<Record<Key, number>>,
    options?: TweenOptions
): Tween => tweener.to(target, props, options);

export const delay = (delayMs: number, callback: () => void, owner?: WeakKey): Tween =>
    tweener.delay(delayMs, callback, owner);
