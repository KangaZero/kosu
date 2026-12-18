/**
 * Saved HUD layouts, one per skin (lazer keeps a skin's layout with the
 * skin): '' is wosu!'s default skin, otherwise the imported skin's id.
 * No entry means the skin uses its built-in layout. Layouts live in
 * localStorage (small, and read synchronously when a play starts).
 */
import { Signal } from "@/core/Signal";
import { isRecord } from "@/core/typeHelpers";
import { type HudLayout, parseLayout, toSavedLayout } from "@/gameplay/hud/layout/HudLayout";
import { type SafeStorage, safeLocalStorage } from "@/storage/safeStorage";

const STORAGE_KEY = "wosu.hudLayouts.v1";

/** Saved layouts by skin id; a corrupt entry drops that skin back to its built-in layout. */
function parseLayouts(raw: unknown): Record<string, HudLayout> | null {
    if (!isRecord(raw)) return null;
    const layouts: Record<string, HudLayout> = {};
    for (const [skinId, saved] of Object.entries(raw)) {
        const layout = parseLayout(saved);
        if (layout) layouts[skinId] = layout;
    }
    return layouts;
}

export class HudLayoutStore {
    /** A skin's layout was saved or reset (skin id). */
    readonly changed = new Signal<[skinId: string]>();
    private layouts: Record<string, HudLayout> | null = null;

    constructor(private readonly storage: Pick<SafeStorage, "getJson" | "setJson"> = safeLocalStorage) {}

    private load(): Record<string, HudLayout> {
        this.layouts ??= this.storage.getJson(STORAGE_KEY, {}, parseLayouts);
        return this.layouts;
    }

    /** The skin's saved layout, or null for its built-in one. */
    get(skinId: string): HudLayout | null {
        return this.load()[skinId] ?? null;
    }

    has(skinId: string): boolean {
        return !!this.load()[skinId];
    }

    /** Save a layout (null: back to the built-in one). */
    set(skinId: string, layout: HudLayout | null): void {
        const layouts = this.load();
        if (layout) layouts[skinId] = parseLayout(toSavedLayout(layout)) ?? layout;
        else if (layouts[skinId]) delete layouts[skinId];
        else return;
        this.storage.setJson(
            STORAGE_KEY,
            Object.fromEntries(Object.entries(layouts).map(([id, saved]) => [id, toSavedLayout(saved)]))
        );
        this.changed.emit(skinId);
    }
}

let instance: HudLayoutStore | null = null;

export function hudLayouts(): HudLayoutStore {
    instance ??= new HudLayoutStore();
    return instance;
}
