import type { Texture } from "pixi.js";
import { Bindable } from "@/core/Bindable";
import { cssRgba } from "@/core/color";
import { once } from "@/core/once";
import { Signal } from "@/core/Signal";
import { elementAt } from "@/core/typeHelpers";
import { textureFromBlob } from "@/graphics/textures";
import { openFileDialog } from "@/input/PointerLock";
import type { GameSettings } from "@/settings/Settings";
import { type AppDatabase, openAppDatabase } from "@/storage/idb";
import {
    AVATAR_SIZE,
    COVER_HEIGHT,
    COVER_WIDTH,
    type CropRect,
    cropRect,
    DEFAULT_PLAYER_NAME,
    MAX_UPLOAD_BYTES,
    outputSize,
} from "@/storage/profile";
import {
    avatarKeyOf,
    coverKeyOf,
    failUserOperation,
    type UserImport,
    type UserRemoval,
    type UserStore,
} from "@/storage/UserStore";
import { nameKeyOf, newUserId, type UserId, type UserRecord, type UserResult } from "@/storage/users";
import { Colors } from "@/ui/theme";

/** Encoder quality (0–1) for lossy picture formats. */
const ENCODE_QUALITY = 0.9;

/** Which of a user's two pictures. */
export type PictureKind = "avatar" | "cover";

/** One user's pictures as textures, shared by everything showing that user. */
interface UserPictures {
    readonly avatar: Bindable<Texture | null>;
    readonly cover: Bindable<Texture | null>;
}

/** Why the current user can't be switched away from or removed right now, or null when they can. */
export type BusyReason = "gameplay" | "editor";

/**
 * The local users (several players sharing one browser; lazer's local
 * user, offline) and who is playing now. `name`, `avatar` and `cover`
 * always show the current user, re-pointed on a switch, so everything
 * bound to them follows without knowing users exist. Records live in
 * {@link UserStore}; pictures are image blobs in the app database's kv
 * store, per user, exposed as textures that replace (and destroy) the old
 * ones once every binding has switched over.
 */
export class ProfileManager {
    /** Every user on this browser, oldest first. */
    readonly users = new Bindable<readonly UserRecord[]>([]);
    /** Who is playing; null only until {@link init} has run. */
    readonly current = new Bindable<UserRecord | null>(null);
    /** The current user's name (never blank: "Guest" until one is chosen). */
    readonly name = new Bindable(DEFAULT_PLAYER_NAME);
    /** The current user's profile picture, or null for the default avatar. */
    readonly avatar = new Bindable<Texture | null>(null);
    /** The current user's banner, or null for the default. */
    readonly cover = new Bindable<Texture | null>(null);
    /** A user and everything of theirs was deleted. */
    readonly userRemoved = new Signal<[id: UserId]>();
    /**
     * A stored picture couldn't be read (the default shows instead). Emitted
     * at most once per user and picture per session; the blob is kept until
     * a new upload replaces it.
     */
    readonly pictureUnreadable = new Signal<[user: UserRecord, kind: PictureKind]>();

    private readonly pictures = new Map<UserId, UserPictures>();
    private readonly warnedPictures = new Set<string>();
    private unbindCurrentPictures: (() => void) | null = null;
    /** Opens the app database on first use. */
    private readonly database = once(() => this.dbSource());

    constructor(
        private readonly settings: GameSettings,
        private readonly store: UserStore,
        /** What blocks a switch now (gameplay, the editor), or null. */
        private readonly busyReason: () => BusyReason | null,
        private readonly dbSource: () => Promise<AppDatabase> = openAppDatabase
    ) {}

    /**
     * Load the users and pick up the one who played last. When storage
     * can't be read, play goes on as an unsaved Guest (logged by the store).
     * Runs once; later calls wait for the same load.
     */
    init(): Promise<void> {
        return this.initialised();
    }

    private readonly initialised = once(() => this.loadUsers());

    private async loadUsers(): Promise<void> {
        const loaded = await this.store.load();
        const users = loaded.ok ? loaded.value : [unsavedGuest()];
        this.users.value = users;
        const remembered = users.find((user) => user.id === this.settings.currentUserId.value);
        this.makeCurrent(remembered ?? elementAt(users, 0));
    }

    /** The current user's id; throws before {@link init} (nothing can be played before it). */
    get currentId(): UserId {
        const user = this.current.value;
        if (!user) throw new Error("ProfileManager used before init()");
        return user.id;
    }

    /** Add a user (it does not switch to them). */
    async create(rawName: string): Promise<UserResult<UserRecord>> {
        const result = await this.store.create(rawName);
        if (result.ok) this.users.value = this.store.all;
        return result;
    }

    /** Play as another user. Refused mid-play and in the editor. */
    async switchTo(id: UserId): Promise<UserResult<UserRecord>> {
        const user = this.store.byId(id);
        if (!user) return failUserOperation("switch", { code: "not-found", id });
        if (user.id === this.current.value?.id) return { ok: true, value: user };
        const busy = this.busyReason();
        if (busy) return failUserOperation("switch", { code: "busy", reason: busy });
        this.makeCurrent(user);
        return { ok: true, value: user };
    }

    /** Rename the current user. */
    async rename(rawName: string): Promise<UserResult<UserRecord>> {
        const result = await this.store.rename(this.currentId, rawName);
        if (result.ok) {
            this.users.value = this.store.all;
            this.current.value = result.value;
            this.name.value = result.value.name;
        }
        return result;
    }

    /**
     * Delete a user and everything of theirs. Removing the current user
     * (never mid-play) switches to the next one, or the Guest made when no
     * user is left.
     */
    async remove(id: UserId): Promise<UserResult<UserRemoval>> {
        const busy = this.busyReason();
        if (busy && id === this.current.value?.id) return failUserOperation("remove", { code: "busy", reason: busy });
        const result = await this.store.remove(id);
        if (!result.ok) return result;
        this.users.value = this.store.all;
        if (id === this.current.value?.id) this.makeCurrent(elementAt(this.store.all, 0));
        this.dropPictures(id);
        this.userRemoved.emit(id);
        return result;
    }

    /**
     * Write a user data import ({@link UserStore.importUsers}) and re-point
     * everything at the result: the user list, renamed users, and pictures
     * the import changed (reloaded on next use). When the current user was
     * an empty one the import replaced, play goes on as the user who took
     * their place. Refused mid-play and in the editor.
     */
    async importUsers(batch: UserImport): Promise<UserResult<readonly UserRecord[]>> {
        const busy = this.busyReason();
        if (busy) return failUserOperation("import", { code: "busy", reason: busy });
        const result = await this.store.importUsers(batch);
        if (!result.ok) return result;
        this.users.value = this.store.all;
        const changedPictures = batch.writes
            .filter((write) => write.avatar.kind !== "keep" || write.cover.kind !== "keep")
            .map((write) => write.user.id);
        for (const id of [...changedPictures, ...batch.removals.map((removal) => removal.removed)])
            this.dropPictures(id);
        const currentId = this.current.value?.id;
        const replacedBy = batch.removals.find((removal) => removal.removed === currentId)?.replacedBy;
        const next =
            (currentId === undefined ? undefined : this.store.byId(currentId)) ??
            (replacedBy === undefined ? undefined : this.store.byId(replacedBy)) ??
            elementAt(this.store.all, 0);
        this.makeCurrent(next);
        return result;
    }

    /** A user's current name, or null for someone who isn't a local user (a watched replay's player). */
    nameOf(id: UserId): string | null {
        return this.store.byId(id)?.name ?? null;
    }

    /**
     * The name to show for a score: its user's current name, or the name it
     * was set under once that user is gone.
     */
    playerNameOf(record: { readonly userId: UserId; readonly player: string }): string {
        return this.nameOf(record.userId) ?? (record.player || DEFAULT_PLAYER_NAME);
    }

    /** A user's profile picture (loaded on first use, shared by every row showing them). */
    avatarOf(id: UserId): Bindable<Texture | null> {
        return this.picturesOf(id).avatar;
    }

    /** Save a cropped profile picture for the current user (`crop` in image pixels). */
    async setAvatar(image: ImageBitmap, crop: CropRect): Promise<void> {
        const id = this.currentId;
        const blob = await renderCrop(image, crop, AVATAR_SIZE, AVATAR_SIZE, "image/png");
        await (await this.database()).store("kv").put(blob, avatarKeyOf(id));
        replaceTexture(this.picturesOf(id).avatar, await textureFromBlob(blob, AVATAR_SIZE));
    }

    async removeAvatar(): Promise<void> {
        const id = this.currentId;
        await (await this.database()).store("kv").delete(avatarKeyOf(id));
        replaceTexture(this.picturesOf(id).avatar, null);
    }

    /** Save a banner for the current user, centre-cropped to the profile's wide strip. */
    async setCover(image: ImageBitmap): Promise<void> {
        const id = this.currentId;
        const crop = cropRect(image.width, image.height, COVER_WIDTH / COVER_HEIGHT);
        const blob = await renderCrop(image, crop, COVER_WIDTH, COVER_HEIGHT, "image/jpeg");
        await (await this.database()).store("kv").put(blob, coverKeyOf(id));
        replaceTexture(this.picturesOf(id).cover, await textureFromBlob(blob, COVER_WIDTH));
    }

    async removeCover(): Promise<void> {
        const id = this.currentId;
        await (await this.database()).store("kv").delete(coverKeyOf(id));
        replaceTexture(this.picturesOf(id).cover, null);
    }

    /** Point `current`, `name`, `avatar` and `cover` at `user`, and remember them. */
    private makeCurrent(user: UserRecord): void {
        this.current.value = user;
        this.name.value = user.name;
        this.settings.currentUserId.value = user.id;
        this.unbindCurrentPictures?.();
        const pictures = this.picturesOf(user.id);
        const offAvatar = pictures.avatar.bind((texture) => (this.avatar.value = texture), true);
        const offCover = pictures.cover.bind((texture) => (this.cover.value = texture), true);
        this.unbindCurrentPictures = () => {
            offAvatar();
            offCover();
        };
    }

    /** A user's picture bindables, starting their load the first time. */
    private picturesOf(id: UserId): UserPictures {
        const existing = this.pictures.get(id);
        if (existing) return existing;
        const pictures: UserPictures = {
            avatar: new Bindable<Texture | null>(null),
            cover: new Bindable<Texture | null>(null),
        };
        this.pictures.set(id, pictures);
        void this.loadPicture(id, "avatar", pictures.avatar);
        void this.loadPicture(id, "cover", pictures.cover);
        return pictures;
    }

    /**
     * Read one stored picture. None stored is normal (the default shows);
     * one that is stored but can't be read is logged and reported once,
     * and kept so a temporary failure doesn't lose it.
     */
    private async loadPicture(id: UserId, kind: PictureKind, target: Bindable<Texture | null>): Promise<void> {
        const key = kind === "avatar" ? avatarKeyOf(id) : coverKeyOf(id);
        const size = kind === "avatar" ? AVATAR_SIZE : COVER_WIDTH;
        let stored: unknown;
        try {
            stored = await (await this.database()).store("kv").get(key);
        } catch (error) {
            console.error(`[profile] reading ${key} failed`, error);
            this.reportUnreadable(id, kind);
            return;
        }
        if (stored === undefined) return;
        if (!(stored instanceof Blob)) {
            console.warn(`[profile] ${key} is not an image blob`, stored);
            this.reportUnreadable(id, kind);
            return;
        }
        const texture = await textureFromBlob(stored, size);
        if (!texture) {
            console.warn(`[profile] ${key} could not be decoded as an image`);
            this.reportUnreadable(id, kind);
            return;
        }
        // Removed (or replaced by an upload) while it was loading.
        if (this.pictures.get(id)?.[kind] !== target || target.value) texture.destroy(true);
        else target.value = texture;
    }

    private reportUnreadable(id: UserId, kind: PictureKind): void {
        const user = this.store.byId(id);
        const warning = `${id}:${kind}`;
        if (!user || this.warnedPictures.has(warning)) return;
        this.warnedPictures.add(warning);
        this.pictureUnreadable.emit(user, kind);
    }

    /** Release a removed user's textures (after everything bound to them has switched away). */
    private dropPictures(id: UserId): void {
        const pictures = this.pictures.get(id);
        if (!pictures) return;
        this.pictures.delete(id);
        replaceTexture(pictures.avatar, null);
        replaceTexture(pictures.cover, null);
    }
}

/** Set a picture bindable, destroying the texture it held once every listener has moved on. */
function replaceTexture(target: Bindable<Texture | null>, texture: Texture | null): void {
    const old = target.value;
    target.value = texture;
    // Bindable listeners run synchronously, so nothing shows `old` any more.
    if (old && old !== texture) old.destroy(true);
}

/** Who plays when the users can't be read at all: a Guest that is never saved. */
function unsavedGuest(): UserRecord {
    return {
        id: newUserId(),
        name: DEFAULT_PLAYER_NAME,
        nameKey: nameKeyOf(DEFAULT_PLAYER_NAME),
        createdAt: Date.now(),
    };
}

/** Decode a picked image file; null (with a reason) when it isn't a usable image. */
export async function decodeImageFile(file: Blob): Promise<{ image: ImageBitmap } | { error: string }> {
    if (file.type && !file.type.startsWith("image/")) return { error: "That file is not an image." };
    if (file.size > MAX_UPLOAD_BYTES) return { error: "That image is too large (20 MB at most)." };
    try {
        const image = await createImageBitmap(file);
        if (image.width < 1 || image.height < 1) return { error: "That image is empty." };
        return { image };
    } catch {
        return { error: "That image could not be read." };
    }
}

/** Open the browser's file dialog for one image. */
export function pickImageFile(): Promise<File | null> {
    return new Promise((resolve) => {
        const el = document.createElement("input");
        el.type = "file";
        el.accept = "image/png,image/jpeg,image/webp,image/gif,image/bmp";
        el.onchange = () => resolve(el.files?.[0] ?? null);
        el.oncancel = () => resolve(null);
        openFileDialog(el);
    });
}

/** Draw `crop` of the image downscaled into at most maxW × maxH and encode it. */
async function renderCrop(image: ImageBitmap, crop: CropRect, maxW: number, maxH: number, type: string): Promise<Blob> {
    const { w, h } = outputSize(crop, maxW, maxH);
    const canvas: OffscreenCanvas | HTMLCanvasElement =
        typeof OffscreenCanvas !== "undefined"
            ? new OffscreenCanvas(w, h)
            : Object.assign(document.createElement("canvas"), { width: w, height: h });
    const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!ctx) throw new Error("2D canvas unavailable");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (type === "image/jpeg") {
        ctx.fillStyle = cssRgba(Colors.black, 1);
        ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
    if ("convertToBlob" in canvas) return canvas.convertToBlob({ type, quality: ENCODE_QUALITY });
    return new Promise((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), type, ENCODE_QUALITY)
    );
}
