import { Container, type Text } from "pixi.js";
import type { ProfileListRow } from "@/overlays/profile/profileRows";
import { GradePill } from "@/ui/GradePill";
import { fitText, label } from "@/ui/text";
import { KangaColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Layout (px): heading height, row height and the gap between rows. */
const HEADING_HEIGHT = 26;
const ROW_HEIGHT = 40;
const ROW_GAP = 4;
/** The grade pill's size and the gap after it (px). */
const PILL_WIDTH = 40;
const PILL_HEIGHT = 20;
const PILL_GAP = 10;
/** Room kept for the right-hand value before the titles are cut (px). */
const VALUE_GAP = 12;
/** Font sizes (px). */
const HEADING_SIZE = 15;
const TITLE_SIZE = 14;
const SUBTITLE_SIZE = 12;
/** The subtitle's top inside a row (px); the title sits at the row's top. */
const SUBTITLE_TOP = 20;
/** The empty-state line's height (px). */
const EMPTY_HEIGHT = 22;

/**
 * One titled list on View profile (osu-web's Best performance, Most played,
 * Recent plays): each row has an optional grade pill, a title over a muted
 * subtitle, and a value on the right. Rebuilt only when its rows change.
 */
export class ProfileList extends UIComponent {
    private readonly heading: Text;
    private readonly emptyText: Text;
    private rows: ProfileListRow[] = [];
    private readonly rowViews: Container[] = [];

    /** `width`: the profile's fixed content width, which titles are cut to. */
    constructor(title: string, emptyText: string, width: number) {
        super();
        this.resize(width, 0);
        this.heading = label(title, { size: HEADING_SIZE, weight: "700", color: KangaColors.foreground });
        this.emptyText = label(emptyText, { size: SUBTITLE_SIZE, weight: "500", color: KangaColors.muted });
        this.emptyText.y = HEADING_HEIGHT;
        this.addChild(this.heading, this.emptyText);
    }

    /** The list's height for its current rows (px). */
    get contentHeight(): number {
        return HEADING_HEIGHT + (this.rows.length ? this.rows.length * (ROW_HEIGHT + ROW_GAP) : EMPTY_HEIGHT);
    }

    setRows(rows: ProfileListRow[]): void {
        this.rows = rows;
        for (const view of this.rowViews.splice(0)) view.destroy({ children: true });
        this.emptyText.visible = rows.length === 0;
        rows.forEach((row, index) => {
            const view = this.buildRow(row);
            view.y = HEADING_HEIGHT + index * (ROW_HEIGHT + ROW_GAP);
            this.rowViews.push(view);
            this.addChild(view);
        });
    }

    private buildRow(row: ProfileListRow): Container {
        const view = new Container();
        view.eventMode = "none";
        const textLeft = row.grade ? PILL_WIDTH + PILL_GAP : 0;
        if (row.grade) {
            const pill = new GradePill(row.grade, PILL_WIDTH, PILL_HEIGHT);
            pill.y = (ROW_HEIGHT - PILL_HEIGHT) / 2;
            view.addChild(pill);
        }
        const value = label(row.value, { size: SUBTITLE_SIZE, weight: "700", color: KangaColors.foreground });
        value.anchor.set(1, 0);
        value.x = this.w;
        const textWidth = this.w - textLeft - value.width - VALUE_GAP;
        const title = label("", { size: TITLE_SIZE, weight: "600", color: KangaColors.foreground });
        const subtitle = label("", { size: SUBTITLE_SIZE, weight: "500", color: KangaColors.muted });
        fitText(title, textWidth, row.title);
        fitText(subtitle, textWidth, row.subtitle);
        title.x = subtitle.x = textLeft;
        subtitle.y = SUBTITLE_TOP;
        view.addChild(title, subtitle, value);
        return view;
    }
}
