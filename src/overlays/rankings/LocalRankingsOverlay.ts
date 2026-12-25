import { Container, Graphics, type Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { MODAL_PASS_THROUGH, Overlay, type RestingFrame } from "@/app/Overlay";
import { type RankedUser, rankedUsersOf } from "@/app/UserStatistics";
import { LatestRequest } from "@/core/LatestRequest";
import { tween } from "@/core/Tweener";
import type { Action } from "@/input/bindings";
import { strings } from "@/localisation";
import { type RankingRow, type RankingSort, rankingRows, rankingSorts } from "@/overlays/rankings/rankingRows";
import { Avatar } from "@/ui/Avatar";
import { Box } from "@/ui/Box";
import { IconButton } from "@/ui/Button";
import { icon } from "@/ui/icons";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { TabStrip } from "@/ui/TabStrip";
import { fitText, label } from "@/ui/text";
import { KangaColors, Metrics } from "@/ui/theme";

/** The card's widest size, and the width below which the optional columns drop out (the mock's 600 px breakpoint). */
const MAX_WIDTH = 720;
const NARROW_WIDTH = 600;
const PAD = 24;
/** The card's corner radius and outline width, px (the profile card's). */
const CARD_RADIUS = 10;
const CARD_BORDER_WIDTH = 1;
/** Space kept free around the card (px) and the backdrop dim (0–1 alpha), as on the profile. */
const FIT_MARGIN_VERTICAL = 20;
const FIT_MARGIN_HORIZONTAL = 16;
const BACKDROP_ALPHA = 0.6;
/** How far below its resting place (px) the card slides in from and out to, and how long each takes (ms). */
const POP_OFFSET = 40;
const POP_IN_MS = 500;
const POP_OUT_MS = 250;

/** Header (px): title size, the trophy's size and gap, the subtitle's size and top, and the header's height. */
const TITLE_SIZE = 22;
const TROPHY_SIZE = 20;
const TROPHY_GAP = 10;
const SUBTITLE_SIZE = 12;
const SUBTITLE_TOP = 32;
const HEADER_HEIGHT = 56;
/** The close button's size and margin from the top-right corner (px), as on the profile. */
const CLOSE_BUTTON_SIZE = 32;
const CLOSE_BUTTON_MARGIN = 8;

/** Sort tabs (lazer's OverlayTabControl): text size, gap, row height, bar height, and the gap below them (px). */
const TAB_SIZE = 14;
const TAB_GAP = 22;
const TAB_ROW_HEIGHT = 32;
const TAB_BAR_HEIGHT = 3;
const TABS_BOTTOM_GAP = 12;

/** Table (px): the column headings' size and line height, a row's height, its text size and its avatar. */
const HEADING_SIZE = 11;
const HEADING_HEIGHT = 24;
const ROW_HEIGHT = 44;
const ROW_SIZE = 14;
const ROW_AVATAR = 28;
const ROW_AVATAR_RADIUS = 6;
const ROW_AVATAR_GAP = 10;
const ROW_RADIUS = 6;
/** The current user's row tint: strokeFrom at this alpha (the mock's "me" row). */
const CURRENT_ROW_ALPHA = 0.14;
/** Space between two columns (px). */
const COLUMN_GAP = 12;
/** The message line shown while the rankings load or when they fail (px). */
const MESSAGE_HEIGHT = 40;

/** The card's scene label (the e2e finds it by this). */
export const RANKINGS_CARD_LABEL = "rankings card";
/** A row's scene label: `ranking <name>`, plus ` (you)` on the current user's (the e2e reads the order by these). */
export function rankingRowLabel(row: Pick<RankingRow, "name" | "isCurrent">): string {
    return `ranking ${row.name}${row.isCurrent ? " (you)" : ""}`;
}

/** The text columns of a row, beside the user column. */
type TextColumn = Exclude<keyof RankingRow, "id" | "name" | "isCurrent">;

interface Column {
    key: TextColumn;
    title: string;
    width: number;
    /** Dropped when the card is narrower than NARROW_WIDTH (the mock's hide-sm). */
    optional: boolean;
}

/**
 * lazer's performance table columns in the mock's order, with their widths (px); the user column takes what is
 * left. A function, so the headings are read in the active language when the table is built; "pp" and the grade
 * letters are the same in every language.
 */
function tableColumns(): readonly Column[] {
    const titles = strings().listing.rankings.columns;
    return [
        { key: "performance", title: "pp", width: 64, optional: false },
        { key: "accuracy", title: titles.accuracy, width: 72, optional: false },
        { key: "playCount", title: titles.playCount, width: 76, optional: true },
        { key: "playTime", title: titles.playTime, width: 88, optional: true },
        { key: "gradeSS", title: "SS", width: 36, optional: true },
        { key: "gradeS", title: "S", width: 36, optional: true },
        { key: "gradeA", title: "A", width: 36, optional: true },
    ];
}
/** The rank column ("#"), left of the user. */
const RANK_WIDTH = 28;

/**
 * Local rankings (plan PR 4): lazer's RankingsOverlay performance table over
 * this browser's users. Each user's statistics come from the same pure
 * functions as the profile, once per user; the current user's row is
 * tinted. Sort by pp (default), ranked score, accuracy or play time.
 */
export class LocalRankingsOverlay extends Overlay {
    protected override backdropAlpha = BACKDROP_ALPHA;
    private readonly card = new Container();
    private readonly background = new Box({
        color: KangaColors.card,
        radius: CARD_RADIUS,
        border: { width: CARD_BORDER_WIDTH, color: KangaColors.border },
    });
    private readonly closeButton = new IconButton("close", { size: CLOSE_BUTTON_SIZE, circle: true });
    private readonly tabs: TabStrip<RankingSort>;
    private readonly headings = new Container();
    private readonly scroll = new ScrollContainer();
    private readonly message: Text;
    private readonly latest = new LatestRequest();
    private users: RankedUser[] | null = null;
    private sort: RankingSort = "performance";
    private cardWidth = MAX_WIDTH;
    private cardHeight = 0;
    private viewWidth = 0;
    private viewHeight = 0;

    constructor(game: Game) {
        super(game);
        const text = strings().listing.rankings;
        const trophy = icon("trophy", TROPHY_SIZE, KangaColors.strokeFrom);
        trophy.position.set(PAD, PAD);
        const title = label(text.title, { size: TITLE_SIZE, weight: "700", color: KangaColors.foreground });
        title.position.set(PAD + TROPHY_SIZE + TROPHY_GAP, PAD - (title.height - TROPHY_SIZE) / 2);
        const subtitle = label(text.subtitle, {
            size: SUBTITLE_SIZE,
            weight: "500",
            color: KangaColors.muted,
        });
        subtitle.position.set(PAD, PAD + SUBTITLE_TOP);
        this.closeButton.onActivate = () => this.hide();
        this.tabs = new TabStrip(rankingSorts(), this.sort, {
            size: TAB_SIZE,
            weight: "600",
            gap: TAB_GAP,
            rowHeight: TAB_ROW_HEIGHT,
            idle: KangaColors.muted,
            hover: KangaColors.foreground,
            active: KangaColors.foreground,
            barHeight: TAB_BAR_HEIGHT,
        });
        this.tabs.position.set(PAD, PAD + HEADER_HEIGHT);
        this.tabs.changed.add((sort) => {
            this.sort = sort;
            this.buildRows();
        });
        this.message = label(text.loading, {
            size: ROW_SIZE,
            weight: "500",
            color: KangaColors.muted,
        });
        this.card.label = RANKINGS_CARD_LABEL;
        this.card.eventMode = "static";
        this.card.addChild(
            this.background,
            trophy,
            title,
            subtitle,
            this.closeButton,
            this.tabs,
            this.headings,
            this.scroll,
            this.message
        );
        this.addChild(this.card);

        const refresh = (): void => {
            if (this.isOpen) void this.refresh();
        };
        this.disposer.add(game.statistics.current.changed.add(refresh));
        this.disposer.add(game.profile.users.changed.add(refresh));
        this.disposer.add(game.profile.current.changed.add(() => this.buildRows()));
        this.disposer.add(this.state.bind((open) => (open ? void this.refresh() : this.latest.cancel())));
    }

    /** The table's top inside the card: below the header and the sort tabs (px). */
    private get tableTop(): number {
        return PAD + HEADER_HEIGHT + TAB_ROW_HEIGHT + TABS_BOTTOM_GAP;
    }

    private get innerWidth(): number {
        return this.cardWidth - PAD * 2;
    }

    private get visibleColumns(): readonly Column[] {
        const columns = tableColumns();
        return this.cardWidth < NARROW_WIDTH ? columns.filter((column) => !column.optional) : columns;
    }

    /** Every local user's statistics, recomputed on open and while open when a user or a score changes. */
    private async refresh(): Promise<void> {
        const signal = this.latest.start();
        if (this.users === null) this.message.text = strings().listing.rankings.loading;
        try {
            const users = await rankedUsersOf(this.game.profile.users.value, this.game);
            if (signal.aborted) return;
            this.users = users;
            this.buildRows();
        } catch (error) {
            if (signal.aborted) return;
            console.error("[rankings] computing the local rankings failed", error);
            this.users = null;
            this.message.text = strings().listing.rankings.failed;
            this.buildRows();
        }
    }

    /** Rebuild the headings and rows (on new data, a sort, a user switch or a new card width; never per frame). */
    private buildRows(): void {
        for (const child of this.headings.removeChildren()) child.destroy();
        for (const child of this.scroll.content.removeChildren()) child.destroy({ children: true });
        const columns = this.visibleColumns;
        const userWidth =
            this.innerWidth - RANK_WIDTH - columns.reduce((sum, column) => sum + column.width + COLUMN_GAP, 0);
        this.buildHeadings(columns, userWidth);

        const users = this.users;
        this.message.visible = users === null;
        const rows = users ? rankingRows(users, this.sort, this.game.profile.current.value?.id ?? null) : [];
        rows.forEach((row, index) => {
            const view = this.buildRow(row, columns, userWidth);
            view.y = index * ROW_HEIGHT;
            this.scroll.content.addChild(view);
        });
        this.scroll.contentHeight = rows.length * ROW_HEIGHT;
        this.fit();
    }

    private buildHeadings(columns: readonly Column[], userWidth: number): void {
        const heading = (text: string, x: number, right: boolean): void => {
            const view = label(text.toUpperCase(), { size: HEADING_SIZE, weight: "700", color: KangaColors.muted });
            if (right) view.anchor.set(1, 0);
            view.position.set(x, (HEADING_HEIGHT - view.height) / 2);
            this.headings.addChild(view);
        };
        heading("#", 0, false);
        heading(strings().listing.rankings.columns.user, RANK_WIDTH, false);
        let x = RANK_WIDTH + userWidth;
        for (const column of columns) {
            x += COLUMN_GAP + column.width;
            heading(column.title, x, true);
        }
    }

    private buildRow(row: RankingRow, columns: readonly Column[], userWidth: number): Container {
        const view = new Container();
        view.label = rankingRowLabel(row);
        view.eventMode = "none";
        if (row.isCurrent) {
            const tint = new Graphics()
                .roundRect(0, 0, this.innerWidth, ROW_HEIGHT, ROW_RADIUS)
                .fill({ color: KangaColors.strokeFrom, alpha: CURRENT_ROW_ALPHA });
            view.addChild(tint);
        }
        const textColor = row.isCurrent ? KangaColors.strokeFrom : KangaColors.foreground;
        const weight = row.isCurrent ? "700" : "600";
        const cell = (text: string, color: number): Text => {
            const view = label(text, { size: ROW_SIZE, weight, color });
            view.y = (ROW_HEIGHT - view.height) / 2;
            return view;
        };
        const rank = cell(row.rank, KangaColors.muted);
        rank.x = ROW_RADIUS;
        const avatar = new Avatar(ROW_AVATAR, this.game.profile.avatarOf(row.id), { radius: ROW_AVATAR_RADIUS });
        avatar.position.set(RANK_WIDTH, (ROW_HEIGHT - ROW_AVATAR) / 2);
        const nameX = RANK_WIDTH + ROW_AVATAR + ROW_AVATAR_GAP;
        const name = cell("", textColor);
        fitText(name, userWidth - ROW_AVATAR - ROW_AVATAR_GAP, row.name);
        name.x = nameX;
        view.addChild(rank, avatar, name);
        let x = RANK_WIDTH + userWidth;
        for (const column of columns) {
            x += COLUMN_GAP + column.width;
            const value = cell(row[column.key], textColor);
            value.anchor.set(1, 0);
            value.x = x;
            view.addChild(value);
        }
        return view;
    }

    /** Size the card to its rows, at most the window's height (the rows scroll beyond), and centre it below the toolbar. */
    private fit(): void {
        const top = this.tableTop;
        this.headings.position.set(PAD, top);
        const listTop = top + HEADING_HEIGHT;
        const listHeight = this.message.visible ? MESSAGE_HEIGHT : this.scroll.contentHeight;
        const available = this.viewHeight - Metrics.toolbarHeight - FIT_MARGIN_VERTICAL * 2;
        const height = Math.max(listTop + MESSAGE_HEIGHT + PAD, Math.min(listTop + listHeight + PAD, available));
        this.scroll.position.set(PAD, listTop);
        this.scroll.resize(this.innerWidth, height - listTop - PAD);
        this.message.position.set(PAD, listTop + (MESSAGE_HEIGHT - this.message.height) / 2);
        this.cardHeight = height;
        this.background.resize(this.cardWidth, height);
        this.tabs.resize(this.innerWidth, TAB_ROW_HEIGHT);
        this.closeButton.position.set(this.cardWidth - CLOSE_BUTTON_SIZE - CLOSE_BUTTON_MARGIN, CLOSE_BUTTON_MARGIN);
        this.card.pivot.set(this.cardWidth / 2, height / 2);
        this.card.position.set(this.viewWidth / 2, this.centreY);
    }

    /** Where the card rests once its pop-in settles, and the view it must fit (for the fuzzer). */
    get restingFrame(): RestingFrame {
        const centreX = this.viewWidth / 2;
        return {
            left: centreX - this.cardWidth / 2,
            top: this.centreY - this.cardHeight / 2,
            right: centreX + this.cardWidth / 2,
            bottom: this.centreY + this.cardHeight / 2,
            viewWidth: this.viewWidth,
            viewHeight: this.viewHeight,
        };
    }

    private get centreY(): number {
        return Metrics.toolbarHeight + (this.viewHeight - Metrics.toolbarHeight) / 2;
    }

    protected popIn(): void {
        this.card.alpha = 0;
        this.card.y = this.centreY + POP_OFFSET;
        tween(this.card, { alpha: 1, y: this.centreY }, { duration: POP_IN_MS, ease: "OutQuint" });
    }

    protected async popOut(): Promise<void> {
        await tween(this.card, { alpha: 0, y: this.centreY + POP_OFFSET }, { duration: POP_OUT_MS, ease: "OutQuint" })
            .finished;
    }

    protected layout(width: number, height: number): void {
        this.viewWidth = width;
        this.viewHeight = height;
        const cardWidth = Math.min(MAX_WIDTH, width - FIT_MARGIN_HORIZONTAL * 2);
        if (cardWidth !== this.cardWidth) {
            this.cardWidth = cardWidth;
            this.buildRows();
            return;
        }
        this.fit();
    }

    override onKey(event: KeyboardEvent, action: Action | null): boolean {
        if (action === "back") {
            this.hide();
            return true;
        }
        return !MODAL_PASS_THROUGH.some((passed) => this.game.input.matches(event, passed));
    }
}
