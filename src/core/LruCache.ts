/**
 * A least-recently-used cache: a Map whose insertion order is its recency
 * order (reading an entry moves it to the back), trimmed from the front
 * once it holds more than `capacity` entries.
 */
export class LruCache<Key, Value> {
    private readonly entries = new Map<Key, Value>();

    /** `onEvict` runs for each entry trimmed for space (not for `delete` or `clear`). */
    constructor(
        private readonly capacity: number,
        private readonly onEvict?: (key: Key, value: Value) => void
    ) {}

    /** The entry for `key`, now the most recently used. */
    get(key: Key): Value | undefined {
        const value = this.entries.get(key);
        if (value !== undefined) {
            this.entries.delete(key);
            this.entries.set(key, value);
        }
        return value;
    }

    /** The entry for `key`, leaving its recency alone. */
    peek(key: Key): Value | undefined {
        return this.entries.get(key);
    }

    set(key: Key, value: Value): void {
        this.entries.delete(key);
        this.entries.set(key, value);
        while (this.entries.size > this.capacity) {
            const oldest = this.entries.entries().next();
            if (oldest.done) break;
            const [oldestKey, oldestValue] = oldest.value;
            this.entries.delete(oldestKey);
            this.onEvict?.(oldestKey, oldestValue);
        }
    }

    has(key: Key): boolean {
        return this.entries.has(key);
    }

    delete(key: Key): boolean {
        return this.entries.delete(key);
    }

    clear(): void {
        this.entries.clear();
    }

    get size(): number {
        return this.entries.size;
    }
}
