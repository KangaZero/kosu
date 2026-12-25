import { Container, Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { formatPerformance } from "@/core/format";
import { tween } from "@/core/Tweener";
import { strings } from "@/localisation";
import { formatProfileAccuracy } from "@/overlays/profile/profileRows";
import { addUser, switchUser } from "@/overlays/profile/userActions";
import { exportUsers, importUserData } from "@/overlays/profile/userDataFlows";
import { MAX_USERS, type UserRecord } from "@/storage/users";
import { Avatar } from "@/ui/Avatar";
import { Box } from "@/ui/Box";
import { Button } from "@/ui/Button";
import { type IconName, icon } from "@/ui/icons";
import { reducedMotion } from "@/ui/motion";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { fitText, label } from "@/ui/text";
import { HOVERED_CARD_COLOR, KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiContext, uiSounds } from "@/ui/UIContext";

/** The card's width, padding, corner radius and gap to the screen edge (px). */
const CARD_WIDTH = 300;
const PAD = 14;
const CARD_RADIUS = 10;
const SCREEN_EDGE = 8;
/** Header (px): the avatar's size and corner radius, the gap after it, and the subtitle's top. */
const HEADER_AVATAR = 44;
const HEADER_AVATAR_RADIUS = 8;
const HEADER_GAP = 12;
const SUBTITLE_TOP = 24;
/** Stats row (px): its top gap, label to value gap, and height. */
const STATS_GAP = 14;
const STAT_VALUE_TOP = 16;
const STATS_HEIGHT = 40;
/** Buttons (px): height and the gap between and around them. */
const BUTTON_HEIGHT = 32;
const BUTTON_GAP = 8;
/** User rows (px): height, avatar size, the gap after the avatar; the list scrolls past this many rows (round 8). */
const ROW_HEIGHT = 34;
const ROW_AVATAR = 24;
const ROW_AVATAR_GAP = 10;
const VISIBLE_ROWS = 8;
/** The divider's gap above and below (px). */
const DIVIDER_GAP = 10;
/** Font sizes (px). */
const NAME_SIZE = 16;
const SMALL_SIZE = 12;
const VALUE_SIZE = 18;
const ROW_SIZE = 14;
const BUTTON_SIZE = 13;
/** Open and close animations (ms) and how far the card slides down as it opens (px). */
const OPEN_MS = 200;
const CLOSE_MS = 150;
const OPEN_SLIDE = 8;

/** The card's scene label (the e2e finds it by this). */
export const USER_CARD_LABEL = "user card";

/** One clickable line in the user list: a user, or "Add user…". */
class UserRow extends UIComponent {
    private readonly hover = new Graphics();

    constructor(content: Container, width: number) {
        super();
        this.addChild(this.hover, content);
        this.makeInteractive();
        this.resize(width, ROW_HEIGHT);
    }

    protected override onResize(width: number, height: number): void {
        this.updateHitArea();
        this.hover
            .clear()
            .roundRect(0, 0, width, height, CARD_RADIUS / 2)
            .fill(HOVERED_CARD_COLOR);
        this.hover.alpha = 0;
    }

    protected override onHoverChange(hovered: boolean): void {
        this.hover.alpha = hovered && this.enabled ? 1 : 0;
    }
}

/**
 * The toolbar user chip's card (lazer's UserRankPanel, offline): the current
 * user with their local pp and accuracy, View profile and Edit profile, then
 * every local user (the current one ticked) to switch to, Add user…, Local
 * rankings (plan PR 4), and Export my data… / Import data… (plan PR 3).
 * One is open at a time; a click outside, Back or any action closes it.
 */
export class UserCard extends UIComponent {
    private static current: UserCard | null = null;
    private readonly background = new Box({
        color: KangaColors.card,
        radius: CARD_RADIUS,
        border: { width: 1, color: KangaColors.border },
    });
    private closed = false;

    /** Open the card under the chip (`anchor` in global coordinates), or close it when it is open. */
    static toggle(game: Game, anchor: { x: number; y: number }): void {
        if (UserCard.current) {
            UserCard.current.close();
            return;
        }
        const card = new UserCard(game);
        UserCard.current = card;
        const layer = uiContext().popupLayer;
        const viewport = uiContext().viewport();
        const point = layer.toLocal(anchor);
        const right = layer.toLocal({ x: viewport.width, y: 0 }).x - SCREEN_EDGE;
        card.position.set(Math.min(point.x, right - CARD_WIDTH), point.y);
        uiContext().popups.open(card, () => card.close());
        uiSounds()?.play("UI/menu-open");
        card.alpha = 0;
        if (!reducedMotion.value) card.y -= OPEN_SLIDE;
        tween(card, { alpha: 1, y: point.y }, { duration: OPEN_MS, ease: "OutQuint" });
    }

    static get isOpen(): boolean {
        return UserCard.current !== null;
    }

    private constructor(private readonly game: Game) {
        super();
        this.label = USER_CARD_LABEL;
        this.eventMode = "static";
        const { profile } = game;
        const common = strings().profile.common;
        const text = strings().profile.card;
        const innerWidth = CARD_WIDTH - PAD * 2;
        this.addChild(this.background);

        const avatar = new Avatar(HEADER_AVATAR, profile.avatar, { radius: HEADER_AVATAR_RADIUS });
        avatar.position.set(PAD, PAD);
        const name = label("", { size: NAME_SIZE, weight: "700", color: KangaColors.foreground });
        const subtitle = label(common.localPlayer, { size: SMALL_SIZE, weight: "600", color: KangaColors.muted });
        const textX = PAD + HEADER_AVATAR + HEADER_GAP;
        name.position.set(textX, PAD);
        subtitle.position.set(textX, PAD + SUBTITLE_TOP);
        this.disposer.add(profile.name.bind((value) => fitText(name, CARD_WIDTH - textX - PAD, value), true));
        this.addChild(avatar, name, subtitle);

        let y = PAD + HEADER_AVATAR + STATS_GAP;
        const columnWidth = innerWidth / 2;
        const performance = this.stat(common.localPp, PAD, y);
        const accuracy = this.stat(common.accuracy, PAD + columnWidth, y);
        this.disposer.add(
            game.statistics.current.bind((statistics) => {
                performance.text = statistics ? formatPerformance(statistics.performance.pp) : "—";
                accuracy.text = statistics ? formatProfileAccuracy(statistics.performance.accuracy) : "—";
            }, true)
        );
        y += STATS_HEIGHT + BUTTON_GAP;

        const buttonWidth = (innerWidth - BUTTON_GAP) / 2;
        const view = new Button(common.viewProfile, {
            color: "brand",
            width: buttonWidth,
            height: BUTTON_HEIGHT,
            fontSize: BUTTON_SIZE,
        });
        const edit = new Button(common.editProfile, {
            color: KangaColors.border,
            width: buttonWidth,
            height: BUTTON_HEIGHT,
            fontSize: BUTTON_SIZE,
        });
        view.position.set(PAD, y);
        edit.position.set(PAD + buttonWidth + BUTTON_GAP, y);
        view.onActivate = () => this.closeThen(() => game.openProfile("view"));
        edit.onActivate = () => this.closeThen(() => game.openProfile("edit"));
        this.addChild(view, edit);
        y += BUTTON_HEIGHT + DIVIDER_GAP;

        const divider = new Graphics().rect(PAD, y, innerWidth, 1).fill(KangaColors.border);
        this.addChild(divider);
        y += DIVIDER_GAP;

        const users = profile.users.value;
        const list = new ScrollContainer();
        users.forEach((user, index) => {
            const row = this.userRow(user, innerWidth, user.id === profile.current.value?.id);
            row.y = index * ROW_HEIGHT;
            list.content.addChild(row);
        });
        list.contentHeight = users.length * ROW_HEIGHT;
        list.resize(innerWidth, Math.min(users.length, VISIBLE_ROWS) * ROW_HEIGHT);
        list.position.set(PAD, y);
        this.addChild(list);
        y += list.h;

        const add = this.actionRow("user", text.addUser, "add user", innerWidth);
        add.position.set(PAD, y);
        add.enabled = users.length < MAX_USERS;
        if (!add.enabled) add.tooltip = text.userLimit(MAX_USERS);
        add.onActivate = () => this.closeThen(() => void addUser(game));
        const rankings = this.actionRow("trophy", text.localRankings, "local rankings", innerWidth);
        rankings.position.set(PAD, y + ROW_HEIGHT);
        rankings.onActivate = () => this.closeThen(() => game.openRankings());
        this.addChild(add, rankings);
        y += ROW_HEIGHT * 2 + DIVIDER_GAP;

        const dataDivider = new Graphics().rect(PAD, y, innerWidth, 1).fill(KangaColors.border);
        this.addChild(dataDivider);
        y += DIVIDER_GAP;
        const exportRow = this.actionRow("download", text.exportData, "export data", innerWidth);
        exportRow.position.set(PAD, y);
        exportRow.onActivate = () => this.closeThen(() => void exportUsers(game));
        y += ROW_HEIGHT;
        const importRow = this.actionRow("fileImport", text.importData, "import data", innerWidth);
        importRow.position.set(PAD, y);
        importRow.onActivate = () => this.closeThen(() => void importUserData(game));
        this.addChild(exportRow, importRow);
        y += ROW_HEIGHT + PAD;

        this.background.resize(CARD_WIDTH, y);
        this.resize(CARD_WIDTH, y);
    }

    private stat(caption: string, x: number, y: number): Text {
        const name = label(caption, { size: SMALL_SIZE, weight: "600", color: KangaColors.muted });
        const value = label("—", { size: VALUE_SIZE, weight: "800", color: KangaColors.foreground });
        name.position.set(x, y);
        value.position.set(x, y + STAT_VALUE_TOP);
        this.addChild(name, value);
        return value;
    }

    /**
     * A line that runs an action: a muted icon where a user's avatar would be, then its caption.
     * `id` is its scene label, fixed English so tools and the browser tests find it in every language.
     */
    private actionRow(glyph: IconName, caption: string, id: string, width: number): UserRow {
        const content = new Container();
        const symbol = icon(glyph, ROW_SIZE, KangaColors.muted);
        symbol.position.set((ROW_AVATAR - symbol.width) / 2, (ROW_HEIGHT - symbol.height) / 2);
        const text = label(caption, { size: ROW_SIZE, weight: "600", color: KangaColors.foreground });
        text.position.set(ROW_AVATAR + ROW_AVATAR_GAP, (ROW_HEIGHT - text.height) / 2);
        content.addChild(symbol, text);
        const row = new UserRow(content, width);
        row.label = id;
        return row;
    }

    private userRow(user: UserRecord, width: number, isCurrent: boolean): UserRow {
        const content = new Container();
        const avatar = new Avatar(ROW_AVATAR, this.game.profile.avatarOf(user.id), { circle: true });
        avatar.y = (ROW_HEIGHT - ROW_AVATAR) / 2;
        const textColor = isCurrent ? KangaColors.strokeFrom : KangaColors.foreground;
        const name = label("", { size: ROW_SIZE, weight: isCurrent ? "700" : "600", color: textColor });
        const check = icon("check", ROW_SIZE, KangaColors.strokeFrom);
        check.position.set(width - check.width, (ROW_HEIGHT - check.height) / 2);
        check.visible = isCurrent;
        const nameX = ROW_AVATAR + ROW_AVATAR_GAP;
        fitText(name, width - nameX - check.width - ROW_AVATAR_GAP, user.name);
        name.position.set(nameX, (ROW_HEIGHT - name.height) / 2);
        content.addChild(avatar, name, check);
        const row = new UserRow(content, width);
        row.label = `user ${user.name}`;
        row.onActivate = () => this.closeThen(() => void switchUser(this.game, user));
        return row;
    }

    private closeThen(action: () => void): void {
        this.close();
        action();
    }

    close(): void {
        if (this.closed) return;
        this.closed = true;
        if (UserCard.current === this) UserCard.current = null;
        this.eventMode = "none";
        uiContext().popups.close(this);
        uiSounds()?.play("UI/menu-close");
        tween(this, { alpha: 0 }, { duration: CLOSE_MS, ease: "OutQuint" }).finished.then(() => this.destroy());
    }
}
