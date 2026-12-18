import { Graphics, Rectangle, type Text } from "pixi.js";
import { tween } from "@/core/Tweener";
import { label } from "@/ui/text";
import { type ColorProvider, Colors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** lazer's SettingsToolboxGroup.CONTAINER_WIDTH (px). */
export const TOOLBOX_WIDTH = 270;
/** Padding left and right of a group's title and rows (px). */
const HORIZONTAL_PADDING = 10;
/** The width a group gives its rows (px). */
export const TOOLBOX_CONTENT_WIDTH = TOOLBOX_WIDTH - HORIZONTAL_PADDING * 2;
/** The title band's height (px). */
export const TOOLBOX_HEADER_HEIGHT = 30;
/** lazer's player loader and replay settings both stack their groups this far apart (px). */
const GROUP_SPACING = 20;
/** Padding above the first row and below the last (px). */
const CONTENT_TOP_PADDING = 5;
const CONTENT_BOTTOM_PADDING = 10;
/** Gap between rows (px). */
const ROW_SPACING = 15;
const CORNER_RADIUS = 5;
/** The title's font size (px). */
const TITLE_SIZE = 17;
/** The title band's darkening over the background (black, 0–1). */
const HEADER_BAND_ALPHA = 0.15;
/** The background's opacity with the pointer outside the group; inside, it is fully opaque. */
const IDLE_BACKGROUND_ALPHA = 0.1;
/** How long the background takes to fade between the two (ms). */
const BACKGROUND_FADE_DURATION = 500;

/**
 * lazer's SettingsToolboxGroup (as PlayerSettingsGroup): a rounded panel
 * with a bold title band over a column of rows. Its background sits nearly
 * clear and fades in (OutQuint) while the pointer is inside the group.
 */
export class SettingsToolboxGroup extends UIComponent {
    private readonly background = new Graphics();
    private readonly title: Text;
    private readonly hitRectangle = new Rectangle();

    constructor(
        title: string,
        private readonly rows: readonly UIComponent[],
        private readonly colours: ColorProvider
    ) {
        super();
        this.title = label(title, { size: TITLE_SIZE, weight: "700" });
        this.background.alpha = IDLE_BACKGROUND_ALPHA;
        this.addChild(this.background, this.title, ...rows);
        // Enter and leave fire once for the whole group, not again for each row crossed.
        this.eventMode = "static";
        this.hitArea = this.hitRectangle;
        this.on("pointerenter", () => this.fadeBackground(1));
        this.on("pointerleave", () => this.fadeBackground(IDLE_BACKGROUND_ALPHA));
    }

    /** The title band, the rows at their own heights, and the padding. */
    get preferredHeight(): number {
        const rowsHeight = this.rows.reduce((total, row) => total + row.h, 0);
        const gaps = Math.max(0, this.rows.length - 1);
        return TOOLBOX_HEADER_HEIGHT + CONTENT_TOP_PADDING + rowsHeight + ROW_SPACING * gaps + CONTENT_BOTTOM_PADDING;
    }

    protected override onResize(width: number, height: number): void {
        this.hitRectangle.width = width;
        this.hitRectangle.height = height;
        this.title.position.set(HORIZONTAL_PADDING, (TOOLBOX_HEADER_HEIGHT - this.title.height) / 2);
        let y = TOOLBOX_HEADER_HEIGHT + CONTENT_TOP_PADDING;
        for (const row of this.rows) {
            row.resize(width - HORIZONTAL_PADDING * 2, row.h);
            row.position.set(HORIZONTAL_PADDING, y);
            y += row.h + ROW_SPACING;
        }
        this.background
            .clear()
            .roundRect(0, 0, width, height, CORNER_RADIUS)
            .fill(this.colours.background4)
            .roundRect(0, 0, width, TOOLBOX_HEADER_HEIGHT, CORNER_RADIUS)
            .fill({ color: Colors.black, alpha: HEADER_BAND_ALPHA });
    }

    private fadeBackground(alpha: number): void {
        tween(this.background, { alpha }, { duration: BACKGROUND_FADE_DURATION, ease: "OutQuint" });
    }
}

/** The height of `groups` stacked at their preferred heights. */
export function stackedHeight(groups: readonly SettingsToolboxGroup[]): number {
    const groupsHeight = groups.reduce((total, group) => total + group.preferredHeight, 0);
    return groupsHeight + GROUP_SPACING * Math.max(0, groups.length - 1);
}

/** Lays `groups` out top to bottom at `width`, each at its preferred height. */
export function stackGroups(groups: readonly SettingsToolboxGroup[], width: number): void {
    let y = 0;
    for (const group of groups) {
        group.resize(width, group.preferredHeight);
        group.y = y;
        y += group.h + GROUP_SPACING;
    }
}
