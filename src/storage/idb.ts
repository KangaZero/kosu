/**
 * Tiny promise wrapper over IndexedDB with a transparent in-memory
 * fallback.
 *
 * IndexedDB is missing or throws in several real environments (Firefox
 * private windows, Brave shields, some embedded webviews, node tests).
 * The game must still run there, just without persistence, so every
 * failure to open degrades to a Map-backed database with the same API.
 *
 * Each database declares its stores once, as a {@link StoreMap}: the
 * names, key types and written value types. Reads come back `unknown`,
 * because an older version (or another tab) may have written anything:
 * the store that owns a record checks it with a guard.
 */
import { Signal } from "@/core/Signal";
import { elementAt, isRecord } from "@/core/typeHelpers";

/**
 * A database was closed so another tab could upgrade it (database name).
 * Every later transaction on it fails: the page has to reload.
 */
export const databaseClosed = new Signal<[name: string]>();

/** Every store of one database: its key type and the type its writers put. */
export type StoreMap = Record<string, { key: IDBValidKey; value: unknown }>;

export type StoreName<Stores extends StoreMap> = keyof Stores & string;

/** A secondary index on one field of a store's values (IDBObjectStore.createIndex). */
export interface StoreIndex {
    readonly name: string;
    /** The value field the index reads; rows without it are left out of the index. */
    readonly keyPath: string;
    /** Rejects a write whose field value another row already has (a ConstraintError). */
    readonly unique: boolean;
}

/** How a store is created. */
export interface StoreOptions {
    /** In-line key path (e.g. "id"); leave it out for out-of-line keys. */
    readonly keyPath?: string;
    readonly autoIncrement?: boolean;
    /** Created with the store, or added to it by a later upgrade. */
    readonly indexes?: readonly StoreIndex[];
}

/** The DOMException name IndexedDB gives a duplicate key or a unique-index clash. */
export const CONSTRAINT_ERROR = "ConstraintError";

/** True for IndexedDB's (and the memory fallback's) duplicate-key / unique-index rejection. */
export function isConstraintError(error: unknown): error is DOMException {
    return error instanceof DOMException && error.name === CONSTRAINT_ERROR;
}

/** Creation options for every store in the map (a missing store is a type error). */
export type StoreSchemas<Stores extends StoreMap> = { readonly [Name in StoreName<Stores>]: StoreOptions };

export interface KeyValueStore<Key extends IDBValidKey, Value> {
    /** The stored value, unchecked: guard it before use. */
    get(key: Key): Promise<unknown>;
    /**
     * Insert or replace. Out-of-line stores need `key`; in-line
     * (keyPath) stores take it from the value, generating one when the
     * store auto-increments. Resolves with the effective key.
     */
    put(value: Value, key?: Key): Promise<Key>;
    /**
     * Insert only: rejects with a ConstraintError ({@link isConstraintError})
     * when the key exists or a unique index already holds the value.
     */
    add(value: Value, key?: Key): Promise<Key>;
    delete(key: Key): Promise<void>;
    /** Every stored value in key order, unchecked. */
    getAll(): Promise<unknown[]>;
    /** The values whose `index` field equals `query`, in key order, unchecked. */
    getAllFromIndex(index: string, query: IDBValidKey): Promise<unknown[]>;
    clear(): Promise<void>;
}

export type StoreFor<Stores extends StoreMap, Name extends StoreName<Stores>> = KeyValueStore<
    Stores[Name]["key"],
    Stores[Name]["value"]
>;

/** The stores one {@link Database.writeTogether} call may touch. */
export interface WriteTransaction<Stores extends StoreMap, Names extends StoreName<Stores>> {
    store<Name extends Names>(name: Name): StoreFor<Stores, Name>;
}

export interface Database<Stores extends StoreMap> {
    /** True when backed by real IndexedDB (data survives reloads). */
    readonly persistent: boolean;
    store<Name extends StoreName<Stores>>(name: Name): StoreFor<Stores, Name>;
    /**
     * Runs `work` in one readwrite transaction over `names`: its writes
     * all commit, or (when `work` throws or a request fails) none do.
     * Resolves with `work`'s result once the transaction has committed.
     * Inside `work`, await only this transaction's requests: IndexedDB
     * commits a transaction as soon as it has nothing pending.
     */
    writeTogether<Names extends StoreName<Stores>, Result>(
        names: readonly Names[],
        work: (transaction: WriteTransaction<Stores, Names>) => Promise<Result>
    ): Promise<Result>;
    close(): void;
}

function promisify<Result>(request: IDBRequest<Result>): Promise<Result> {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
    });
}

/** Settles when the transaction commits, or rejects when it fails or aborts. */
function transactionDone(transaction: IDBTransaction): Promise<void> {
    return new Promise((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error ?? new Error("IndexedDB transaction failed"));
        transaction.onabort = () => reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    });
}

function getIndexedDB(): IDBFactory | null {
    try {
        const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
        return idb ?? null;
    } catch {
        // Accessing the property itself throws under some privacy modes.
        return null;
    }
}

/** Issues one request on the object store some transaction provides. */
type RequestRunner = <Result>(
    mode: IDBTransactionMode,
    makeRequest: (objectStore: IDBObjectStore) => IDBRequest<Result>
) => Promise<Result>;

/**
 * A store over IndexedDB. Where its requests run (a transaction of their
 * own, or a shared one) is the runner's business.
 *
 * `put`'s cast is the IndexedDB boundary: the browser types every key as
 * `IDBValidKey`, and the store map is what fixes this store's key type.
 */
class IdbStore<Key extends IDBValidKey, Value> implements KeyValueStore<Key, Value> {
    constructor(private readonly runRequest: RequestRunner) {}

    get(key: Key): Promise<unknown> {
        return this.runRequest("readonly", (objectStore) => objectStore.get(key));
    }

    async put(value: Value, key?: Key): Promise<Key> {
        const storedKey = await this.runRequest("readwrite", (objectStore) =>
            objectStore.keyPath === null ? objectStore.put(value, key) : objectStore.put(value)
        );
        return storedKey as Key;
    }

    async add(value: Value, key?: Key): Promise<Key> {
        const storedKey = await this.runRequest("readwrite", (objectStore) =>
            objectStore.keyPath === null ? objectStore.add(value, key) : objectStore.add(value)
        );
        return storedKey as Key;
    }

    async delete(key: Key): Promise<void> {
        await this.runRequest("readwrite", (objectStore) => objectStore.delete(key));
    }

    getAll(): Promise<unknown[]> {
        return this.runRequest("readonly", (objectStore) => objectStore.getAll());
    }

    getAllFromIndex(index: string, query: IDBValidKey): Promise<unknown[]> {
        return this.runRequest("readonly", (objectStore) => objectStore.index(index).getAll(query));
    }

    async clear(): Promise<void> {
        await this.runRequest("readwrite", (objectStore) => objectStore.clear());
    }
}

class IdbDatabase<Stores extends StoreMap> implements Database<Stores> {
    readonly persistent = true;

    constructor(private readonly db: IDBDatabase) {}

    store<Name extends StoreName<Stores>>(name: Name): StoreFor<Stores, Name> {
        return new IdbStore<Stores[Name]["key"], Stores[Name]["value"]>(async (mode, makeRequest) => {
            const transaction = this.db.transaction(name, mode);
            const result = await promisify(makeRequest(transaction.objectStore(name)));
            // A write resolves only once it is durable (committed).
            if (mode === "readwrite") await transactionDone(transaction);
            return result;
        });
    }

    async writeTogether<Names extends StoreName<Stores>, Result>(
        names: readonly Names[],
        work: (transaction: WriteTransaction<Stores, Names>) => Promise<Result>
    ): Promise<Result> {
        const transaction = this.db.transaction(names, "readwrite");
        const done = transactionDone(transaction);
        const stores: WriteTransaction<Stores, Names> = {
            store: <Name extends Names>(name: Name) =>
                new IdbStore<Stores[Name]["key"], Stores[Name]["value"]>((_mode, makeRequest) =>
                    promisify(makeRequest(transaction.objectStore(name)))
                ),
        };
        let result: Result;
        try {
            result = await work(stores);
        } catch (error) {
            try {
                transaction.abort();
            } catch {
                // A failed request has already aborted it.
            }
            await done.catch(() => undefined);
            throw error;
        }
        await done;
        return result;
    }

    close(): void {
        this.db.close();
    }
}

interface MemoryEntry {
    key: IDBValidKey;
    value: unknown;
}

/** Distinguishes 1 from "1" like IndexedDB does. */
function memoryId(key: IDBValidKey): string {
    return `${typeof key}:${String(key)}`;
}

/** IndexedDB returns records in key order: numbers before strings, then ascending. */
function compareKeys(first: IDBValidKey, second: IDBValidKey): number {
    const firstType = typeof first;
    const secondType = typeof second;
    if (firstType !== secondType) return firstType === "number" ? -1 : 1;
    return first < second ? -1 : first > second ? 1 : 0;
}

/** The DOMException IndexedDB raises for a duplicate key or unique-index clash. */
function constraintError(message: string): DOMException {
    return new DOMException(message, CONSTRAINT_ERROR);
}

/** A value's index key, or undefined when it has none (IndexedDB leaves such rows out of the index). */
function indexKeyOf(value: unknown, keyPath: string): IDBValidKey | undefined {
    if (!isRecord(value)) return undefined;
    const field = value[keyPath];
    return typeof field === "string" || typeof field === "number" ? field : undefined;
}

/** One store's rows in memory, untyped: {@link MemoryStore} is the typed view. */
class MemoryTable {
    private rows = new Map<string, MemoryEntry>();
    private nextId = 1;

    constructor(
        readonly name: string,
        private readonly options: StoreOptions
    ) {}

    get(key: IDBValidKey): unknown {
        return this.rows.get(memoryId(key))?.value;
    }

    /** {@link put}, refusing an existing key (IDBObjectStore.add). */
    add(value: unknown, key: IDBValidKey | undefined): IDBValidKey {
        return this.write(value, key, "add");
    }

    put(value: unknown, key: IDBValidKey | undefined): IDBValidKey {
        return this.write(value, key, "put");
    }

    /**
     * Like IndexedDB, an in-line key goes into the stored copy, not the
     * caller's object, and nothing is stored when a constraint fails.
     */
    private write(value: unknown, key: IDBValidKey | undefined, mode: "add" | "put"): IDBValidKey {
        const { keyPath, autoIncrement } = this.options;
        let effectiveKey = key;
        let stored = value;
        if (keyPath) {
            if (!isRecord(value)) throw new Error(`store ${this.name}: an in-line key needs an object value`);
            const inline = value[keyPath];
            if (inline === undefined && autoIncrement) {
                effectiveKey = this.nextId;
                stored = { ...value, [keyPath]: effectiveKey };
            } else if (typeof inline === "number" || typeof inline === "string") {
                effectiveKey = inline;
            }
        } else if (effectiveKey === undefined && autoIncrement) {
            effectiveKey = this.nextId;
        }
        if (effectiveKey === undefined) throw new Error(`store ${this.name}: missing key`);
        const id = memoryId(effectiveKey);
        if (mode === "add" && this.rows.has(id)) throw constraintError(`store ${this.name}: key exists`);
        this.checkUniqueIndexes(stored, id);
        if (typeof effectiveKey === "number" && effectiveKey >= this.nextId) this.nextId = Math.floor(effectiveKey) + 1;
        this.rows.set(id, { key: effectiveKey, value: stored });
        return effectiveKey;
    }

    /** IndexedDB refuses a write whose unique-index value belongs to another row. */
    private checkUniqueIndexes(value: unknown, ownId: string): void {
        for (const index of this.options.indexes ?? []) {
            if (!index.unique) continue;
            const indexKey = indexKeyOf(value, index.keyPath);
            if (indexKey === undefined) continue;
            for (const [id, row] of this.rows) {
                if (id === ownId) continue;
                const other = indexKeyOf(row.value, index.keyPath);
                if (other !== undefined && memoryId(other) === memoryId(indexKey))
                    throw constraintError(`store ${this.name}: index ${index.name} already holds this value`);
            }
        }
    }

    delete(key: IDBValidKey): void {
        this.rows.delete(memoryId(key));
    }

    getAll(): unknown[] {
        return [...this.rows.values()]
            .sort((first, second) => compareKeys(first.key, second.key))
            .map((row) => row.value);
    }

    getAllFromIndex(indexName: string, query: IDBValidKey): unknown[] {
        const index = this.options.indexes?.find((candidate) => candidate.name === indexName);
        if (!index) throw new Error(`store ${this.name}: unknown index ${indexName}`);
        const wanted = memoryId(query);
        return this.getAll().filter((value) => {
            const indexKey = indexKeyOf(value, index.keyPath);
            return indexKey !== undefined && memoryId(indexKey) === wanted;
        });
    }

    clear(): void {
        this.rows.clear();
    }

    /** The rows as they are now, for a rollback. */
    snapshot(): { rows: Map<string, MemoryEntry>; nextId: number } {
        return { rows: new Map(this.rows), nextId: this.nextId };
    }

    restore(snapshot: { rows: Map<string, MemoryEntry>; nextId: number }): void {
        this.rows = snapshot.rows;
        this.nextId = snapshot.nextId;
    }
}

/**
 * Map-backed store mirroring IndexedDB key semantics closely enough for us.
 * The key cast is the same boundary as IndexedDB's: the store map fixes the key type.
 */
class MemoryStore<Key extends IDBValidKey, Value> implements KeyValueStore<Key, Value> {
    constructor(private readonly table: MemoryTable) {}

    async get(key: Key): Promise<unknown> {
        return this.table.get(key);
    }

    async put(value: Value, key?: Key): Promise<Key> {
        return this.table.put(value, key) as Key;
    }

    async add(value: Value, key?: Key): Promise<Key> {
        return this.table.add(value, key) as Key;
    }

    async delete(key: Key): Promise<void> {
        this.table.delete(key);
    }

    async getAll(): Promise<unknown[]> {
        return this.table.getAll();
    }

    async getAllFromIndex(index: string, query: IDBValidKey): Promise<unknown[]> {
        return this.table.getAllFromIndex(index, query);
    }

    async clear(): Promise<void> {
        this.table.clear();
    }
}

export class MemoryDatabase<Stores extends StoreMap> implements Database<Stores> {
    readonly persistent = false;
    private readonly tables = new Map<string, MemoryTable>();

    constructor(schemas: StoreSchemas<Stores>) {
        for (const [name, options] of Object.entries<StoreOptions>(schemas)) {
            this.tables.set(name, new MemoryTable(name, options));
        }
    }

    store<Name extends StoreName<Stores>>(name: Name): StoreFor<Stores, Name> {
        return new MemoryStore(this.table(name));
    }

    /** Rolls every touched table back when `work` throws, like an aborted transaction. */
    async writeTogether<Names extends StoreName<Stores>, Result>(
        names: readonly Names[],
        work: (transaction: WriteTransaction<Stores, Names>) => Promise<Result>
    ): Promise<Result> {
        const tables = names.map((name) => this.table(name));
        const snapshots = tables.map((table) => table.snapshot());
        try {
            return await work({ store: (name) => this.store(name) });
        } catch (error) {
            for (const [index, table] of tables.entries()) table.restore(elementAt(snapshots, index));
            throw error;
        }
    }

    close(): void {
        /* nothing to release */
    }

    private table(name: string): MemoryTable {
        const table = this.tables.get(name);
        if (!table) throw new Error(`unknown store ${name}`);
        return table;
    }
}

/**
 * Open (creating or upgrading) a database. The upgrade creates every
 * store and index in `schemas` that is missing; existing rows are left
 * as they are. Falls back to memory on any failure.
 */
export async function openDatabase<Stores extends StoreMap>(
    name: string,
    version: number,
    schemas: StoreSchemas<Stores>
): Promise<Database<Stores>> {
    const idb = getIndexedDB();
    if (!idb) return new MemoryDatabase(schemas);
    try {
        const request = idb.open(name, version);
        request.onupgradeneeded = () => {
            const db = request.result;
            const upgrade = request.transaction;
            // Always set during upgradeneeded; throwing aborts the upgrade (logged by the fallback below).
            if (!upgrade) throw new Error("IndexedDB upgrade has no version-change transaction");
            for (const [storeName, options] of Object.entries<StoreOptions>(schemas)) {
                const objectStore = db.objectStoreNames.contains(storeName)
                    ? upgrade.objectStore(storeName)
                    : db.createObjectStore(storeName, {
                          ...(options.keyPath ? { keyPath: options.keyPath } : {}),
                          autoIncrement: options.autoIncrement === true,
                      });
                for (const index of options.indexes ?? []) {
                    if (objectStore.indexNames.contains(index.name)) continue;
                    objectStore.createIndex(index.name, index.keyPath, { unique: index.unique });
                }
            }
        };
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
            request.onblocked = () => reject(new Error("IndexedDB open blocked by another tab"));
        });
        // Another tab upgrading the schema: release our handle so it can.
        db.onversionchange = () => {
            db.close();
            databaseClosed.emit(name);
        };
        return new IdbDatabase(db);
    } catch (e) {
        console.warn(`[storage] IndexedDB "${name}" unavailable, using memory`, e);
        return new MemoryDatabase(schemas);
    }
}

/**
 * Open an existing database read-only without creating it. Resolves null
 * when it does not exist (the creation attempt is aborted, so probing
 * leaves no empty database behind) or cannot be opened.
 */
export async function openExistingDatabase(name: string): Promise<IDBDatabase | null> {
    const idb = getIndexedDB();
    if (!idb) return null;
    try {
        return await new Promise<IDBDatabase | null>((resolve) => {
            let aborted = false;
            const req = idb.open(name);
            req.onupgradeneeded = () => {
                // Version 0 -> 1 means it did not exist: abort the creation.
                aborted = true;
                try {
                    req.transaction?.abort();
                } catch {
                    /* ignore */
                }
            };
            req.onsuccess = () => {
                if (aborted) {
                    req.result.close();
                    resolve(null);
                } else {
                    resolve(req.result);
                }
            };
            req.onerror = () => resolve(null);
            req.onblocked = () => resolve(null);
        });
    } catch {
        return null;
    }
}

/** Read every key/value pair of a store in an already-open database. */
export async function readAllEntries(db: IDBDatabase, storeName: string): Promise<Map<string, unknown>> {
    const out = new Map<string, unknown>();
    if (!db.objectStoreNames.contains(storeName)) return out;
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const [keys, values] = await Promise.all([promisify(store.getAllKeys()), promisify(store.getAll())]);
    for (let i = 0; i < keys.length; i++) out.set(String(keys[i]), values[i]);
    return out;
}

// ---------------------------------------------------------------------------
// The application database
// ---------------------------------------------------------------------------

export const APP_DB_NAME = "kosu";
/**
 * 2: adds `replays` (created by the default upgrade; existing data is untouched).
 * 3: adds `users` (unique `nameKey`) and `plays`, and a `userId` index on
 * `scores`. No data is migrated: rows without a `userId` fail the guards
 * and are skipped.
 */
export const APP_DB_VERSION = 3;

/**
 * The app database's stores. Records (`sets`, `scores`, `kv`) are typed
 * by the class that owns them (Library, ScoreStore, the kv documents),
 * which checks every row it reads.
 */
export type AppStores = {
    sets: { key: string; value: unknown };
    blobs: { key: string; value: Blob };
    thumbs: { key: string; value: Blob };
    scores: { key: number; value: unknown };
    kv: { key: string; value: unknown };
    /** Encoded replay per score id (kept out of `scores`, which is mirrored in memory). */
    replays: { key: number; value: Uint8Array };
    /** Local users (UserStore), keyed by id. */
    users: { key: string; value: unknown };
    /** Every play attempt, passed or not (the play log). */
    plays: { key: number; value: unknown };
};

/** Index names shared by the schema and the stores that query it. */
export const USER_ID_INDEX = "userId";
export const NAME_KEY_INDEX = "nameKey";

export const APP_STORES: StoreSchemas<AppStores> = {
    sets: {},
    blobs: {},
    thumbs: {},
    scores: {
        keyPath: "id",
        autoIncrement: true,
        indexes: [{ name: USER_ID_INDEX, keyPath: "userId", unique: false }],
    },
    kv: {},
    replays: {},
    users: { keyPath: "id", indexes: [{ name: NAME_KEY_INDEX, keyPath: "nameKey", unique: true }] },
    plays: {
        keyPath: "id",
        autoIncrement: true,
        indexes: [{ name: USER_ID_INDEX, keyPath: "userId", unique: false }],
    },
};

export type AppDatabase = Database<AppStores>;

let appDb: Promise<AppDatabase> | null = null;

/** Shared app database (opened once per page). */
export function openAppDatabase(): Promise<AppDatabase> {
    appDb ??= openDatabase(APP_DB_NAME, APP_DB_VERSION, APP_STORES);
    return appDb;
}

/** Fresh non-persistent app database (tests, or explicit opt-out). */
export function createMemoryAppDatabase(): AppDatabase {
    return new MemoryDatabase(APP_STORES);
}
