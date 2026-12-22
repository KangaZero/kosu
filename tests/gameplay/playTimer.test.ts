import { describe, expect, it } from "vitest";
import { PlayTimer } from "@/gameplay/PlayTimer";

/** A clock the test moves by hand. */
function fakeClock(): { now: () => number; advance: (milliseconds: number) => void } {
    let time = 1_000;
    return { now: () => time, advance: (milliseconds) => (time += milliseconds) };
}

describe("PlayTimer (kosu's play time, deliberately not lazer's PlayTimeProcessor)", () => {
    it("counts nothing before gameplay starts", () => {
        const clock = fakeClock();
        const timer = new PlayTimer(clock.now);
        clock.advance(5_000); // the loader
        expect(timer.elapsedMs).toBe(0);
        expect(timer.state).toBe("idle");
    });

    it("counts only while running: the pause menu and the resume countdown are left out", () => {
        const clock = fakeClock();
        const timer = new PlayTimer(clock.now);
        timer.start();
        clock.advance(10_000);
        timer.pause(); // pause menu opens
        clock.advance(30_000); // sitting in the menu
        clock.advance(3_000); // resume countdown: still paused
        timer.resume(); // play really resumes
        clock.advance(4_000);
        expect(timer.elapsedMs).toBe(14_000);
        expect(timer.stop()).toBe(14_000);
    });

    it("stops at the fail itself, and later calls change nothing", () => {
        const clock = fakeClock();
        const timer = new PlayTimer(clock.now);
        timer.start();
        clock.advance(8_000);
        const atFail = timer.stop();
        clock.advance(2_000); // the fail animation
        expect(atFail).toBe(8_000);
        expect(timer.stop()).toBe(8_000);
        expect(timer.elapsedMs).toBe(8_000);
    });

    it("ignores calls out of order (double pause, resume without pause, a second start)", () => {
        const clock = fakeClock();
        const timer = new PlayTimer(clock.now);
        timer.resume();
        timer.pause();
        expect(timer.state).toBe("idle");
        timer.start();
        clock.advance(1_000);
        timer.pause();
        timer.pause();
        clock.advance(1_000);
        timer.start();
        expect(timer.state).toBe("paused");
        timer.resume();
        timer.resume();
        clock.advance(1_000);
        expect(timer.stop()).toBe(2_000);
    });

    it("stopping a paused attempt keeps only the time played", () => {
        const clock = fakeClock();
        const timer = new PlayTimer(clock.now);
        timer.start();
        clock.advance(6_000);
        timer.pause();
        clock.advance(60_000); // quit from the pause menu
        expect(timer.stop()).toBe(6_000);
    });
});
