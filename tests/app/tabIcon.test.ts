import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tabIconSvg } from "@/app/tabIconArt";

describe("tabIconSvg", () => {
    it("is what public/favicon.svg holds (run `just favicon` after changing the icon or theme)", () => {
        expect(readFileSync("public/favicon.svg", "utf8").trim()).toBe(tabIconSvg(1));
    });

    it("draws the brand colours from the theme, and a tile background only for the home screen", () => {
        const favicon = tabIconSvg(1);
        expect(favicon).toContain('stop-color="#1db8c3"');
        expect(favicon).toContain('stop-color="#f570ae"');
        expect(favicon).not.toContain("<rect");
        expect(tabIconSvg(1, { tile: true })).toContain('<rect fill="#1e1e2e" height="100" width="100"/>');
    });
});
