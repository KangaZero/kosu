// Parse + process a real ranked map end to end.
import { describe, expect, it } from "vitest";
import { parseOsu } from "@/beatmap/parser";
import { buildPlayableBeatmap } from "@/beatmap/processing";
import { NO_MODS, sanitizeMods } from "@/gameplay/mods";
import { fixtureOsu } from "./helpers";

describe("fixture map", () => {
    const data = parseOsu(fixtureOsu());

    it("decodes metadata and events", () => {
        expect(data.formatVersion).toBe(14);
        expect(data.metadata.beatmapId).toBe(3097691);
        expect(data.metadata.beatmapSetId).toBe(1510388);
        expect(data.metadata.titleUnicode).toBe("我武者羅 (TV Size)");
        expect(data.general.previewTime).toBe(56222);
        expect(data.general.sampleSet).toBe(2);
        expect(data.events.backgroundFile).toBe("aw.jpg");
        expect(data.events.breaks).toEqual([{ startTime: 17376, endTime: 20999 }]);
        expect(data.hitObjects.length).toBeGreaterThan(100);
    });

    for (const mods of [NO_MODS, sanitizeMods(["HR"]), sanitizeMods(["EZ"])]) {
        it(`processes cleanly with mods [${[...mods].join("")}]`, () => {
            const playable = buildPlayableBeatmap(data, mods);
            expect(playable.hitObjects).toHaveLength(data.hitObjects.length);
            let previousTime = Number.NEGATIVE_INFINITY;
            for (const hitObject of playable.hitObjects) {
                for (const value of [hitObject.x, hitObject.y, hitObject.time, hitObject.endTime]) {
                    expect(Number.isFinite(value)).toBe(true);
                }
                expect(hitObject.time).toBeGreaterThanOrEqual(previousTime);
                expect(hitObject.endTime).toBeGreaterThanOrEqual(hitObject.time);
                expect(hitObject.comboNumber).toBeGreaterThanOrEqual(1);
                previousTime = hitObject.time;
            }
            expect(playable.endTime).toBeGreaterThan(playable.startTime);

            const sliders = playable.hitObjects.filter((hitObject) => hitObject.kind === "slider");
            expect(sliders.length).toBeGreaterThan(0);
            for (const slider of sliders) {
                const eventTimes = slider.events.map((event) => event.time);
                const nonFinitePoints = slider.path.points.filter(
                    (point) => !(Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.t))
                );
                expect(slider.events.at(0)?.kind).toBe("head");
                expect(slider.events.at(-1)?.kind).toBe("tail");
                expect(eventTimes).toEqual(eventTimes.toSorted((first, second) => first - second));
                expect(nonFinitePoints).toEqual([]);
                expect(slider.path.length).toBeGreaterThan(0);
                expect(slider.events.filter((event) => event.kind === "repeat")).toHaveLength(slider.slides - 1);
            }
        });
    }
});
