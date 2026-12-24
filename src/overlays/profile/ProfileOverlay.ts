import { Container, FillGradient, Graphics, type Text, type Texture } from "pixi.js";
import type { Game } from "@/app/Game";
import { Overlay } from "@/app/Overlay";
import { decodeImageFile, pickImageFile } from "@/app/Profile";
import { cssRgba, lerpColor } from "@/core/color";
import { tween } from "@/core/Tweener";
import type { Action } from "@/input/bindings";
import { AvatarCropper } from "@/overlays/profile/AvatarCropper";
import { ProfileView } from "@/overlays/profile/ProfileView";
import { deleteUser } from "@/overlays/profile/userDataFlows";
import { PLAYER_NAME_MAX, validatePlayerName } from "@/storage/profile";
import { userErrorMessage } from "@/storage/users";
import { Avatar } from "@/ui/Avatar";
import { Box, drawRoundedRect } from "@/ui/Box";
import { Button, IconButton } from "@/ui/Button";
import { fillCover } from "@/ui/coverFill";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { TextBox } from "@/ui/TextBox";
import { Triangles } from "@/ui/Triangles";
import { fitText, label } from "@/ui/text";
import { Colors, KangaColors, KangaMetrics, KangaStatusColors, Metrics } from "@/ui/theme";

const WIDTH = 560;
const COVER_H = 170;
const AVATAR = 112;
const PAD = 24;
/** The card's corner radius, px. */
const CARD_RADIUS = 10;
/** The card's outline width, px. */
const CARD_BORDER_WIDTH = 1;
/** The profile picture's corner radius and the width of its accent ring, px. */
const AVATAR_RADIUS = 16;
const AVATAR_RING_WIDTH = 1.5;
/** How far the banner's gradient ends mix from the card toward the brand's two ends (0–1). */
const BANNER_TINT = 0.3;

/** Backdrop dim behind the card (0–1 alpha). */
const BACKDROP_ALPHA = 0.6;
/** The banner shade starts this far down the banner (0–1) and runs to its bottom. */
const SHADE_TOP_FRACTION = 0.35;
/** Gap between the profile picture and the name (px), and how far the name's bottom sits above the banner's bottom. */
const NAME_LEFT_GAP = 18;
const NAME_BOTTOM_RISE = 30;
/** The close button's size and its margin from the card's top and right edges (px). */
const CLOSE_BUTTON_SIZE = 32;
const CLOSE_BUTTON_MARGIN = 8;

/** Gap (px) from the banner's bottom to the first heading, in the editor and the crop step. */
const CONTENT_TOP_GAP = 64;
/**
 * Editor layout (px): a heading's height, the save button's width, the name
 * row's height and spacing, the hint's spacing, the gap between the two
 * columns, the picture / banner buttons' height and spacing, and the note
 * line's spacing (each spacing is how far that line advances the layout).
 */
const HEADING_HEIGHT = 28;
const SAVE_BUTTON_WIDTH = 96;
const NAME_ROW_HEIGHT = 40;
const NAME_ROW_SPACING = 46;
const NAME_HINT_SPACING = 32;
const COLUMN_GAP = 20;
const IMAGE_BUTTON_HEIGHT = 36;
const IMAGE_BUTTON_SPACING = 44;
const NOTE_SPACING = 30;
/** "Delete profile data…" at the bottom of the editor: its gap above, width, and the space it takes with its gap below (px). */
const DELETE_TOP_GAP = 14;
const DELETE_BUTTON_WIDTH = 220;
const DELETE_SPACING = IMAGE_BUTTON_HEIGHT + 24;

/** Crop step (px): the crop frame's size, the cropper's gap below the banner, and the save / cancel buttons' sizes. */
const CROP_FRAME_SIZE = 240;
const CROPPER_TOP_GAP = 100;
const CROP_SAVE_WIDTH = 160;
const CROP_CANCEL_WIDTH = 120;
const CROP_BUTTON_HEIGHT = 38;

/** Space kept free around the card (px, vertical and horizontal) when it shrinks to fit the window, and its smallest scale. */
const FIT_MARGIN_VERTICAL = 20;
const FIT_MARGIN_HORIZONTAL = 32;
const MIN_CARD_SCALE = 0.5;
/** How far below its resting place (px) the card slides in from and out to. */
const POP_OFFSET = 40;

/** The mode switch below the banner (View profile ⇄ Edit profile): its size and its gap below the banner (px). */
const MODE_BUTTON_WIDTH = 150;
const MODE_BUTTON_HEIGHT = 34;
const MODE_BUTTON_TOP = 14;

/** "Delete profile data…"'s scene label (the e2e clicks it by this). */
export const DELETE_PROFILE_DATA_LABEL = "delete profile data";
/** The mode switch's scene label (the e2e clicks it by this). */
export const PROFILE_MODE_BUTTON_LABEL = "profile mode";
/** The card's scene label (the e2e checks it lies inside the window). */
export const PROFILE_CARD_LABEL = "profile card";

/** What the profile shows: the stats page (lazer's profile) or the editor. */
export type ProfileMode = "view" | "edit";

/** Opacity of the black shade at the cover's bottom edge (it is clear at the top). */
const COVER_SHADE_BOTTOM_ALPHA = 0.7;

let bannerTint: FillGradient | null = null;
/** The default banner: the card tinted toward strokeFrom on the left and strokeTo on the right. */
function bannerGradient(): FillGradient {
    bannerTint ??= new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 1, y: 0 },
        colorStops: [
            { offset: 0, color: lerpColor(KangaColors.card, KangaColors.strokeFrom, BANNER_TINT) },
            { offset: 1, color: lerpColor(KangaColors.card, KangaColors.strokeTo, BANNER_TINT) },
        ],
        textureSpace: "local",
    });
    return bannerTint;
}

let coverShade: FillGradient | null = null;
/** Darkens the banner's bottom so the name reads on any picture. */
function shade(): FillGradient {
    coverShade ??= new FillGradient({
        type: "linear",
        start: { x: 0, y: 0 },
        end: { x: 0, y: 1 },
        colorStops: [
            { offset: 0, color: cssRgba(Colors.black, 0) },
            { offset: 1, color: cssRgba(Colors.black, COVER_SHADE_BOTTOM_ALPHA) },
        ],
        textureSpace: "local",
    });
    return coverShade;
}

/** Global actions that still work over the profile (everything else stays here). */
const PASS_THROUGH: readonly Action[] = [
    "toggleSettings",
    "toggleNotifications",
    "volumeUp",
    "volumeDown",
    "toggleMute",
    "screenshot",
    "fullscreen",
    "toggleFps",
];

/**
 * The local player's profile (lazer's user profile, offline): the banner,
 * profile picture and name over one of two bodies. View shows the
 * statistics (osu-web's profile page: pp, play time, grades, stats, best
 * performance, history), scrolling when it is taller than the window. Edit
 * changes the name, picture and banner; a new picture goes through a crop
 * editor before it is downscaled and stored, and the banner is centre-cropped.
 */
export class ProfileOverlay extends Overlay {
    private readonly card = new Container();
    private readonly cover = new Graphics();
    private readonly coverDrift: Triangles;
    /** Outline around the whole card, above the banner. */
    private readonly outline = new Graphics();
    private readonly avatarRing = new Graphics();
    private readonly coverShadeG = new Graphics();
    private readonly avatar: Avatar;
    private readonly nameText: Text;
    private readonly subtitle: Text;
    private readonly body = new Box({ color: KangaColors.card, radius: CARD_RADIUS, corners: "bottom" });
    private readonly closeButton = new IconButton("close", { size: CLOSE_BUTTON_SIZE, circle: true });
    private readonly modeButton: Button;
    private mode: ProfileMode = "view";
    // Viewing
    private readonly viewScroll = new ScrollContainer();
    private readonly profileView = new ProfileView(WIDTH - PAD * 2);
    // Profile editing
    private readonly editor = new Container();
    private readonly nameBox: TextBox;
    private readonly saveName: Button;
    private readonly nameHint: Text;
    private readonly uploadAvatar: Button;
    private readonly removeAvatar: Button;
    private readonly uploadCover: Button;
    private readonly removeCover: Button;
    // Crop step
    private readonly cropView = new Container();
    private readonly cropTitle: Text;
    private readonly cropSave: Button;
    private readonly cropCancel: Button;
    private cropper: AvatarCropper | null = null;
    private cropImage: ImageBitmap | null = null;
    private busy = false;
    private viewW = 0;
    private viewH = 0;
    private cardH = 0;
    /** The card's height while editing (the crop step changes it). */
    private readonly editorH: number;

    constructor(game: Game) {
        super(game);
        this.backdropAlpha = BACKDROP_ALPHA;
        const p = game.profile;
        this.coverDrift = new Triangles(game.skin.tex("hexagonOutline"), {
            colorLight: KangaColors.strokeTo,
            colorDark: KangaColors.strokeFrom,
            maskRadius: CARD_RADIUS,
            velocity: 0.4,
            density: 1,
            alpha: KangaMetrics.driftAlpha,
        });
        this.avatar = new Avatar(AVATAR, p.avatar, { radius: AVATAR_RADIUS });
        this.avatarRing
            .roundRect(
                -AVATAR_RING_WIDTH / 2,
                -AVATAR_RING_WIDTH / 2,
                AVATAR + AVATAR_RING_WIDTH,
                AVATAR + AVATAR_RING_WIDTH,
                AVATAR_RADIUS + AVATAR_RING_WIDTH / 2
            )
            .stroke({ width: AVATAR_RING_WIDTH, color: KangaColors.strokeFrom });
        this.nameText = label("", { size: 30, weight: "700", color: KangaColors.foreground, shadow: true });
        this.nameText.anchor.set(0, 1);
        this.subtitle = label("", { size: 14, weight: "600", color: KangaColors.muted, shadow: true });
        this.subtitle.anchor.set(0, 1);
        this.closeButton.onActivate = () => this.hide();
        this.modeButton = new Button("Edit profile", {
            color: KangaColors.border,
            width: MODE_BUTTON_WIDTH,
            height: MODE_BUTTON_HEIGHT,
            fontSize: 14,
        });
        this.modeButton.label = PROFILE_MODE_BUTTON_LABEL;
        this.modeButton.position.set(WIDTH - PAD - MODE_BUTTON_WIDTH, COVER_H + MODE_BUTTON_TOP);
        this.modeButton.onActivate = () => this.setMode(this.mode === "view" ? "edit" : "view");
        this.viewScroll.content.addChild(this.profileView);
        this.viewScroll.position.set(PAD, COVER_H + CONTENT_TOP_GAP);

        this.nameBox = new TextBox({
            placeholder: "Your name",
            maxLength: PLAYER_NAME_MAX * 2,
        });
        this.saveName = new Button("Save", {
            color: KangaColors.strokeFrom,
            width: SAVE_BUTTON_WIDTH,
            height: NAME_ROW_HEIGHT,
        });
        this.saveName.onActivate = () => void this.commitName();
        this.nameBox.committed.add(() => void this.commitName());
        this.nameBox.changed.add((v) => this.updateNameHint(v));
        this.nameHint = label("", { size: 13, weight: "600" });
        const btn = (text: string, icon: "upload" | "trash" | "image", color: number) =>
            new Button(text, { color, icon, width: 200, height: IMAGE_BUTTON_HEIGHT, fontSize: 14 });
        this.uploadAvatar = btn("Upload picture", "upload", KangaColors.strokeFrom);
        this.removeAvatar = btn("Use default", "trash", KangaColors.border);
        this.uploadCover = btn("Upload banner", "image", KangaColors.strokeFrom);
        this.removeCover = btn("Use default", "trash", KangaColors.border);
        this.uploadAvatar.onActivate = () => void this.chooseAvatar();
        this.removeAvatar.onActivate = () => void this.run(() => p.removeAvatar());
        this.uploadCover.onActivate = () => void this.chooseCover();
        this.removeCover.onActivate = () => void this.run(() => p.removeCover());
        const heading = (t: string) => label(t, { size: 16, weight: "700", color: KangaColors.foreground });
        const nameHead = heading("Display name");
        const avatarHead = heading("Profile picture");
        const coverHead = heading("Banner");
        const avatarNote = label("Cropped square, saved on this device.", {
            size: 12,
            weight: "500",
            color: KangaColors.muted,
        });
        const coverNote = label("Centre-cropped to a wide strip.", {
            size: 12,
            weight: "500",
            color: KangaColors.muted,
        });
        // Layout of the editor (card-local, below the banner).
        let y = COVER_H + CONTENT_TOP_GAP;
        nameHead.position.set(PAD, y);
        y += HEADING_HEIGHT;
        this.nameBox.resize(WIDTH - PAD * 2 - SAVE_BUTTON_WIDTH - 10, NAME_ROW_HEIGHT);
        this.nameBox.position.set(PAD, y);
        this.saveName.position.set(WIDTH - PAD - SAVE_BUTTON_WIDTH, y);
        y += NAME_ROW_SPACING;
        this.nameHint.position.set(PAD, y);
        y += NAME_HINT_SPACING;
        const half = (WIDTH - PAD * 2 - COLUMN_GAP) / 2;
        avatarHead.position.set(PAD, y);
        coverHead.position.set(PAD + half + COLUMN_GAP, y);
        y += HEADING_HEIGHT;
        for (const [b, x] of [
            [this.uploadAvatar, PAD],
            [this.uploadCover, PAD + half + COLUMN_GAP],
        ] as const)
            b.resize(half, IMAGE_BUTTON_HEIGHT).position.set(x, y);
        y += IMAGE_BUTTON_SPACING;
        for (const [b, x] of [
            [this.removeAvatar, PAD],
            [this.removeCover, PAD + half + COLUMN_GAP],
        ] as const)
            b.resize(half, IMAGE_BUTTON_HEIGHT).position.set(x, y);
        y += IMAGE_BUTTON_SPACING;
        avatarNote.position.set(PAD, y);
        coverNote.position.set(PAD + half + COLUMN_GAP, y);
        fitText(avatarNote, half);
        fitText(coverNote, half);
        y += NOTE_SPACING + DELETE_TOP_GAP;
        // Plan PR 3: deleting lives at the bottom of Edit mode, behind card C's hold.
        const deleteData = new Button("Delete profile data…", {
            color: KangaStatusColors.danger,
            icon: "trash",
            width: DELETE_BUTTON_WIDTH,
            height: IMAGE_BUTTON_HEIGHT,
            fontSize: 14,
        });
        deleteData.position.set(PAD, y);
        deleteData.label = DELETE_PROFILE_DATA_LABEL;
        deleteData.onActivate = () => {
            const user = p.current.value;
            if (user) void deleteUser(game, user);
        };
        y += DELETE_SPACING;
        this.cardH = this.editorH = y;
        this.editor.addChild(
            nameHead,
            this.nameBox,
            this.saveName,
            this.nameHint,
            avatarHead,
            coverHead,
            this.uploadAvatar,
            this.uploadCover,
            this.removeAvatar,
            this.removeCover,
            avatarNote,
            coverNote,
            deleteData
        );

        this.cropTitle = label("Crop your picture", { size: 18, weight: "700", color: KangaColors.foreground });
        this.cropSave = new Button("Save picture", {
            color: "brand",
            width: CROP_SAVE_WIDTH,
            height: CROP_BUTTON_HEIGHT,
        });
        this.cropCancel = new Button("Cancel", {
            color: KangaColors.border,
            width: CROP_CANCEL_WIDTH,
            height: CROP_BUTTON_HEIGHT,
        });
        this.cropSave.onActivate = () => void this.saveCrop();
        this.cropCancel.onActivate = () => this.closeCrop();
        this.cropView.addChild(this.cropTitle, this.cropSave, this.cropCancel);
        this.cropView.visible = false;

        this.body.position.set(0, COVER_H);
        this.card.addChild(
            this.body,
            this.cover,
            this.coverDrift,
            this.coverShadeG,
            this.outline,
            this.avatar,
            this.avatarRing,
            this.nameText,
            this.subtitle,
            this.closeButton,
            this.modeButton,
            this.viewScroll,
            this.editor,
            this.cropView
        );
        this.card.label = PROFILE_CARD_LABEL;
        this.card.eventMode = "static";
        this.addChild(this.card);
        this.disposer.add(p.name.bind(() => this.drawHeader(), true));
        this.disposer.add(p.cover.bind(() => this.drawHeader()));
        this.disposer.add(game.statistics.current.bind(() => this.updateView(), true));
        this.disposer.add(p.avatar.bind(() => this.updateButtons(), true));
        this.disposer.add(p.cover.bind(() => this.updateButtons(), true));
        this.disposer.add(
            this.state.bind((open) => {
                if (open) this.onOpen();
                else this.closeCrop();
            })
        );
        this.applyMode();
        this.drawCard();
    }

    /** Show the stats page or the editor. Open the overlay with Game.openProfile, which lays it out first. */
    setMode(mode: ProfileMode): void {
        if (mode === this.mode) return;
        this.mode = mode;
        if (mode === "view") this.closeCrop();
        this.nameBox.blur();
        this.applyMode();
    }

    private applyMode(): void {
        const viewing = this.mode === "view";
        this.viewScroll.visible = viewing;
        this.editor.visible = !viewing && !this.cropper;
        this.modeButton.caption = viewing ? "Edit profile" : "View profile";
        if (viewing) this.updateView();
        else this.setCardHeight(this.cropper ? this.cardH : this.editorH);
    }

    /** Refresh the stats page and fit the card to it (at most the window's height, scrolling beyond). */
    private updateView(): void {
        const statistics = this.game.statistics.current.value;
        if (statistics) this.profileView.update(statistics, Date.now());
        if (this.mode !== "view") return;
        this.fitViewHeight();
    }

    private fitViewHeight(): void {
        const contentTop = COVER_H + CONTENT_TOP_GAP;
        const wanted = contentTop + this.profileView.contentHeight + PAD;
        const available = this.viewH - Metrics.toolbarHeight - FIT_MARGIN_VERTICAL * 2;
        const height = available > contentTop ? Math.min(wanted, available) : wanted;
        this.viewScroll.contentHeight = this.profileView.contentHeight;
        this.viewScroll.resize(WIDTH - PAD * 2, height - contentTop - PAD);
        this.setCardHeight(height);
    }

    private onOpen(): void {
        this.nameBox.setValue(this.game.profile.name.value, false);
        this.updateNameHint(this.nameBox.value);
        void this.game.scores
            .all()
            .then((list) => {
                const n = list.length;
                this.subtitle.text = `Local player · ${n} score${n === 1 ? "" : "s"} set on this device`;
            })
            .catch(() => (this.subtitle.text = "Local player"));
    }

    private drawHeader(): void {
        const tex: Texture | null = this.game.profile.cover.value;
        const g = this.cover.clear();
        if (tex) fillCover(g, tex, 0, 0, WIDTH, COVER_H, CARD_RADIUS, { corners: "top" });
        this.coverDrift.visible = !tex;
        this.coverDrift.resize(WIDTH, COVER_H);
        this.coverShadeG
            .clear()
            .rect(0, COVER_H * SHADE_TOP_FRACTION, WIDTH, COVER_H * (1 - SHADE_TOP_FRACTION))
            .fill(shade());
        const textX = PAD + AVATAR + NAME_LEFT_GAP;
        fitText(this.nameText, WIDTH - textX - PAD, this.game.profile.name.value);
        this.nameText.position.set(textX, COVER_H - NAME_BOTTOM_RISE);
        this.subtitle.position.set(textX, COVER_H - 10);
    }

    private drawCard(): void {
        this.body.resize(WIDTH, this.cardH - COVER_H);
        this.drawOutline();
        this.avatar.position.set(PAD, COVER_H - AVATAR / 2 - 10);
        this.avatarRing.position.copyFrom(this.avatar.position);
        this.closeButton.position.set(WIDTH - (CLOSE_BUTTON_SIZE + CLOSE_BUTTON_MARGIN), CLOSE_BUTTON_MARGIN);
        // Banner backing (under the drifting hexagons / picture).
        const banner = new Graphics();
        drawRoundedRect(banner, 0, 0, WIDTH, COVER_H, CARD_RADIUS, "top").fill(bannerGradient());
        this.card.addChildAt(banner, 0);
        this.card.pivot.set(WIDTH / 2, this.cardH / 2);
        this.drawHeader();
        this.place();
    }

    /** 1 px border around the whole card (banner and body). */
    private drawOutline(): void {
        this.outline
            .clear()
            .roundRect(
                CARD_BORDER_WIDTH / 2,
                CARD_BORDER_WIDTH / 2,
                WIDTH - CARD_BORDER_WIDTH,
                this.cardH - CARD_BORDER_WIDTH,
                CARD_RADIUS - CARD_BORDER_WIDTH / 2
            )
            .stroke({ width: CARD_BORDER_WIDTH, color: KangaColors.border });
    }

    private updateNameHint(v: string): void {
        const check = validatePlayerName(v);
        const same = check.ok && check.name === this.game.profile.name.value;
        this.nameHint.text = check.ok
            ? same
                ? `Shown on your scores and leaderboards (up to ${PLAYER_NAME_MAX} characters).`
                : "Press Enter or Save to use this name."
            : check.error;
        this.nameHint.tint = check.ok ? KangaColors.muted : KangaStatusColors.danger;
        this.saveName.enabled = check.ok && !same;
    }

    private async commitName(): Promise<void> {
        const result = await this.game.profile.rename(this.nameBox.value);
        if (!result.ok) {
            this.game.uiSounds.play("UI/generic-error");
            if (result.error.code === "storage-failed") this.game.notifications.error(userErrorMessage(result.error));
            this.nameHint.text = userErrorMessage(result.error);
            this.nameHint.tint = KangaStatusColors.danger;
            this.saveName.enabled = false;
            return;
        }
        const { name } = result.value;
        this.nameBox.setValue(name, false);
        this.nameBox.blur();
        this.updateNameHint(name);
        this.game.notifications.success(`Your name is now ${name}.`);
    }

    private updateButtons(): void {
        this.removeAvatar.enabled = !this.busy && !!this.game.profile.avatar.value;
        this.removeCover.enabled = !this.busy && !!this.game.profile.cover.value;
        this.uploadAvatar.enabled = this.uploadCover.enabled = !this.busy;
    }

    private async run(fn: () => Promise<void>): Promise<void> {
        if (this.busy) return;
        this.busy = true;
        this.updateButtons();
        try {
            await fn();
        } catch (e) {
            console.warn("[profile] update failed", e);
            this.game.notifications.error("Your profile could not be saved.");
        } finally {
            this.busy = false;
            this.updateButtons();
        }
    }

    private async pickImage(): Promise<ImageBitmap | null> {
        const file = await pickImageFile();
        if (!file) return null;
        const r = await decodeImageFile(file);
        if ("error" in r) {
            this.game.notifications.error(r.error);
            return null;
        }
        return r.image;
    }

    private async chooseAvatar(): Promise<void> {
        const image = await this.pickImage();
        if (image) this.openCrop(image);
    }

    private async chooseCover(): Promise<void> {
        const image = await this.pickImage();
        if (!image) return;
        await this.run(() => this.game.profile.setCover(image));
        image.close();
    }

    /** Switch the body to the crop editor for a freshly picked picture. */
    openCrop(image: ImageBitmap): void {
        this.closeCrop();
        this.setMode("edit");
        if (!this.isOpen) this.show();
        this.cropImage = image;
        const cropper = new AvatarCropper(image, CROP_FRAME_SIZE);
        this.cropper = cropper;
        const left = (WIDTH - cropper.w) / 2;
        this.cropTitle.position.set(PAD, COVER_H + CONTENT_TOP_GAP);
        cropper.position.set(left, COVER_H + CROPPER_TOP_GAP);
        const by = cropper.y + cropper.h + 10;
        this.cropSave.position.set(WIDTH - PAD - CROP_SAVE_WIDTH, by);
        this.cropCancel.position.set(WIDTH - PAD - CROP_SAVE_WIDTH - 10 - CROP_CANCEL_WIDTH, by);
        this.cropView.addChild(cropper);
        this.cropView.visible = true;
        this.editor.visible = false;
        this.setCardHeight(by + CROP_BUTTON_HEIGHT + PAD);
    }

    private closeCrop(): void {
        this.cropper?.destroy();
        this.cropper = null;
        this.cropImage?.close();
        this.cropImage = null;
        this.cropView.visible = false;
        this.editor.visible = this.mode === "edit";
        if (this.mode === "edit") this.setCardHeight(this.editorH);
    }

    private setCardHeight(h: number): void {
        if (h === this.cardH) return;
        this.cardH = h;
        this.body.resize(WIDTH, h - COVER_H);
        this.drawOutline();
        this.card.pivot.set(WIDTH / 2, h / 2);
        this.place();
    }

    private async saveCrop(): Promise<void> {
        const cropper = this.cropper,
            image = this.cropImage;
        if (!cropper || !image) return;
        const crop = cropper.crop;
        await this.run(() => this.game.profile.setAvatar(image, crop));
        this.closeCrop();
    }

    /** Centred below the toolbar, shrunk to fit short windows. */
    private place(): void {
        const top = Metrics.toolbarHeight;
        const scale = Math.min(
            1,
            (this.viewH - top - FIT_MARGIN_VERTICAL) / this.cardH,
            (this.viewW - FIT_MARGIN_HORIZONTAL) / WIDTH
        );
        this.card.scale.set(Math.max(MIN_CARD_SCALE, scale));
        this.card.position.set(this.viewW / 2, this.centreY);
    }

    private get centreY(): number {
        return Metrics.toolbarHeight + (this.viewH - Metrics.toolbarHeight) / 2;
    }

    protected popIn(): void {
        this.card.alpha = 0;
        this.card.y = this.centreY + POP_OFFSET;
        tween(this.card, { alpha: 1, y: this.centreY }, { duration: 500, ease: "OutQuint" });
    }

    protected async popOut(): Promise<void> {
        this.nameBox.blur();
        await tween(this.card, { alpha: 0, y: this.centreY + POP_OFFSET }, { duration: 250, ease: "OutQuint" })
            .finished;
    }

    protected layout(w: number, h: number): void {
        this.viewW = w;
        this.viewH = h;
        if (this.mode === "view") this.fitViewHeight();
        this.place();
    }

    override onKey(e: KeyboardEvent, action: Action | null): boolean {
        if (action === "back") {
            if (this.cropper) this.closeCrop();
            else this.hide();
            return true;
        }
        const is = (a: Action) => this.game.input.matches(e, a);
        return !PASS_THROUGH.some(is);
    }
}
