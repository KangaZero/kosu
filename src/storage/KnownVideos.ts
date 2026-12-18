/**
 * Registry of online sets confirmed to ship a background video.
 *
 * SayoBot never flags video maps, so ground truth is remembered locally:
 * once a downloaded set turns out to contain a video, its VIDEO badge
 * shows from then on regardless of the browsing provider.
 */
import { once } from "@/core/once";
import { Signal } from "@/core/Signal";
import { type AppDatabase, openAppDatabase } from "@/storage/idb";
import { KvDocument } from "@/storage/KvDocument";
import { type LegacySource, migrateOnce, parseSetIdList, readLegacyData, toSetIds } from "@/storage/legacy";

const KEY = "knownVideos";

export class KnownVideos {
    readonly changed = new Signal<[]>();
    private ids = new Set<number>();
    private readonly document: KvDocument<number[]>;
    private readonly legacySource: LegacySource;
    /** Loads the stored ids (and the old site's) on the first call. */
    private readonly loading = once(() => this.load());

    constructor(
        private readonly dbSource: AppDatabase | Promise<AppDatabase> = openAppDatabase(),
        options: { legacy?: LegacySource } = {}
    ) {
        this.legacySource = options.legacy ?? readLegacyData;
        this.document = new KvDocument(dbSource, KEY, parseSetIdList, "videos");
    }

    init(): Promise<void> {
        return this.loading();
    }

    private async load(): Promise<void> {
        const stored = await this.document.read();
        if (stored) this.ids = new Set(stored);
        const database = await this.dbSource;
        await migrateOnce(
            database.store("kv"),
            "knownVideos",
            async (data) => {
                let added = false;
                for (const id of toSetIds(data.knownVideos)) {
                    if (!this.ids.has(id)) {
                        this.ids.add(id);
                        added = true;
                    }
                }
                if (added) await this.persist();
            },
            this.legacySource
        );
    }

    /** Accepts number or numeric-string ids (providers disagree). */
    has(sid: number | string | null | undefined): boolean {
        if (sid === null || sid === undefined || sid === "") return false;
        return this.ids.has(Number(sid));
    }

    record(sid: number | string | null | undefined): void {
        const [id] = toSetIds([sid]);
        if (id === undefined || this.ids.has(id)) return;
        this.ids.add(id);
        this.changed.emit();
        void this.persist();
    }

    private persist(): Promise<void> {
        return this.document.write([...this.ids]);
    }
}
