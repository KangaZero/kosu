import { Container, type Text } from "pixi.js";
import { tween } from "@/core/Tweener";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { Box } from "@/ui/Box";
import { Button } from "@/ui/Button";
import { ScrollContainer } from "@/ui/ScrollContainer";
import { Selection } from "@/ui/selection";
import { TICK_BOX_SIZE, TickBox } from "@/ui/TickBox";
import { fitText, label } from "@/ui/text";
import { HOVERED_CARD_COLOR, KangaColors, Metrics } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";
import { uiSounds } from "@/ui/UIContext";

/** A right-aligned column after the name: its heading and width, px. */
export interface CheckboxColumn {
    readonly title: string;
    readonly width: number;
}

/** One row: the name (first column) and one cell per extra column. */
export interface CheckboxRow {
    readonly name: string;
    readonly cells: readonly string[];
}

export interface CheckboxTableOptions {
    /** Heading of the name column. */
    readonly nameTitle: string;
    readonly columns: readonly CheckboxColumn[];
    readonly rows: readonly CheckboxRow[];
    /** Which rows start ticked, by position. */
    readonly ticked: readonly boolean[];
    readonly width: number;
}

/** Heights of the tools line (All / None / count), the heading line and each row, px. */
const TOOLS_HEIGHT = 34;
const HEADING_HEIGHT = 30;
const ROW_HEIGHT = 38;
/** Rows shown before the list scrolls. */
const MAX_VISIBLE_ROWS = 6;
/** Gap between the tick box and the name, and a line's inner side padding, px. */
const TICK_TEXT_GAP = 12;
const LINE_PADDING = 10;
/** Text sizes: names, cells, headings and the count, px. */
const NAME_SIZE = 15;
const CELL_SIZE = 14;
const HEADING_SIZE = 12;
const COUNT_SIZE = 13;
/** The All / None buttons: width, height, caption size, and the gap after each, px. */
const TOOL_BUTTON_WIDTH = 64;
const TOOL_BUTTON_HEIGHT = 28;
const TOOL_BUTTON_FONT_SIZE = 13;
const TOOL_GAP = 8;
/** Row hover highlight fade in and out, ms. */
const HOVER_FADE_IN_MS = 100;
const HOVER_FADE_OUT_MS = 300;

/** How a line's text looks: a row's, or the muted headings'. */
interface LineStyle {
    readonly nameSize: number;
    readonly cellSize: number;
    readonly color: number;
    readonly weight: "500" | "600" | "700";
}

const ROW_STYLE: LineStyle = { nameSize: NAME_SIZE, cellSize: CELL_SIZE, color: KangaColors.foreground, weight: "600" };
const HEADING_STYLE: LineStyle = {
    nameSize: HEADING_SIZE,
    cellSize: HEADING_SIZE,
    color: KangaColors.muted,
    weight: "700",
};

/** A clickable line with a tick box and its columns: the whole line toggles, so it is an easy target. */
class TickLine extends UIComponent {
    readonly box: TickBox;
    private readonly highlight = new Box({ color: HOVERED_CARD_COLOR, radius: Metrics.cornerRadius, alpha: 0 });

    constructor(row: CheckboxRow, columns: readonly CheckboxColumn[], style: LineStyle, width: number, height: number) {
        super();
        this.box = new TickBox("none");
        this.highlight.resize(width, height);
        this.box.position.set(LINE_PADDING, (height - TICK_BOX_SIZE) / 2);
        this.addChild(this.highlight, this.box);
        let right = width - LINE_PADDING;
        const cells: Text[] = [];
        columns.forEach((column, index) => {
            const cell = label("", { size: style.cellSize, weight: style.weight, color: style.color });
            cell.anchor.set(1, ANCHOR_CENTRE);
            fitText(cell, column.width, row.cells[index] ?? "");
            cell.position.set(right, height / 2);
            right -= column.width;
            cells.push(cell);
        });
        const nameLeft = LINE_PADDING + TICK_BOX_SIZE + TICK_TEXT_GAP;
        const name = label("", { size: style.nameSize, weight: style.weight, color: style.color });
        name.anchor.set(0, ANCHOR_CENTRE);
        fitText(name, right - nameLeft - TICK_TEXT_GAP, row.name);
        name.position.set(nameLeft, height / 2);
        this.addChild(name, ...cells);
        this.makeInteractive({ sounds: false });
        this.resize(width, height);
    }

    protected override onHoverChange(hovered: boolean): void {
        tween(
            this.highlight,
            { fillAlpha: hovered ? 1 : 0 },
            { duration: hovered ? HOVER_FADE_IN_MS : HOVER_FADE_OUT_MS }
        );
    }
}

/**
 * A table of rows to tick (which users to export or import): All / None
 * buttons and a live "N of M selected" count, a heading line whose tick box
 * is tri-state (it toggles every row), and rows that scroll past
 * {@link MAX_VISIBLE_ROWS}. Clicking anywhere on a row toggles it. Its height
 * is fixed when built, so it can sit inside a dialog card.
 */
export class CheckboxTable extends Container {
    readonly selection: Selection;
    /** Fixed height of the tools, the heading and the visible rows, px. */
    readonly fixedHeight: number;
    private readonly heading: TickLine;
    private readonly lines: TickLine[];
    private readonly count: Text;

    constructor(options: CheckboxTableOptions) {
        super();
        const { rows, columns, width } = options;
        this.selection = new Selection(rows.map((_row, index) => options.ticked[index] === true));
        const text = strings().profile.checkboxTable;
        const all = this.toolButton(text.all, () => this.selection.setAll(true));
        const none = this.toolButton(text.none, () => this.selection.setAll(false));
        const toolY = (TOOLS_HEIGHT - TOOL_BUTTON_HEIGHT) / 2;
        all.position.set(0, toolY);
        none.position.set(TOOL_BUTTON_WIDTH + TOOL_GAP, toolY);
        this.count = label("", { size: COUNT_SIZE, weight: "600", color: KangaColors.muted });
        this.count.anchor.set(0, ANCHOR_CENTRE);
        this.count.position.set((TOOL_BUTTON_WIDTH + TOOL_GAP) * 2, TOOLS_HEIGHT / 2);

        const headingRow = { name: options.nameTitle, cells: columns.map((column) => column.title) };
        this.heading = new TickLine(headingRow, columns, HEADING_STYLE, width, HEADING_HEIGHT);
        this.heading.y = TOOLS_HEIGHT;
        this.heading.label = "select all";
        this.heading.onActivate = () => this.toggleAll();

        const scroll = new ScrollContainer();
        const visibleRows = Math.min(rows.length, MAX_VISIBLE_ROWS);
        scroll.resize(width, visibleRows * ROW_HEIGHT);
        scroll.position.set(0, TOOLS_HEIGHT + HEADING_HEIGHT);
        this.lines = rows.map((row, index) => {
            const line = new TickLine(row, columns, ROW_STYLE, width, ROW_HEIGHT);
            line.y = index * ROW_HEIGHT;
            line.label = `row ${row.name}`;
            line.onActivate = () => this.toggle(index);
            scroll.content.addChild(line);
            return line;
        });
        scroll.contentHeight = rows.length * ROW_HEIGHT;
        this.fixedHeight = TOOLS_HEIGHT + HEADING_HEIGHT + visibleRows * ROW_HEIGHT;
        this.addChild(all, none, this.count, this.heading, scroll);
        this.selection.changed.add(() => this.refresh());
        this.refresh();
    }

    private toolButton(caption: string, act: () => void): Button {
        const button = new Button(caption, {
            width: TOOL_BUTTON_WIDTH,
            height: TOOL_BUTTON_HEIGHT,
            fontSize: TOOL_BUTTON_FONT_SIZE,
            color: KangaColors.border,
        });
        button.onActivate = act;
        return button;
    }

    private toggle(index: number): void {
        uiSounds()?.play(this.selection.isTicked(index) ? "UI/check-off" : "UI/check-on");
        this.selection.toggle(index);
    }

    private toggleAll(): void {
        uiSounds()?.play(this.selection.state === "all" ? "UI/check-off" : "UI/check-on");
        this.selection.toggleAll();
    }

    private refresh(): void {
        this.heading.box.state = this.selection.state;
        this.count.text = strings().profile.checkboxTable.selected(this.selection.count, this.selection.size);
        this.lines.forEach((line, index) => {
            line.box.state = this.selection.isTicked(index) ? "all" : "none";
        });
    }
}
