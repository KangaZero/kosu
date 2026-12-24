import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseOsu } from "@/beatmap/parser";
import { buildPlayableBeatmap, playableOptions } from "@/beatmap/processing";
import { mulberry32 } from "@/core/math";
import { elementAt } from "@/core/typeHelpers";
import { GameplayRules } from "@/gameplay/GameplayRules";
import { AutoPlayer } from "@/gameplay/input/AutoPlayer";
import type { GameplayButton } from "@/gameplay/input/GameplayInput";
import { inputMode, type ModSet, NO_MODS, sanitizeMods, scoreMultiplier } from "@/gameplay/mods";
import { RulesDriver } from "@/gameplay/RulesDriver";
import {
    clampReplaySpeed,
    formatReplaySpeed,
    REPLAY_SPEED_MAX,
    REPLAY_SPEED_MIN,
    replayTrackRate,
    seekFraction,
    seekTimeAt,
} from "@/gameplay/replay/playbackSpeed";
import { BUTTON_BITS, decodeReplay, encodeReplay, quantize, type ReplayEvent } from "@/gameplay/replay/Replay";
import { ReplayPlayback } from "@/gameplay/replay/ReplayPlayback";
import { ReplayRecorder } from "@/gameplay/replay/ReplayRecorder";
import { HealthProcessor } from "@/gameplay/scoring/HealthProcessor";
import { GAMEPLAY_MECHANICS, type GameplayMechanics } from "@/gameplay/scoring/mechanics";
import { ScoreProcessor } from "@/gameplay/scoring/ScoreProcessor";

const FIXDIR = join(__dirname, "..", "fixtures", "map1");
const osuFile = readdirSync(FIXDIR).find((f) => f.endsWith(".osu"))!;
const fixture = parseOsu(readFileSync(join(FIXDIR, osuFile), "utf8"));
/** Each seed is a different sloppy play. */
const REPLAY_SEEDS = [1, 7, 42] as const;
/** Playback renders at its own uneven frames: a seed apart from the live play's. */
const PLAYBACK_SEED_OFFSET = 100;

/** Rules + driver as the Player builds them, with every judgement logged. */
function setup(mods: ModSet, mechanics: GameplayMechanics) {
    const beatmap = buildPlayableBeatmap(fixture, mods, playableOptions(mechanics));
    const score = new ScoreProcessor({ difficultyMultiplier: 4, modMultiplier: scoreMultiplier(mods), mechanics });
    const health = new HealthProcessor({
        hpDifficulty: beatmap.difficulty.hp,
        breaks: beatmap.breaks,
        drainStart: beatmap.startTime,
        drainEnd: beatmap.endTime,
        noFail: true,
        mechanics,
        objects: beatmap.hitObjects,
        od: beatmap.difficulty.od,
    });
    const rules = new GameplayRules(beatmap, mods, score, health, mechanics);
    const mode = inputMode(mods);
    const auto = mode === "autopilot" ? new AutoPlayer(beatmap) : null;
    const driver = new RulesDriver(rules, mode, auto);
    const log: string[] = [];
    rules.objectJudged.add((i) => log.push(`${i.index}:${i.result}@${i.time}`));
    rules.nestedJudged.add((i, ev, hit) => log.push(`${i}.${ev.kind}@${ev.time}:${hit}`));
    rules.spun.add((index, award) => log.push(`${index}:spin${award === "spin" ? "" : "+"}`));
    return { beatmap, score, health, rules, driver, log };
}

/**
 * A sloppy human play as the Player sees it: uneven frame times (with
 * hitches), a shaky cursor that drifts off sliders, presses early/late or
 * skipped between frames, early releases and a pause. Input goes through
 * the recorder and the rules judge what it records, like live play.
 */
function livePlay(mods: ModSet, mechanics: GameplayMechanics, seed: number) {
    const s = setup(mods, mechanics);
    const rand = mulberry32(seed);
    const path = new AutoPlayer(s.beatmap);
    const rec = new ReplayRecorder();
    const presses = path.presses
        .map((p) => ({ ...p, time: p.time + (rand() - 0.5) * 90, skip: rand() < 0.08 }))
        .sort((a, b) => a.time - b.time);
    let pi = 0;
    let button: GameplayButton = "K1";
    let releaseEarly = -Infinity;
    const resumeAt = s.beatmap.startTime + (s.beatmap.endTime - s.beatmap.startTime) / 2;
    let resumed = false;
    const end = s.beatmap.endTime + 1000;
    const shake = () => (rand() - 0.5) * 30;
    for (let t = s.beatmap.startTime - 2000; t <= end; ) {
        // Presses arrive between frames with their own timestamps.
        while (pi < presses.length && elementAt(presses, pi).time <= t) {
            const p = elementAt(presses, pi++);
            if (p.skip) continue;
            button = button === "K1" ? "K2" : "K1";
            const e = rec.press(p.time, p.x + shake(), p.y + shake(), button);
            s.driver.press(e.time, e.x, e.y);
            if (rand() < 0.15) releaseEarly = p.time + 30;
        }
        if (!resumed && t >= resumeAt) {
            resumed = true;
            rec.resume(t);
            s.driver.resume();
        }
        const a = path.cursorAt(t);
        const held = a.held && !(t > releaseEarly && t < releaseEarly + 200);
        const drift = rand() < 0.02 ? 120 : 0;
        const f = rec.frame(t, a.x + shake() + drift, a.y + shake(), held ? BUTTON_BITS[button] : 0);
        if (f) s.driver.apply(f);
        t += rand() < 0.03 ? 60 + rand() * 80 : 3 + rand() * 15;
    }
    return { ...s, events: rec.events };
}

/** Watch a replay through the playback at its own uneven render frames. */
function watch(events: readonly ReplayEvent[], mods: ModSet, mechanics: GameplayMechanics, seed: number) {
    const s = setup(mods, mechanics);
    const playback = new ReplayPlayback(events);
    const rand = mulberry32(seed);
    for (let t = s.beatmap.startTime - 2500; !playback.done; t += 1 + rand() * 40)
        playback.advance(t, (e) => s.driver.apply(e));
    return { ...s, playback };
}

function summary(s: ReturnType<typeof setup>) {
    const sc = s.score;
    return {
        score: sc.score,
        accuracy: sc.accuracy,
        maxCombo: sc.maxCombo,
        combo: sc.combo,
        counts: [sc.count300, sc.count100, sc.count50, sc.countMiss],
        ticks: [sc.sliderTicksHit, sc.sliderTicksTotal],
        hp: s.health.hp,
        errors: s.rules.hitErrors.slice(),
        finished: s.rules.finished,
    };
}

/**
 * Room for the tests that simulate whole plays frame by frame (record, then
 * watch, for every seed or speed): 0.8 to 2 s each on a quiet machine, but
 * 3 to 6 s when the CPU is shared, past Vitest's 5 s default (measured
 * 2026-12-24 with three test runs at once, load average 39).
 */
const SIMULATION_TIMEOUT_MS = 30_000;

describe.each(GAMEPLAY_MECHANICS)("replays (%s)", (mechanics) => {
    /** Record a live play, then watch its replay through the playback. */
    const recordAndWatch = (mods: ModSet, seed: number) => {
        const live = livePlay(mods, mechanics, seed);
        const watched = watch(decodeReplay(encodeReplay(live.events)), mods, mechanics, seed + PLAYBACK_SEED_OFFSET);
        return { live, watched };
    };
    /** What a replay must reproduce: the score and every judgement, in order. */
    const outcome = (play: ReturnType<typeof setup>) => ({ summary: summary(play), log: play.log });
    const sloppyCases: [string, ModSet][] = [
        ["no mods", NO_MODS],
        ["HR", sanitizeMods(["HR"])],
        ["DT HD", sanitizeMods(["DT", "HD"])],
        ["Autopilot", sanitizeMods(["AP"])],
    ];
    it.each(sloppyCases)(
        "a recorded play replays to the same judgements (%s)",
        (_name, mods) => {
            for (const seed of REPLAY_SEEDS) {
                const { live, watched } = recordAndWatch(mods, seed);
                expect(outcome(watched)).toEqual(outcome(live));
                // A sloppy play, so the comparison means something.
                expect(live.score.accuracy < 1 || live.score.sliderTicksHit < live.score.sliderTicksTotal).toBe(true);
            }
        },
        SIMULATION_TIMEOUT_MS
    );
    // Relax still aims well enough that its play can come out clean.
    it(
        "a recorded play replays to the same judgements (Relax)",
        () => {
            for (const seed of REPLAY_SEEDS) {
                const { live, watched } = recordAndWatch(sanitizeMods(["RX"]), seed);
                expect(outcome(watched)).toEqual(outcome(live));
            }
        },
        SIMULATION_TIMEOUT_MS
    );
    it("the live play's pause is recorded as one resume", () => {
        const live = livePlay(NO_MODS, mechanics, REPLAY_SEEDS[0]);
        expect(live.events.filter((event) => event.kind === "resume")).toHaveLength(1);
    });
});

describe("replay encoding", () => {
    it("round-trips every event exactly", () => {
        const events: ReplayEvent[] = [
            { kind: "frame", time: quantize(-1534.27), x: quantize(256.3), y: quantize(-12.01), buttons: 0 },
            { kind: "press", time: quantize(100.5), x: quantize(1e4), y: quantize(3.3), button: "M2" },
            { kind: "frame", time: quantize(99.9), x: 0, y: 0, buttons: 15 },
            { kind: "resume", time: quantize(5e6) },
            { kind: "press", time: quantize(5e6 + 1), x: quantize(-700.06), y: 1, button: "K1" },
        ];
        expect(decodeReplay(encodeReplay(events))).toEqual(events);
        expect(decodeReplay(encodeReplay([]))).toEqual([]);
    });

    it("stays compact: a few bytes per frame, even for this very shaky cursor", () => {
        const live = livePlay(NO_MODS, "lazer", 3);
        const data = encodeReplay(live.events);
        expect(live.events.length).toBeGreaterThan(1000);
        expect(data.length / live.events.length).toBeLessThan(6);
    });

    it("rejects corrupt data", () => {
        expect(() => decodeReplay(new Uint8Array([1, 2, 3]))).toThrow();
    });

    it("records button changes at once and caps frames while only moving", () => {
        const rec = new ReplayRecorder();
        expect(rec.frame(0, 1, 1, 0)).not.toBeNull();
        expect(rec.frame(2, 2, 2, 0)).toBeNull();
        expect(rec.frame(3, 2, 2, 1)).not.toBeNull();
        expect(rec.frame(3 + 1000 / 120, 5, 5, 1)).not.toBeNull();
    });

    it("playback reports the replayed keys and an interpolated cursor", () => {
        const p = new ReplayPlayback([
            { kind: "frame", time: 0, x: 0, y: 0, buttons: 0 },
            { kind: "press", time: 5, x: 0, y: 0, button: "K2" },
            { kind: "frame", time: 10, x: 100, y: 50, buttons: BUTTON_BITS.K2 },
        ]);
        const seen: string[] = [];
        p.advance(5, (e) => seen.push(e.kind));
        expect(seen).toEqual(["frame", "press"]);
        expect(p.down.K2).toBe(true);
        expect(p.counts.K2).toBe(1);
        expect(p.cursorAt(7.5)).toEqual({ x: 50, y: 25 });
        p.advance(10, () => {});
        expect(p.done).toBe(true);
    });
});

describe("replay playback speed", () => {
    /**
     * Watch at a changing playback speed, pausing now and then: each
     * rendered frame (~16.7 ms of wall time, uneven) advances the clock by
     * that much times the speed, as the track's rate does.
     */
    function watchAtSpeeds(
        events: readonly ReplayEvent[],
        mods: ModSet,
        mechanics: GameplayMechanics,
        speeds: number[],
        seed: number
    ) {
        const s = setup(mods, mechanics);
        const playback = new ReplayPlayback(events);
        const rand = mulberry32(seed);
        let t = s.beatmap.startTime - 2500;
        let frame = 0;
        while (!playback.done) {
            const speed = elementAt(speeds, Math.floor(frame / 200) % speeds.length);
            const paused = frame % 500 > 480;
            if (!paused) t += (10 + rand() * 15) * replayTrackRate(1, speed);
            playback.advance(t, (e) => s.driver.apply(e));
            frame++;
        }
        return s;
    }

    it.each(GAMEPLAY_MECHANICS)(
        "judges the same at any speed, paused or not (%s)",
        (mechanics) => {
            for (const mods of [NO_MODS, sanitizeMods(["DT"]), sanitizeMods(["HT", "HR"])]) {
                const live = livePlay(mods, mechanics, 11);
                const events = decodeReplay(encodeReplay(live.events));
                for (const speeds of [[0.25], [2], [0.5, 1.75, 1, 0.25, 2]]) {
                    const watched = watchAtSpeeds(events, mods, mechanics, speeds, 5);
                    expect(summary(watched)).toEqual(summary(live));
                    expect(watched.log).toEqual(live.log);
                }
            }
        },
        SIMULATION_TIMEOUT_MS
    );

    it("maps the slider to the track rate", () => {
        expect(clampReplaySpeed(0.1)).toBe(REPLAY_SPEED_MIN);
        expect(clampReplaySpeed(3)).toBe(REPLAY_SPEED_MAX);
        expect(clampReplaySpeed(1.234)).toBe(1.25);
        expect(clampReplaySpeed(Number.NaN)).toBe(1);
        expect(replayTrackRate(1.5, 0.5)).toBeCloseTo(0.75);
        expect(replayTrackRate(0.75, 2)).toBeCloseTo(1.5);
        expect(replayTrackRate(0, 1)).toBe(1);
        expect(formatReplaySpeed(0.25)).toBe("0.25x");
        expect(formatReplaySpeed(1)).toBe("1.00x");
    });

    it("maps the seek bar to song time and back", () => {
        expect(seekFraction(500, 0, 1000)).toBe(0.5);
        expect(seekFraction(-100, 0, 1000)).toBe(0);
        expect(seekFraction(2000, 0, 1000)).toBe(1);
        expect(seekFraction(5, 10, 10)).toBe(0);
        expect(seekTimeAt(0.25, -2000, 2000)).toBe(-1000);
        expect(seekTimeAt(2, 0, 100)).toBe(100);
        expect(seekTimeAt(seekFraction(1234, -500, 90000), -500, 90000)).toBeCloseTo(1234);
    });
});
