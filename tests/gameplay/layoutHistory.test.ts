import { describe, expect, it } from "vitest";
import { LayoutHistory, type LayoutSnapshot, snapshotKey } from "@/gameplay/hud/layout/LayoutHistory";

const BUILT_IN: LayoutSnapshot = { builtIn: true };
const custom = (layout: string): LayoutSnapshot => ({ builtIn: false, layout });
const LIMIT = 3;

describe("LayoutHistory", () => {
    it("walks back and forward through recorded steps", () => {
        const history = new LayoutHistory(LIMIT);
        history.record(BUILT_IN);
        history.record(custom("a"));
        history.record(custom("b"));
        expect(history.undo()).toEqual(custom("a"));
        expect(history.undo()).toEqual(BUILT_IN);
        expect(history.canUndo).toBe(false);
        expect(history.undo()).toBeNull();
        expect(history.redo()).toEqual(custom("a"));
        expect(history.canRedo).toBe(true);
    });

    it("ignores a step equal to the current one", () => {
        const history = new LayoutHistory(LIMIT);
        history.record(custom("a"));
        history.record(custom("a"));
        expect(history.canUndo).toBe(false);
    });

    it("drops the redo steps when a new step is recorded after undoing", () => {
        const history = new LayoutHistory(LIMIT);
        history.record(custom("a"));
        history.record(custom("b"));
        history.undo();
        history.record(custom("c"));
        expect(history.canRedo).toBe(false);
        expect(history.undo()).toEqual(custom("a"));
    });

    it("keeps only the newest steps past the limit", () => {
        const history = new LayoutHistory(LIMIT);
        for (const layout of ["a", "b", "c", "d"]) history.record(custom(layout));
        expect(history.undo()).toEqual(custom("c"));
        expect(history.undo()).toEqual(custom("b"));
        expect(history.undo()).toBeNull();
    });

    it("tells the built-in layout apart from every custom one", () => {
        expect(snapshotKey(BUILT_IN)).not.toBe(snapshotKey(custom("{}")));
    });
});
