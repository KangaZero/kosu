import { OszArchive } from "@/beatmap/archive";
import { Bindable } from "@/core/Bindable";
import { downloadBlob } from "@/core/download";
import { LatestRequest } from "@/core/LatestRequest";
import { Signal } from "@/core/Signal";
import { elementAt } from "@/core/typeHelpers";
import { strings } from "@/localisation";
import type { NotificationManager } from "@/overlays/notifications/Notifications";
import { KosuSkinGenerator } from "@/skin/kosu/generate";
import { DEFAULT_KOSU_SKIN, type KosuSkinOptions, sanitizeKosuSkin } from "@/skin/kosu/options";
import { LegacySkin } from "@/skin/LegacySkin";
import { SkinChain, type SkinLayer } from "@/skin/SkinChain";
import {
    classifyArchive,
    exportFilename,
    isSkinFilename,
    readSkinArchive,
    SkinArchiveError,
    skinErrorText,
    skinId,
} from "@/skin/SkinImport";
import type { SkinConfig } from "@/skin/SkinIni";
import { SkinStore, type StoredSkin } from "@/storage/SkinStore";

/** Where the default skin's hitsounds are (its images are drawn in code: src/skin/kosu). */
export const DEFAULT_SKIN_URL = "assets/skins/default/";

/** The fallback combo colours below, in order. */
const FALLBACK_COMBO_TEAL = 0x609f9f;
const FALLBACK_COMBO_SILVER = 0xc0c0c0;
const FALLBACK_COMBO_CYAN = 0x80ffff;
const FALLBACK_COMBO_SKY = 0x8bbfde;

/**
 * The colours an imported skin falls back to when its skin.ini has none:
 * what kosu's default skin.ini always had, so the kosu skin options
 * (palette, slider border) never leak into other skins.
 */
const FALLBACK_COLOURS: SkinConfig = {
    comboColours: [FALLBACK_COMBO_TEAL, FALLBACK_COMBO_SILVER, FALLBACK_COMBO_CYAN, FALLBACK_COMBO_SKY],
    sliderBorder: 0xffffff,
    sliderTrackOverride: undefined,
};
/** ms to wait for more option changes (a dragged slider) before redrawing the skin. */
const REGENERATE_DELAY = 120;

/** What the skin manager needs from the game (Game satisfies it). */
export interface SkinHost {
    readonly settings: { readonly skin: Bindable<string>; readonly kosuSkin: Bindable<Readonly<KosuSkinOptions>> };
    readonly notifications: Pick<NotificationManager, "progress" | "error">;
    readonly audio: { readonly context: BaseAudioContext };
    readonly screens: {
        readonly screens: readonly { readonly showMenuCursor: boolean }[];
        readonly changed: { add(fn: () => void): () => void };
    };
}

/** Files sorted by what the importer should do with them. */
export interface ImportPartition {
    skins: File[];
    beatmaps: File[];
    rejected: File[];
}

/** ms a retired skin outlives the screen that used it (exit transitions still draw it). */
const DISPOSE_DELAY = 1500;

/**
 * The skins the game knows (lazer's SkinManager): the built-in default
 * (always the last layer), the imported skins stored in IndexedDB, and
 * the selected one (null = the default only). Gameplay asks for a chain,
 * optionally topped by the current beatmap's skin, when a play starts, so
 * a switch applies from the next play on.
 */
export class SkinManager {
    private defaultSkin: LegacySkin | null = null;
    private defaultLoad: Promise<void> | null = null;
    private resolveReady!: () => void;
    /**
     * Resolves once the default skin is in. Boot doesn't wait for it (the
     * intro draws nothing from it); gameplay, the skin editor and skinned
     * cursors do.
     */
    readonly ready = new Promise<void>((resolve) => (this.resolveReady = resolve));
    /** The selected skin (imported .osk), or null for kosu's default. */
    readonly current = new Bindable<LegacySkin | null>(null);
    /** Stored metadata of the selected skin (null = default). */
    readonly currentInfo = new Bindable<StoredSkin | null>(null);
    /** A selected skin is being read and decoded. */
    readonly loading = new Bindable(false);
    /**
     * The default skin was redrawn (its options changed): a new instance
     * replaced `default`. Running plays keep the one they started with.
     */
    readonly defaultChanged = new Signal<[]>();

    private host: SkinHost | null = null;
    /** The selected skin's load; a newer selection supersedes it. */
    private readonly selectRequest = new LatestRequest();
    private readonly generator = new KosuSkinGenerator();
    /** Options the default skin is drawn with (set by attach from settings). */
    private defaultOptions: KosuSkinOptions = DEFAULT_KOSU_SKIN;
    private regenerateTimer: ReturnType<typeof setTimeout> | null = null;
    /** The default skin's redraw; a newer option change supersedes it. */
    private readonly regenerateRequest = new LatestRequest();
    /** Skins no longer selected, waiting until nothing draws them. */
    private readonly retired = new Set<LegacySkin>();
    private flushTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(readonly store: SkinStore = new SkinStore()) {}

    get default(): LegacySkin {
        if (!this.defaultSkin) throw new Error("default skin not loaded");
        return this.defaultSkin;
    }

    get loaded(): boolean {
        return !!this.defaultSkin;
    }

    /** Imported skins, sorted by name. */
    get imported(): readonly StoredSkin[] {
        return this.store.list;
    }

    /**
     * Draw the default skin from its options (kosu's skin is generated,
     * not downloaded: src/skin/kosu). Its hitsounds are files the
     * SampleBank loads. Idempotent; a failed load can be retried.
     */
    loadDefault(): Promise<void> {
        this.defaultLoad ??= this.readDefault(this.defaultOptions).then(
            (skin) => {
                this.defaultSkin = skin;
                this.resolveReady();
            },
            (e) => {
                this.defaultLoad = null;
                throw e;
            }
        );
        return this.defaultLoad;
    }

    private async readDefault(options: KosuSkinOptions): Promise<LegacySkin> {
        const t0 = performance.now();
        const packed = await this.generator.generate(options);
        const skin = LegacySkin.fromImages(packed.config, packed.images, packed.extras);
        if (import.meta.env.DEV) console.debug(`[skins] kosu skin drawn in ${Math.round(performance.now() - t0)}ms`);
        return skin;
    }

    /** The options changed: redraw the default skin (after a short pause, so dragging a slider doesn't queue redraws). */
    private scheduleRegenerate(): void {
        if (this.regenerateTimer) clearTimeout(this.regenerateTimer);
        this.regenerateTimer = setTimeout(() => {
            this.regenerateTimer = null;
            void this.regenerate();
        }, REGENERATE_DELAY);
    }

    private async regenerate(): Promise<void> {
        // Before the first load it simply loads with the new options.
        if (!this.defaultSkin) return;
        const signal = this.regenerateRequest.start();
        let skin: LegacySkin;
        try {
            skin = await this.readDefault(this.defaultOptions);
        } catch (e) {
            console.warn("[skins] redrawing the default skin failed", e);
            return;
        }
        if (signal.aborted) {
            skin.destroy();
            return;
        }
        const previous = this.defaultSkin;
        this.defaultSkin = skin;
        if (previous && previous !== skin) {
            this.retired.add(previous);
            this.scheduleFlush();
        }
        this.defaultChanged.emit();
    }

    /** The chain for gameplay (and the cursor/HUD): [beatmap?] → selected → default. */
    chain(beatmap: SkinLayer | null = null): SkinChain {
        const layers: SkinLayer[] = [];
        if (beatmap) layers.push(beatmap);
        const user = this.current.value;
        if (user) layers.push({ skin: user });
        // Under an imported skin, the default only fills in missing images: its colours stay the
        // ones every osu! skin fell back to before, whatever the kosu skin options say.
        const base = this.default;
        layers.push(
            user
                ? { skin: base, samples: false, config: { ...base.config, ...FALLBACK_COLOURS } }
                : { skin: base, samples: false }
        );
        return new SkinChain(layers);
    }

    // ------------------------------------------------------------------
    // Selection
    // ------------------------------------------------------------------

    /**
     * Wire up to the game: read the stored skins, then follow the
     * persisted selection (lazer's OsuSetting.Skin), loading it now.
     */
    async attach(host: SkinHost): Promise<void> {
        this.host = host;
        // The kosu skin options: read before the default skin is first drawn, then followed live.
        const options = host.settings.kosuSkin;
        this.defaultOptions = sanitizeKosuSkin(options.value);
        options.changed.add((v) => {
            this.defaultOptions = sanitizeKosuSkin(v);
            this.scheduleRegenerate();
        });
        try {
            await this.store.init();
        } catch (e) {
            console.warn("[skins] store unavailable", e);
        }
        host.screens.changed.add(() => this.scheduleFlush());
        // A deleted skin can't stay selected.
        this.store.changed.add(() => {
            const id = host.settings.skin.value;
            if (id && !this.store.get(id)) host.settings.skin.value = "";
            else if (id && this.currentInfo.value?.id === id) this.currentInfo.value = this.store.get(id) ?? null;
        });
        host.settings.skin.bind((id) => void this.select(id), true);
    }

    /** Select a stored skin by id ('' = default). Persists through settings. */
    selectId(id: string): void {
        if (this.host) this.host.settings.skin.value = id;
    }

    /** lazer's SelectRandomSkin: any other skin, the default included. */
    selectRandom(): void {
        const cur = this.host?.settings.skin.value ?? "";
        const options = ["", ...this.store.list.map((s) => s.id)].filter((id) => id !== cur);
        if (options.length) this.selectId(elementAt(options, Math.floor(Math.random() * options.length)));
    }

    private async select(id: string, force = false): Promise<void> {
        const host = this.host;
        if (!host) return;
        const signal = this.selectRequest.start();
        if (!id) {
            this.loading.value = false;
            this.setCurrent(null, null);
            return;
        }
        if (!force && this.currentInfo.value?.id === id && this.current.value) {
            this.loading.value = false;
            return;
        }
        const info = this.store.get(id);
        if (!info) {
            console.warn(`[skins] selected skin ${id} is not stored; using the default`);
            // After this change has reached every listener: resetting it from inside the
            // notification let later listeners see the stale id and bounce it back (a loop).
            queueMicrotask(() => {
                if (host.settings.skin.value === id) host.settings.skin.value = "";
            });
            return;
        }
        this.loading.value = true;
        try {
            const blob = await this.store.blob(id);
            if (!blob) throw new Error("its files are missing");
            const archive = await OszArchive.open(blob);
            const skin = await LegacySkin.load(archive, host.audio.context);
            if (signal.aborted) {
                skin.destroy();
                return;
            }
            this.setCurrent(skin, info);
        } catch (e) {
            if (signal.aborted) return;
            console.warn(`[skins] loading "${info.name}" failed`, e);
            host.notifications.error(strings().skinEditor.imports.loadFailed(info.name));
            host.settings.skin.value = "";
        } finally {
            if (!signal.aborted) this.loading.value = false;
        }
    }

    private setCurrent(skin: LegacySkin | null, info: StoredSkin | null): void {
        const previous = this.current.value;
        this.currentInfo.value = info;
        this.current.value = skin;
        if (previous && previous !== skin) {
            this.retired.add(previous);
            this.scheduleFlush();
        }
    }

    // ------------------------------------------------------------------
    // Texture lifetime
    // ------------------------------------------------------------------

    /** A gameplay screen (draws its own cursor) is anywhere in the stack, e.g. paused under settings. */
    private get gameplayActive(): boolean {
        return this.host?.screens.screens.some((s) => !s.showMenuCursor) ?? false;
    }

    private scheduleFlush(): void {
        if (this.flushTimer || !this.retired.size) return;
        this.flushTimer = setTimeout(() => {
            this.flushTimer = null;
            this.flushRetired();
        }, DISPOSE_DELAY);
    }

    /**
     * Destroy retired skins once nothing can draw them: a play started
     * with a skin keeps it until it ends, even when the skin is switched
     * while paused (the switch applies from the next play).
     */
    private flushRetired(): void {
        if (this.gameplayActive) return;
        for (const skin of [...this.retired]) {
            this.retired.delete(skin);
            if (skin !== this.current.value && skin !== this.defaultSkin) skin.destroy();
        }
    }

    // ------------------------------------------------------------------
    // Import / export / delete
    // ------------------------------------------------------------------

    /** Sort dropped or picked files: .osk → skin, .osz → beatmap, .zip by its contents. */
    async partition(files: readonly File[]): Promise<ImportPartition> {
        const out: ImportPartition = { skins: [], beatmaps: [], rejected: [] };
        for (const f of files) {
            if (isSkinFilename(f.name)) out.skins.push(f);
            else if (/\.osz$/i.test(f.name)) out.beatmaps.push(f);
            else if (/\.zip$/i.test(f.name)) {
                let skin = false;
                try {
                    skin = classifyArchive((await OszArchive.open(f)).files, f.name) === "skin";
                } catch {
                    /* the beatmap importer reports broken zips */
                }
                (skin ? out.skins : out.beatmaps).push(f);
            } else out.rejected.push(f);
        }
        return out;
    }

    /** Store one skin archive; the same skin imported again replaces the stored copy. */
    async importSkin(data: Blob, filename: string): Promise<StoredSkin> {
        const { meta } = await readSkinArchive(data, filename);
        const info = await this.store.put(
            {
                id: skinId(meta),
                name: meta.name,
                author: meta.author,
                filename,
                addedAt: Date.now(),
                sizeBytes: data.size,
            },
            data
        );
        // Re-imported over the selected skin: load the new files.
        if (this.host?.settings.skin.value === info.id) void this.select(info.id, true);
        return info;
    }

    /** Import with notifications (lazer's "Imported X! Click to view.", which selects it). */
    async importFiles(files: readonly File[]): Promise<StoredSkin[]> {
        const labels = strings().skinEditor.imports;
        const notes = this.host?.notifications;
        const notice = notes?.progress(labels.importing(files.length));
        if (notice) notice.progress.value = NaN;
        const imported: StoredSkin[] = [];
        const failed: { name: string; error: string }[] = [];
        for (const [index, file] of files.entries()) {
            try {
                imported.push(await this.importSkin(file, file.name));
            } catch (error) {
                failed.push({ name: file.name, error: skinErrorText(error) });
            }
            if (notice && files.length > 1) notice.progress.value = (index + 1) / files.length;
        }
        if (notice) {
            if (imported.length) {
                const firstImported = elementAt(imported, 0);
                const text = failed.length
                    ? labels.importedSome(imported.length, files.length)
                    : imported.length > 1
                      ? labels.importedMany(imported.length)
                      : labels.importedOne(firstImported.name);
                notice.complete(text, () => this.selectId(firstImported.id));
            } else {
                notice.fail(labels.failed);
            }
        }
        for (const failure of failed) notes?.error(labels.fileFailed(failure.name, failure.error));
        return imported;
    }

    /** Download a stored skin as .osk. */
    async exportSkin(id: string): Promise<void> {
        const info = this.store.get(id);
        const blob = info ? await this.store.blob(id) : null;
        if (!info || !blob) throw new SkinArchiveError("filesMissing");
        downloadBlob(new Blob([blob], { type: "application/x-osu-skin" }), exportFilename(info));
    }

    /** Delete a stored skin; the selected one switches to the default first (as lazer does). */
    async deleteSkin(id: string): Promise<void> {
        if (this.host?.settings.skin.value === id) this.selectId("");
        await this.store.delete(id);
    }
}
