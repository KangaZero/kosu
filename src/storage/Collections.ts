/**
 * The player's beatmap collections (osu!lazer's collections, which live
 * in realm). Stored as one array in the app database's key-value store,
 * plus the song select collection filter (lazer's
 * SongSelectCollectionFilter setting) so it survives reloads.
 */

import {
    type BeatmapCollection,
    cleanCollectionName,
    type MembershipState,
    membershipOf,
    sanitizeCollections,
    sortCollections,
} from "@/beatmap/collections";
import { Bindable } from "@/core/Bindable";
import { once } from "@/core/once";
import { Signal } from "@/core/Signal";
import { type AppDatabase, openAppDatabase } from "@/storage/idb";
import { KvDocument } from "@/storage/KvDocument";

const KEY = "collections";
const FILTER_KEY = "collectionFilter";

/** Fallback ids are base-36 text: the time, a counter, and a random fraction's digits from after "0." to this index. */
const ID_RADIX = 36;
const RANDOM_ID_PART_END = 8;

let idCounter = 0;

function newId(): string {
    const c = globalThis.crypto as Crypto | undefined;
    if (c && typeof c.randomUUID === "function") return c.randomUUID();
    const randomPart = Math.random().toString(ID_RADIX).slice(2, RANDOM_ID_PART_END);
    return `c${Date.now().toString(ID_RADIX)}${(idCounter++).toString(ID_RADIX)}${randomPart}`;
}

export class CollectionStore {
    readonly changed = new Signal<[]>();
    /** Song select's collection filter: a collection id, or '' for all beatmaps. */
    readonly filter = new Bindable<string>("");
    private list: BeatmapCollection[] = [];
    private loaded = false;
    private readonly listDocument: KvDocument<BeatmapCollection[]>;
    private readonly filterDocument: KvDocument<string>;
    /** Loads the collections and the filter on the first call. */
    private readonly loading = once(() => this.load());

    constructor(dbSource: AppDatabase | Promise<AppDatabase> = openAppDatabase()) {
        this.listDocument = new KvDocument(dbSource, KEY, sanitizeCollections, "collections");
        this.filterDocument = new KvDocument(
            dbSource,
            FILTER_KEY,
            (stored) => (typeof stored === "string" ? stored : null),
            "collections"
        );
        this.filter.bind((value) => {
            if (this.loaded) void this.filterDocument.write(value);
        });
    }

    init(): Promise<void> {
        return this.loading();
    }

    get isLoaded(): boolean {
        return this.loaded;
    }

    private async load(): Promise<void> {
        this.list = (await this.listDocument.read()) ?? [];
        const filter = await this.filterDocument.read();
        if (filter !== null && this.get(filter)) this.filter.value = filter;
        this.loaded = true;
        this.changed.emit();
    }

    /** Collections ordered by name, like lazer's lists. */
    get all(): readonly BeatmapCollection[] {
        return sortCollections(this.list);
    }

    get size(): number {
        return this.list.length;
    }

    get(id: string): BeatmapCollection | undefined {
        return this.list.find((c) => c.id === id);
    }

    /** Member keys of a collection as a set (for filtering); null when it doesn't exist. */
    members(id: string): ReadonlySet<string> | null {
        const c = this.get(id);
        return c ? new Set(c.items) : null;
    }

    has(id: string, key: string): boolean {
        return this.get(id)?.items.includes(key) ?? false;
    }

    membership(id: string, keys: readonly string[]): MembershipState {
        const c = this.get(id);
        return c ? membershipOf(c, keys) : "none";
    }

    /** New collection (optionally with members). Returns null for an empty name. */
    create(name: string, items: readonly string[] = []): BeatmapCollection | null {
        const clean = cleanCollectionName(name);
        if (!clean) return null;
        const c: BeatmapCollection = { id: newId(), name: clean, items: [...new Set(items)], createdAt: Date.now() };
        this.list.push(c);
        this.commit();
        return c;
    }

    rename(id: string, name: string): boolean {
        const c = this.get(id);
        const clean = cleanCollectionName(name);
        if (!c || !clean) return false;
        if (c.name === clean) return true;
        c.name = clean;
        this.commit();
        return true;
    }

    remove(id: string): boolean {
        const i = this.list.findIndex((c) => c.id === id);
        if (i < 0) return false;
        this.list.splice(i, 1);
        if (this.filter.value === id) this.filter.value = "";
        this.commit();
        return true;
    }

    /** Add members (already present ones are skipped). Returns how many were added. */
    add(id: string, keys: readonly string[]): number {
        const c = this.get(id);
        if (!c) return 0;
        const have = new Set(c.items);
        let n = 0;
        for (const k of keys) {
            if (!k || have.has(k)) continue;
            have.add(k);
            c.items.push(k);
            n++;
        }
        if (n) this.commit();
        return n;
    }

    /** Remove members. Returns how many were removed. */
    removeItems(id: string, keys: readonly string[]): number {
        const c = this.get(id);
        if (!c) return 0;
        const drop = new Set(keys);
        const before = c.items.length;
        c.items = c.items.filter((k) => !drop.has(k));
        const n = before - c.items.length;
        if (n) this.commit();
        return n;
    }

    /** Resolves once every write queued so far has been attempted. */
    async flush(): Promise<void> {
        await Promise.all([this.listDocument.flush(), this.filterDocument.flush()]);
    }

    private commit(): void {
        this.changed.emit();
        const snapshot = this.list.map((c) => ({ ...c, items: [...c.items] }));
        void this.listDocument.write(snapshot);
    }
}

let shared: CollectionStore | null = null;

/** The app-wide collection store (opened on first use). */
export function collections(): CollectionStore {
    if (!shared) {
        shared = new CollectionStore();
        void shared.init();
    }
    return shared;
}
