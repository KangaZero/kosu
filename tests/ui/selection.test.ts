import { describe, expect, it, vi } from "vitest";
import { Selection } from "@/ui/selection";

describe("Selection", () => {
    it("reports none, some and all for the header tick box", () => {
        const selection = new Selection([false, false, false]);
        expect(selection.state).toBe("none");
        selection.toggle(1);
        expect(selection.state).toBe("some");
        expect(selection.tickedIndices()).toEqual([1]);
        selection.setAll(true);
        expect(selection.state).toBe("all");
        expect(selection.count).toBe(3);
    });

    it("header toggle: a full list empties, a partial one fills", () => {
        const selection = new Selection([true, false]);
        selection.toggleAll();
        expect(selection.state).toBe("all");
        selection.toggleAll();
        expect(selection.state).toBe("none");
        selection.toggleAll();
        expect(selection.state).toBe("all");
    });

    it("emits only on a real change, and ignores rows that don't exist", () => {
        const selection = new Selection([true, true]);
        const changed = vi.fn();
        selection.changed.add(changed);
        selection.setAll(true);
        selection.toggle(5);
        selection.toggle(-1);
        expect(changed).not.toHaveBeenCalled();
        selection.setAll(false);
        expect(changed).toHaveBeenCalledTimes(1);
    });

    it("counts an empty list as none", () => {
        expect(new Selection([]).state).toBe("none");
    });

    it("copies its starting list, so the caller's array is never written", () => {
        const initial = [false];
        new Selection(initial).toggle(0);
        expect(initial).toEqual([false]);
    });
});
