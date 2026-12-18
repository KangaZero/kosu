/**
 * Favourited online beatmap sets (the old site's "liked" hearts).
 * Stored oldest-first as a plain array (JSON/structured-clone safe:
 * the old Set-based storage once silently wiped everyone's favourites).
 */
import { once } from "@/core/once";
import { Signal } from "@/core/Signal";
import { type AppDatabase, openAppDatabase } from "@/storage/idb";
import { KvDocument } from "@/storage/KvDocument";
import { type LegacySource, migrateOnce, parseSetIdList, readLegacyData, toSetIds } from "@/storage/legacy";

const KEY = "favourites";

export class Favourites {
    readonly changed = new Signal<[]>();
    private ids: number[] = [];
    private readonly document: KvDocument<number[]>;
    private readonly legacySource: LegacySource;
    /** Loads the stored ids (and the old site's) on the first call. */
    private readonly loading = once(() => this.load());

    constructor(
        private readonly dbSource: AppDatabase | Promise<AppDatabase> = openAppDatabase(),
        options: { legacy?: LegacySource } = {}
    ) {
        this.legacySource = options.legacy ?? readLegacyData;
        this.document = new KvDocument(dbSource, KEY, parseSetIdList, "favourites");
    }

    init(): Promise<void> {
        return this.loading();
    }

    private async load(): Promise<void> {
        this.ids = (await this.document.read()) ?? [];
        const database = await this.dbSource;
        await migrateOnce(
            database.store("kv"),
            "favourites",
            async (data) => {
                const legacy = toSetIds(data.liked);
                const merged = [...legacy.filter((id) => !this.ids.includes(id)), ...this.ids];
                if (merged.length !== this.ids.length) {
                    this.ids = merged;
                    await this.persist();
                    this.changed.emit();
                }
            },
            this.legacySource
        );
    }

    has(sid: number): boolean {
        return this.ids.includes(sid);
    }

    /** Favourite set ids, newest first. */
    list(): number[] {
        return [...this.ids].reverse();
    }

    get size(): number {
        return this.ids.length;
    }

    add(sid: number): void {
        if (!Number.isInteger(sid) || sid <= 0 || this.has(sid)) return;
        this.ids.push(sid);
        this.commit();
    }

    remove(sid: number): void {
        const i = this.ids.indexOf(sid);
        if (i === -1) return;
        this.ids.splice(i, 1);
        this.commit();
    }

    /** Returns the new state (true = favourited). */
    toggle(sid: number): boolean {
        if (this.has(sid)) {
            this.remove(sid);
            return false;
        }
        this.add(sid);
        return this.has(sid);
    }

    private commit(): void {
        this.changed.emit();
        void this.persist();
    }

    private persist(): Promise<void> {
        return this.document.write([...this.ids]);
    }
}
