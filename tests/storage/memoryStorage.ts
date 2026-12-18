/**
 * A Map-backed Web Storage for tests. Writes must stick: SafeStorage's probe
 * treats a store that drops them as missing. `overrides` swap single methods
 * to simulate a browser refusing access or a write.
 */
export function memoryStorage(entries: Record<string, string> = {}, overrides: Partial<Storage> = {}): Storage {
    const store = new Map(Object.entries(entries));
    const storage: Storage = {
        get length() {
            return store.size;
        },
        key: (index) => [...store.keys()][index] ?? null,
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => {
            store.set(key, value);
        },
        removeItem: (key) => {
            store.delete(key);
        },
        clear: () => store.clear(),
    };
    return Object.assign(storage, overrides);
}
