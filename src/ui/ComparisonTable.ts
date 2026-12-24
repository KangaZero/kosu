import { Container, Graphics, type Text } from "pixi.js";
import { label } from "@/ui/text";
import { KangaColors, KangaStatusColors } from "@/ui/theme";

/** How a cell reads: plain, a loss (red), a gain (green), or secondary. */
export type CellTone = "normal" | "loss" | "gain" | "muted";

export interface ComparisonCell {
    readonly text: string;
    readonly tone: CellTone;
}

/** One line: a label, then two cells (one per side), or one cell that spans both and wraps. */
export interface ComparisonRow {
    readonly label: string;
    readonly labelTone: CellTone;
    readonly cells: readonly [ComparisonCell, ComparisonCell] | readonly [ComparisonCell];
}

export interface ComparisonTableOptions {
    /** The two value columns' headings ("This browser", "File"), or null for none. */
    readonly headings: readonly [string, string] | null;
    readonly rows: readonly ComparisonRow[];
    readonly width: number;
}

/** A plain cell. */
export function cell(text: string, tone: CellTone = "normal"): ComparisonCell {
    return { text, tone };
}

/** Share of the width the label column takes; the two value columns split the rest. */
const LABEL_SHARE = 0.34;
/** Text sizes of the cells and the headings, and the cells' line height, px. */
const CELL_SIZE = 14;
const HEADING_SIZE = 12;
const CELL_LINE_HEIGHT = 19;
/** Space above and below each line's text, and the smallest line height, px. */
const ROW_PADDING = 5;
const MIN_ROW_HEIGHT = 28;
/** Gap between columns, px. */
const COLUMN_GAP = 10;
/** Divider between lines, px. */
const DIVIDER_WIDTH = 1;

const TONE_COLORS: Record<CellTone, number> = {
    normal: KangaColors.foreground,
    loss: KangaStatusColors.danger,
    gain: KangaStatusColors.success,
    muted: KangaColors.muted,
};

function cellText(content: ComparisonCell, width: number, weight: "500" | "700"): Text {
    return label(content.text, {
        size: CELL_SIZE,
        weight,
        color: TONE_COLORS[content.tone],
        wrap: width,
        lineHeight: CELL_LINE_HEIGHT,
    });
}

/**
 * A small side-by-side table for a dialog card (what this browser has against
 * what the file has, or what a delete removes and keeps), with losses in red.
 * Returns the view and its height, measured from its lines rather than its
 * bounds.
 */
export function comparisonTable(options: ComparisonTableOptions): { view: Container; height: number } {
    const { width } = options;
    const view = new Container();
    const labelWidth = Math.round(width * LABEL_SHARE);
    const valueLeft = labelWidth + COLUMN_GAP;
    const valueWidth = (width - valueLeft - COLUMN_GAP) / 2;
    const secondLeft = valueLeft + valueWidth + COLUMN_GAP;
    const dividers = new Graphics();
    view.addChild(dividers);
    let y = 0;
    if (options.headings) {
        const [left, right] = options.headings;
        const style = { size: HEADING_SIZE, weight: "700" as const, color: KangaColors.muted, wrap: valueWidth };
        const leftHeading = label(left, style);
        const rightHeading = label(right, style);
        leftHeading.position.set(valueLeft, ROW_PADDING);
        rightHeading.position.set(secondLeft, ROW_PADDING);
        view.addChild(leftHeading, rightHeading);
        y = Math.max(MIN_ROW_HEIGHT, Math.max(leftHeading.height, rightHeading.height) + ROW_PADDING * 2);
    }
    for (const row of options.rows) {
        const name = cellText({ text: row.label, tone: row.labelTone }, labelWidth, "700");
        const [first, second] = row.cells;
        const firstText = cellText(first, second ? valueWidth : width - valueLeft, "500");
        const secondText = second ? cellText(second, valueWidth, "500") : null;
        const textHeight = Math.max(name.height, firstText.height, secondText?.height ?? 0);
        const rowHeight = Math.max(MIN_ROW_HEIGHT, textHeight + ROW_PADDING * 2);
        dividers.rect(0, y, width, DIVIDER_WIDTH);
        name.position.set(0, y + ROW_PADDING);
        firstText.position.set(valueLeft, y + ROW_PADDING);
        view.addChild(name, firstText);
        if (secondText) {
            secondText.position.set(secondLeft, y + ROW_PADDING);
            view.addChild(secondText);
        }
        y += rowHeight;
    }
    dividers.fill(KangaColors.border);
    return { view, height: y };
}
