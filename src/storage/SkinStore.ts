/**
 * Imported skins, persisted in IndexedDB like the beatmap library: the
 * .osk blob plus a small metadata row. Metadata for every skin stays in
 * memory (the skin dropdown lists it); blobs are read only when a skin is
 * loaded or exported.
 *
 * Skins live in their own database so the app database's schema (and
 * version) stays untouched.
 */
import { once } from "@/core/once";
import { Signal } from "@/core/Signal";
import { isRecord } from "@/core/typeHelpers";
import { type Database, openDatabase, type StoreSchemas } from "@/storage/idb";

export interface StoredSkin {
    /** Derived from name + author (see skinId): re-importing replaces. */
    id: string;
    name: string;
    author: string;
    /** File name it was imported from. */
    filename: string;
    addedAt: number;
    sizeBytes: number;
}

export const SKIN_DB_NAME = "kosu-skins";
export const SKIN_DB_VERSION = 1;

/** A metadata row per skin, and its .osk blob under the same id. */
export type SkinStores = {
    skins: { key: string; value: StoredSkin };
    files: { key: string; value: Blob };
};

export const SKIN_STORES: StoreSchemas<SkinStores> = { skins: { keyPath: "id" }, files: {} };

export type SkinDatabase = Database<SkinStores>;

export function openSkinDatabase(): Promise<SkinDatabase> {
    return openDatabase(SKIN_DB_NAME, SKIN_DB_VERSION, SKIN_STORES);
}

/** Case-insensitive by name (lazer's skin dropdown order), then author. */
export function compareSkins(a: StoredSkin, b: StoredSkin): number {
    return (
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
        a.author.localeCompare(b.author, undefined, { sensitivity: "base" }) ||
        a.id.localeCompare(b.id)
    );
}

/** A saved row with every field the store reads (compareSkins sorts by author too). */
function isStoredSkin(value: unknown): value is StoredSkin {
    return (
        isRecord(value) &&
        typeof value.id === "string" &&
        typeof value.name === "string" &&
        typeof value.author === "string" &&
        typeof value.filename === "string" &&
        Number.isFinite(value.addedAt) &&
        Number.isFinite(value.sizeBytes)
    );
}

export class SkinStore {
    readonly changed = new Signal<[]>();
    private readonly byId = new Map<string, StoredSkin>();
    private sorted: StoredSkin[] = [];
    /** The database, once the skin list is loaded from it (the first call loads it). */
    private readonly database = once(() => this.load());

    constructor(private readonly dbSource: SkinDatabase | Promise<SkinDatabase> = openSkinDatabase()) {}

    /** True when skins survive a reload (real IndexedDB). */
    persistent = false;

    async init(): Promise<void> {
        await this.database();
    }

    private async load(): Promise<SkinDatabase> {
        const database = await this.dbSource;
        this.persistent = database.persistent;
        try {
            for (const row of await database.store("skins").getAll()) {
                if (isStoredSkin(row)) this.byId.set(row.id, row);
                else console.warn("[skins] skipping a saved skin with missing fields", row);
            }
        } catch (e) {
            console.warn("[skins] load failed", e);
        }
        this.resort();
        this.changed.emit();
        return database;
    }

    /** Every stored skin, sorted by name. */
    get list(): readonly StoredSkin[] {
        return this.sorted;
    }

    get(id: string): StoredSkin | undefined {
        return this.byId.get(id);
    }

    /** Store (or replace) a skin: its row and files commit together (a row without files would be unusable). */
    async put(info: StoredSkin, data: Blob): Promise<StoredSkin> {
        const database = await this.database();
        const row: StoredSkin = { ...info };
        await database.writeTogether(["files", "skins"], async (transaction) => {
            await transaction.store("files").put(data, row.id);
            await transaction.store("skins").put(row);
        });
        this.byId.set(row.id, row);
        this.resort();
        this.changed.emit();
        return row;
    }

    async blob(id: string): Promise<Blob | null> {
        const database = await this.database();
        const stored = await database.store("files").get(id);
        return stored instanceof Blob ? stored : null;
    }

    async delete(id: string): Promise<void> {
        const database = await this.database();
        if (this.byId.delete(id)) {
            this.resort();
            this.changed.emit();
        }
        await database.writeTogether(["skins", "files"], (transaction) =>
            Promise.all([transaction.store("skins").delete(id), transaction.store("files").delete(id)])
        );
    }

    private resort(): void {
        this.sorted = [...this.byId.values()].sort(compareSkins);
    }
}
