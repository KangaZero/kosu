import { describe, expect, it } from "vitest";
import { safeFilename } from "@/core/download";

describe("safeFilename", () => {
    it("replaces characters file systems reject, control characters included", () => {
        expect(safeFilename('a/b\\c:d*e?f"g<h>i|j\u0007k', "x")).toBe("a_b_c_d_e_f_g_h_i_j_k");
    });

    it("collapses whitespace and falls back when nothing is left", () => {
        expect(safeFilename("  My \t Skin  ", "skin")).toBe("My Skin");
        expect(safeFilename("   ", "skin")).toBe("skin");
    });
});
