import { describe, expect, it } from "vitest";
import type { RankedUser } from "@/app/UserStatistics";
import { userStatisticsOf } from "@/gameplay/userStatistics";
import { NO_ACCURACY, rankingRows, rankUsers } from "@/overlays/rankings/rankingRows";
import type { PlayEntry } from "@/storage/PlayLog";
import type { ScoreRecord } from "@/storage/ScoreStore";
import { testPlay, testScore, userIdSequence } from "../storage/records";

const nextId = userIdSequence(4);
const KANGA = nextId();
const MIRA = nextId();
const GUEST = nextId();

function ranked(id: string, name: string, scores: ScoreRecord[], plays: PlayEntry[]): RankedUser {
    return { id, name, statistics: userStatisticsOf(id, plays, scores) };
}

/** Kanga: high pp, little play time. Mira: lower pp, more ranked score and play time. Guest: nothing. */
const users: RankedUser[] = [
    ranked(GUEST, "Guest", [], []),
    ranked(
        MIRA,
        "Mira",
        [
            testScore(MIRA, { beatmapKey: "bid:1", pp: 40, score: 900_000, accuracy: 0.95, grade: "A" }),
            testScore(MIRA, { beatmapKey: "bid:2", pp: 30, score: 800_000, accuracy: 0.97, grade: "S" }),
        ],
        [testPlay(MIRA, { playTimeMs: 600_000 }), testPlay(MIRA, { playTimeMs: 600_000 })]
    ),
    ranked(
        KANGA,
        "KangaZero",
        [testScore(KANGA, { beatmapKey: "bid:1", pp: 300, score: 990_000, accuracy: 1, grade: "X" })],
        [testPlay(KANGA, { playTimeMs: 120_000 })]
    ),
];

const order = (sorted: readonly RankedUser[]): string[] => sorted.map((user) => user.name);

describe("rankUsers: the order of the table", () => {
    it("sorts by pp, ranked score, accuracy or play time, highest first", () => {
        expect(order(rankUsers(users, "performance"))).toEqual(["KangaZero", "Mira", "Guest"]);
        expect(order(rankUsers(users, "rankedScore"))).toEqual(["Mira", "KangaZero", "Guest"]);
        expect(order(rankUsers(users, "accuracy"))).toEqual(["KangaZero", "Mira", "Guest"]);
        expect(order(rankUsers(users, "playTime"))).toEqual(["Mira", "KangaZero", "Guest"]);
    });

    it("puts a user without pp scores below everyone on accuracy, and breaks ties by pp then name", () => {
        const zed = ranked(nextId(), "Zed", [], []);
        const amy = ranked(nextId(), "amy", [], []);
        expect(order(rankUsers([zed, amy], "accuracy"))).toEqual(["amy", "Zed"]);
        expect(order(rankUsers([...users, zed], "accuracy")).slice(-2)).toEqual(["Guest", "Zed"]);
    });

    it("breaks a tie on the sort key by pp", () => {
        const alpha = ranked(nextId(), "Alpha", [testScore(KANGA, { pp: 10 })], [testPlay(KANGA)]);
        const zulu = ranked(nextId(), "Zulu", [testScore(KANGA, { pp: 90 })], [testPlay(KANGA)]);
        // Alpha would win on name: the higher pp has to come first.
        expect(order(rankUsers([alpha, zulu], "playTime"))).toEqual(["Zulu", "Alpha"]);
    });

    it("leaves the input order alone", () => {
        const input = [ranked(GUEST, "Guest", [], []), ranked(KANGA, "KangaZero", [testScore(KANGA)], [])];
        rankUsers(input, "performance");
        expect(order(input)).toEqual(["Guest", "KangaZero"]);
    });
});

describe("rankingRows: the table's text", () => {
    it("numbers the rows, marks the current user and formats each column", () => {
        const [first, second, third] = rankingRows(users, "performance", MIRA);
        expect(first).toMatchObject({ rank: "1", name: "KangaZero", isCurrent: false, gradeSS: "1", gradeA: "0" });
        expect(second).toMatchObject({
            rank: "2",
            name: "Mira",
            isCurrent: true,
            playCount: "2",
            playTime: "20m",
            gradeS: "1",
            gradeA: "1",
        });
        expect(third).toMatchObject({
            rank: "3",
            name: "Guest",
            performance: "0",
            accuracy: NO_ACCURACY,
            playTime: "0m",
        });
    });

    it("shows pp as whole points with separators under the pp heading", () => {
        const big = ranked(nextId(), "Big", [testScore(KANGA, { pp: 4_000 })], []);
        expect(rankingRows([big], "performance", null)[0]?.performance).toMatch(/^4,\d{3}$/);
    });

    it("marks nobody when there is no current user", () => {
        expect(rankingRows(users, "performance", null).some((row) => row.isCurrent)).toBe(false);
    });
});
