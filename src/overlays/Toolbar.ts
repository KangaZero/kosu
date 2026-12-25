import { type BitmapText, Container, Graphics, Sprite, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { Bindable } from "@/core/Bindable";
import { formatTime } from "@/core/format";
import { tween } from "@/core/Tweener";
import { elementAt } from "@/core/typeHelpers";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { shortcutTooltip } from "@/input/bindings";
import { strings } from "@/localisation";
import { UserCard } from "@/overlays/profile/UserCard";
import { StatisticsUpdateDisplay } from "@/overlays/toolbar/StatisticsUpdateDisplay";
import { Avatar } from "@/ui/Avatar";
import { brandGradient } from "@/ui/brandGradient";
import { type IconName, icon } from "@/ui/icons";
import { drawRulesetIcon } from "@/ui/RulesetIcon";
import { counterText, fitText, label } from "@/ui/text";
import { Colors, KangaColors, Metrics } from "@/ui/theme";
import { type TooltipText, UIComponent } from "@/ui/UIComponent";

/** The user chip: room after the name, and the widest name before it is trimmed. */
const USER_CAPTION_GAP = 8;
const USER_CAPTION_MAX_WIDTH = 140;
/** Toolbar button icon size, px. */
const ICON_SIZE = 17;
/** An icon-only button is this much wider than the toolbar is tall, px. */
const ICON_BUTTON_EXTRA_WIDTH = 4;
/** A captioned button's icon centre and caption left edge, from the button's left, px. */
const CAPTIONED_ICON_CENTRE_X = 22;
const CAPTION_LEFT = 38;
/** Space after a captioned button's caption, px. */
const CAPTION_RIGHT_PADDING = 10;
/** A captioned button's width besides its caption: the icon room before it plus the padding after. */
const CAPTION_EXTRA_WIDTH = CAPTION_LEFT + CAPTION_RIGHT_PADDING;
/** The active bar along the bottom: inset from each side, and its height, px. */
const ACTIVE_BAR_INSET = 4;
const ACTIVE_BAR_HEIGHT = 3;
/** Hover wash: its 0–1 alpha, and how long it takes to fade in and out, ms. */
const HOVER_WASH_ALPHA = 0.1;
const HOVER_IN_DURATION = 100;
const HOVER_OUT_DURATION = 400;
/** Pressing shrinks the icon to this scale; the press and the springy release take this long, ms. */
const PRESSED_SCALE = 0.85;
const PRESS_DURATION = 150;
const RELEASE_DURATION = 600;
/** Unread counts above this show as "<this>+". */
const MAX_BADGE_COUNT = 99;
/** Scale the unread badge pops in from. */
const BADGE_POP_SCALE = 1.4;
/** Unread badge pill height (and minimum width, so one digit sits in a circle), px. */
const BADGE_HEIGHT = 16;
/** Horizontal room the badge keeps around its count, px. */
const BADGE_TEXT_PADDING = 8;
/** Badge's horizontal offset from the button's centre, px. */
const BADGE_OFFSET_X = 6;
/** Ruleset glyph size, px. */
const RULESET_ICON_SIZE = 19;
/** Clock: width, text left edge, and the top of the time and running-time lines, px. */
const CLOCK_WIDTH = 80;
const CLOCK_TEXT_LEFT = 8;
const CLOCK_TIME_TOP = 5;
const CLOCK_RUNNING_TOP = 22;
/** How often the clock text refreshes, ms. */
const CLOCK_REFRESH_INTERVAL = 500;
/** User chip avatar size, px. */
const AVATAR_SIZE = 26;
/** Height of the brand gradient line along the toolbar's bottom edge, px. */
const BOTTOM_LINE_HEIGHT = 1;
/** The fade-down shadow under the toolbar: 0–1 alpha and height, px. */
const SHADOW_ALPHA = 0.5;
const SHADOW_HEIGHT = 40;

/** One toolbar slot: icon (+ optional caption), hover wash, active bar. */
class ToolbarButton extends UIComponent {
    private readonly hoverBg = new Graphics();
    private readonly activeBar = new Graphics();
    protected readonly glyph: Text;
    protected readonly caption: Text | null;

    constructor(
        iconName: IconName,
        tooltip: TooltipText,
        captionText: string | null = null,
        active?: Bindable<boolean>
    ) {
        super();
        this.hoverBg.alpha = 0;
        this.activeBar.alpha = 0;
        this.glyph = icon(iconName, ICON_SIZE, Colors.white);
        this.caption = captionText !== null ? label(captionText, { size: 14, weight: "600" }) : null;
        this.addChild(this.hoverBg, this.activeBar, this.glyph);
        if (this.caption) {
            this.caption.anchor.set(0, ANCHOR_CENTRE);
            this.addChild(this.caption);
        }
        this.tooltip = tooltip;
        this.makeInteractive({ sounds: "toolbar" });
        if (active)
            this.disposer.add(active.bind((v) => tween(this.activeBar, { alpha: v ? 1 : 0 }, { duration: 200 }), true));
        // JS sets a subclass's fields only after super() returns, so a subclass sizes itself at the
        // end of its own constructor; sizing here would run its onResize on a half-built object.
        if (new.target === ToolbarButton) this.sizeToContent();
    }

    /** Fit the caption (or just the icon). Each subclass calls it last in its constructor (UserButton: its name binding). */
    protected sizeToContent(): void {
        this.resize(
            this.caption ? CAPTION_EXTRA_WIDTH + this.caption.width : Metrics.toolbarHeight + ICON_BUTTON_EXTRA_WIDTH,
            Metrics.toolbarHeight
        );
    }

    protected override onResize(w: number, h: number): void {
        this.hoverBg.clear().rect(0, 0, w, h).fill(Colors.white);
        this.activeBar
            .clear()
            .rect(ACTIVE_BAR_INSET, h - ACTIVE_BAR_HEIGHT, w - ACTIVE_BAR_INSET * 2, ACTIVE_BAR_HEIGHT)
            .fill(brandGradient("horizontal"));
        if (this.caption) {
            this.glyph.position.set(CAPTIONED_ICON_CENTRE_X, h / 2);
            this.caption.position.set(CAPTION_LEFT, h / 2);
        } else {
            this.glyph.position.set(w / 2, h / 2);
        }
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(
            this.hoverBg,
            { alpha: hovered ? HOVER_WASH_ALPHA : 0 },
            { duration: hovered ? HOVER_IN_DURATION : HOVER_OUT_DURATION }
        );
    }

    protected override onPressChange(pressed: boolean): void {
        tween(
            this.glyph,
            { scale: pressed ? PRESSED_SCALE : 1 },
            { duration: pressed ? PRESS_DURATION : RELEASE_DURATION, ease: pressed ? "OutQuint" : "OutElastic" }
        );
    }
}

/** Notification bell with an unread-count badge. */
class NotificationButton extends ToolbarButton {
    private readonly badge = new Graphics();
    private readonly count: BitmapText;

    constructor(game: Game) {
        super(
            "bell",
            shortcutTooltip(game.input, strings().app.toolbar.notifications, "toggleNotifications"),
            null,
            game.notificationOverlay.state
        );
        this.count = counterText("", { size: 10, color: KangaColors.background });
        this.count.anchor.set(ANCHOR_CENTRE);
        this.addChild(this.badge, this.count);
        this.onActivate = () => game.notificationOverlay.toggle();
        this.disposer.add(
            game.notifications.unread.bind((n) => {
                this.count.text = n > MAX_BADGE_COUNT ? `${MAX_BADGE_COUNT}+` : String(n);
                const show = n > 0;
                this.badge.visible = this.count.visible = show;
                if (show) {
                    this.badge.scale.set(BADGE_POP_SCALE);
                    tween(this.badge, { scale: 1 }, { duration: 500, ease: "OutElastic" });
                }
                this.drawBadge();
            }, true)
        );
        this.sizeToContent();
    }

    private drawBadge(): void {
        const badgeWidth = Math.max(BADGE_HEIGHT, this.count.width + BADGE_TEXT_PADDING);
        const x = this._w / 2 + BADGE_OFFSET_X,
            y = 9;
        this.badge
            .clear()
            .roundRect(-badgeWidth / 2, -BADGE_HEIGHT / 2, badgeWidth, BADGE_HEIGHT, BADGE_HEIGHT / 2)
            .fill(KangaColors.strokeTo);
        this.badge.position.set(x + badgeWidth / 2 - BADGE_OFFSET_X, y);
        this.count.position.set(x + badgeWidth / 2 - BADGE_OFFSET_X, y);
    }

    protected override onResize(w: number, h: number): void {
        super.onResize(w, h);
        this.drawBadge();
    }
}

/**
 * The ruleset selector (only osu!standard exists): lazer's ring-and-dot
 * glyph drawn as vector graphics, with the selection line underneath.
 */
class RulesetButton extends ToolbarButton {
    private readonly mark = new Graphics();

    constructor() {
        super("circle", "osu!standard", null, new Bindable(true));
        this.glyph.visible = false;
        drawRulesetIcon(this.mark, 0, 0, RULESET_ICON_SIZE);
        this.addChild(this.mark);
        this.sizeToContent();
    }

    protected override onResize(w: number, h: number): void {
        super.onResize(w, h);
        this.mark.position.set(w / 2, h / 2);
    }

    protected override onPressChange(pressed: boolean): void {
        tween(
            this.mark,
            { scale: pressed ? PRESSED_SCALE : 1 },
            { duration: pressed ? PRESS_DURATION : RELEASE_DURATION, ease: pressed ? "OutQuint" : "OutElastic" }
        );
    }
}

/** Digital clock with the running time underneath (lazer ToolbarClock). */
class ToolbarClock extends UIComponent {
    private readonly timeText: BitmapText;
    private readonly runningText: BitmapText;
    private accum = 1000;

    constructor(private readonly startedAt: number) {
        super();
        this.timeText = counterText("00:00:00", { size: 14 });
        this.runningText = counterText("", { size: 10, light: true, color: KangaColors.muted });
        this.addChild(this.timeText, this.runningText);
        this.resize(CLOCK_WIDTH, Metrics.toolbarHeight);
        this.onFrame((dt) => this.tick(dt));
    }

    protected override onResize(_w: number, _h: number): void {
        this.timeText.position.set(CLOCK_TEXT_LEFT, CLOCK_TIME_TOP);
        this.runningText.position.set(CLOCK_TEXT_LEFT, CLOCK_RUNNING_TOP);
    }

    private tick(dt: number): void {
        this.accum += dt;
        if (this.accum < CLOCK_REFRESH_INTERVAL) return;
        this.accum = 0;
        const d = new Date();
        const p = (n: number) => String(n).padStart(2, "0");
        this.timeText.text = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
        this.runningText.text = strings().app.toolbar.running(formatTime(Date.now() - this.startedAt));
    }
}

/** The user chip's scene label (the e2e clicks it by this). */
export const USER_CHIP_LABEL = "user chip";

/** The player's chip: avatar and name; opens the user card below it (lazer's ToolbarUserButton). */
class UserButton extends ToolbarButton {
    private readonly avatar: Avatar;

    constructor(game: Game) {
        super("user", strings().app.toolbar.user, game.profile.name.value, game.profileOverlay.state);
        this.label = USER_CHIP_LABEL;
        this.glyph.visible = false;
        this.avatar = new Avatar(AVATAR_SIZE, game.profile.avatar, { radius: 6 });
        this.addChildAt(this.avatar, 2);
        this.onActivate = () => {
            const below = this.toGlobal({ x: 0, y: Metrics.toolbarHeight });
            UserCard.toggle(game, below);
        };
        // Immediate: the startup name is trimmed and sized like any later rename (this also sizes the chip).
        this.disposer.add(
            game.profile.name.bind((name) => {
                if (this.caption) fitText(this.caption, USER_CAPTION_MAX_WIDTH, name);
                this.resize(CAPTION_EXTRA_WIDTH + (this.caption?.width ?? 0) + USER_CAPTION_GAP, Metrics.toolbarHeight);
            }, true)
        );
    }

    protected override onResize(w: number, h: number): void {
        super.onResize(w, h);
        this.avatar.position.set(CAPTIONED_ICON_CENTRE_X - AVATAR_SIZE / 2, h / 2 - AVATAR_SIZE / 2);
    }
}

/**
 * osu!lazer's toolbar: settings/home and the ruleset on the left; beatmap
 * listing, now playing, notifications, user and clock on the right.
 * Slides out of view when the current screen hides it (gameplay).
 */
export class Toolbar extends UIComponent {
    private readonly bg = new Graphics();
    private readonly shadow: Sprite;
    private readonly left = new Container();
    private readonly right = new Container();
    private readonly leftButtons: UIComponent[] = [];
    private readonly rightButtons: UIComponent[] = [];
    /** Toggle buttons of the non-modal overlays (their "click outside" ignores these). */
    readonly musicButton: UIComponent;
    readonly notificationButton: UIComponent;

    constructor(game: Game) {
        super();
        this.shadow = new Sprite(game.skin.tex("fadeDown"));
        this.shadow.tint = Colors.black;
        this.shadow.alpha = SHADOW_ALPHA;
        this.addChild(this.shadow, this.bg, this.left, this.right);
        this.eventMode = "passive";

        const tooltips = strings().app.toolbar;
        const settings = new ToolbarButton(
            "gear",
            shortcutTooltip(game.input, tooltips.settings, "toggleSettings"),
            null,
            game.settingsOverlay.state
        );
        settings.onActivate = () => game.settingsOverlay.toggle();
        const home = new ToolbarButton("home", tooltips.home);
        home.onActivate = () => game.goHome();
        const mode = new RulesetButton();
        this.leftButtons.push(settings, home, mode);

        const listing = new ToolbarButton(
            "download",
            shortcutTooltip(game.input, tooltips.beatmapListing, "toggleBeatmapListing"),
            null,
            game.listing.state
        );
        listing.onActivate = () => game.listing.toggle();
        const music = new ToolbarButton(
            "music",
            shortcutTooltip(game.input, tooltips.nowPlaying, "toggleNowPlaying"),
            null,
            game.nowPlaying.state
        );
        music.onActivate = () => game.nowPlaying.toggle();
        const notifications = new NotificationButton(game);
        const statisticsUpdate = new StatisticsUpdateDisplay(game, Metrics.toolbarHeight);
        const user = new UserButton(game);
        const clock = new ToolbarClock(game.startedAt);
        this.rightButtons.push(listing, music, notifications, statisticsUpdate, user, clock);
        this.musicButton = music;
        this.notificationButton = notifications;

        for (const b of this.leftButtons) this.left.addChild(b);
        for (const b of this.rightButtons) this.right.addChild(b);

        this.disposer.add(
            game.toolbarVisible.bind((v) => {
                tween(this, { y: v ? 0 : -Metrics.toolbarHeight - 10 }, { duration: 500, ease: "OutQuint" });
                this.eventMode = v ? "passive" : "none";
            }, true)
        );
        this.resize(1, Metrics.toolbarHeight);
    }

    protected override onResize(w: number, h: number): void {
        this.bg
            .clear()
            .rect(0, 0, w, h)
            .fill(KangaColors.background)
            .rect(0, h - BOTTOM_LINE_HEIGHT, w, BOTTOM_LINE_HEIGHT)
            .fill(brandGradient("horizontal"));
        this.shadow.position.set(0, h);
        this.shadow.width = w;
        this.shadow.height = SHADOW_HEIGHT;
        let x = 0;
        for (const b of this.leftButtons) {
            b.x = x;
            x += b.w;
        }
        let rx = w;
        for (let i = this.rightButtons.length - 1; i >= 0; i--) {
            const b = elementAt(this.rightButtons, i);
            rx -= b.w;
            b.x = rx;
        }
    }

    update(_dt: number): void {
        // Buttons whose width depends on text (user chip) may change size.
        let total = 0;
        for (const b of this.rightButtons) total += b.w;
        if (total !== this.lastRightWidth) {
            this.lastRightWidth = total;
            this.relayout();
        }
    }

    private lastRightWidth = 0;
}
