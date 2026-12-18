/**
 * Web Storage that never throws (the design of KangaFlow's lib/safe-storage.ts).
 *
 * A `globalThis.localStorage?.` guard misses all three ways it fails:
 *   1. Firefox with `dom.storage.enabled = false` throws SecurityError on the
 *      property access itself, before any method is called.
 *   2. A cross-origin frame with third-party storage blocked throws the same way.
 *   3. The store exists but `setItem` throws QuotaExceededError (Safari Lockdown
 *      Mode, a full quota).
 * So availability is probed once with a real write/read/remove round trip, and
 * every access stays wrapped. When the native store is missing, or refuses a
 * write, values live in a per-tab map instead: the game keeps working, it
 * just stops surviving a reload (`isPersistent()` says so, `degraded` fires).
 */
import { Signal } from "@/core/Signal";

/** Where the native store comes from (a function: the access itself can throw). */
export type NativeStorageSource = () => Storage;

/** Written and removed at once; only proves that writes stick. */
const PROBE_KEY = "wosu.storageProbe";

function roundTripSucceeds(storage: Storage): boolean {
    storage.setItem(PROBE_KEY, PROBE_KEY);
    const echoed = storage.getItem(PROBE_KEY);
    storage.removeItem(PROBE_KEY);
    return echoed === PROBE_KEY;
}

export class SafeStorage {
    /** Values stopped persisting (no native store at first use, or a write was refused). Fires once. */
    readonly degraded = new Signal();
    /**
     * Keys the native store couldn't take. An overlay, not a mirror: it wins
     * over a stale native value for the same key.
     */
    private readonly memory = new Map<string, string>();
    /** null until probed. Only the verdict is kept, never the Storage object. */
    private available: boolean | null = null;
    private hasDegraded = false;

    constructor(private readonly nativeSource: NativeStorageSource) {}

    getItem(key: string): string | null {
        const overlaid = this.memory.get(key);
        if (overlaid !== undefined) return overlaid;
        try {
            return this.native()?.getItem(key) ?? null;
        } catch {
            return null;
        }
    }

    setItem(key: string, value: string): void {
        const storage = this.native();
        if (storage) {
            try {
                storage.setItem(key, value);
                this.memory.delete(key);
                return;
            } catch (error) {
                this.degrade(error);
            }
        }
        this.memory.set(key, value);
    }

    removeItem(key: string): void {
        this.memory.delete(key);
        try {
            this.native()?.removeItem(key);
        } catch (error) {
            this.degrade(error);
        }
    }

    /** Parsed and validated, or `fallback` when missing, corrupt or rejected by `validate`. */
    getJson<Value>(key: string, fallback: Value, validate: (raw: unknown) => Value | null): Value {
        const raw = this.getItem(key);
        if (raw === null) return fallback;
        try {
            const parsed: unknown = JSON.parse(raw);
            return validate(parsed) ?? fallback;
        } catch {
            return fallback;
        }
    }

    setJson(key: string, value: unknown): void {
        let serialised: string;
        try {
            serialised = JSON.stringify(value);
        } catch (error) {
            console.warn(`[storage] "${key}" could not be serialised`, error);
            return;
        }
        this.setItem(key, serialised);
    }

    /** Every key, native and in-memory (the old site's data is found by prefix). */
    keys(): string[] {
        const found = new Set(this.memory.keys());
        try {
            const storage = this.native();
            for (let index = 0; storage && index < storage.length; index++) {
                const key = storage.key(index);
                if (key !== null && key !== PROBE_KEY) found.add(key);
            }
        } catch {
            /* the native store went away: the in-memory keys are all there is */
        }
        return [...found];
    }

    /** False when values live in memory only. */
    isPersistent(): boolean {
        return this.native() !== null && !this.hasDegraded;
    }

    private native(): Storage | null {
        if (this.available === false) return null;
        try {
            const storage = this.nativeSource();
            this.available ??= roundTripSucceeds(storage);
            return this.available ? storage : null;
        } catch {
            this.available = false;
            return null;
        }
    }

    private degrade(error: unknown): void {
        if (this.hasDegraded) return;
        this.hasDegraded = true;
        console.warn("[storage] the browser refused a write: values now last for this tab only", error);
        this.degraded.emit();
    }
}

export const safeLocalStorage = new SafeStorage(() => globalThis.localStorage);
