import type { AppDatabase } from "@/storage/idb";

/**
 * One value under a key of the app database's `kv` store. Reads go through
 * a parser (stored data is unchecked); writes run in call order, so a slow
 * put can't land after a newer one. Failures are logged, never thrown:
 * the in-memory state stays the session's truth.
 */
export class KvDocument<Value> {
    private writes: Promise<void> = Promise.resolve();

    constructor(
        private readonly dbSource: AppDatabase | Promise<AppDatabase>,
        private readonly key: string,
        /** The stored value as `Value`, or null when it is missing or malformed. */
        private readonly parse: (stored: unknown) => Value | null,
        /** Names the owner in warnings, e.g. "favourites". */
        private readonly owner: string
    ) {}

    /** The stored value, or null when it is missing, malformed or unreadable. */
    async read(): Promise<Value | null> {
        try {
            const database = await this.dbSource;
            return this.parse(await database.store("kv").get(this.key));
        } catch (error) {
            console.warn(`[${this.owner}] load failed`, error);
            return null;
        }
    }

    /** Queue `value` after every earlier write; resolves once it was attempted. */
    write(value: Value): Promise<void> {
        this.writes = this.writes.then(async () => {
            try {
                const database = await this.dbSource;
                await database.store("kv").put(value, this.key);
            } catch (error) {
                console.warn(`[${this.owner}] save failed`, error);
            }
        });
        return this.writes;
    }

    /** Resolves once every write queued so far has been attempted. */
    flush(): Promise<void> {
        return this.writes;
    }
}
