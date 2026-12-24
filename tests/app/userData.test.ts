import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileManager } from "@/app/Profile";
import { type ImportChoice, UserData } from "@/app/UserData";
import { parseOsu } from "@/beatmap/parser";
import type { ScoreBeatmapSource } from "@/gameplay/importedPerformance";
import { userStatisticsOf } from "@/gameplay/userStatistics";
import { GameSettings } from "@/settings/Settings";
import { createMemoryAppDatabase } from "@/storage/idb";
import { PlayLog } from "@/storage/PlayLog";
import { DEFAULT_PLAYER_NAME } from "@/storage/profile";
import { ScoreStore } from "@/storage/ScoreStore";
import { avatarKeyOf, UserStore } from "@/storage/UserStore";
import type { ParsedUserExport } from "@/storage/userExport";
import type { UserId, UserResult } from "@/storage/users";
import { emptyLegacySource, NOW, PLAYED_AT, testPlay, testScore, userIdSequence } from "../storage/records";

const CREATED_AT = Date.UTC(2026, 0, 1);
const HOUR = 3_600_000;
const PICTURE = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
const OTHER_PICTURE = new Blob([new Uint8Array([255, 216, 255, 224])], { type: "image/jpeg" });

function okValue<Value>(result: UserResult<Value>): Value {
    if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
    return result.value;
}

/** One browser: a memory database with the real stores over it. */
async function browser(makeId: () => UserId = userIdSequence(), beatmaps: ScoreBeatmapSource = async () => null) {
    const database = createMemoryAppDatabase();
    const settings = new GameSettings();
    const store = new UserStore(
        async () => database,
        () => CREATED_AT,
        makeId
    );
    const profile = new ProfileManager(
        settings,
        store,
        () => null,
        async () => database
    );
    await profile.init();
    const plays = new PlayLog(database);
    const scores = new ScoreStore(database, async () => profile.currentId, { legacy: emptyLegacySource });
    await scores.init();
    await plays.init();
    const userData = new UserData(
        { profile, scores, plays, settings, database: async () => database, beatmaps },
        () => NOW,
        makeId
    );
    return { database, settings, profile, plays, scores, userData };
}

type Browser = Awaited<ReturnType<typeof browser>>;

/** A user with a few scores and attempts on `machine`, picture included. */
async function playedUser(machine: Browser, name: string): Promise<UserId> {
    const { id } = okValue(await machine.profile.create(name));
    await machine.scores.add(testScore(id, { beatmapKey: "bid:1", pp: 300, mods: ["HD"], grade: "SH" }), undefined);
    await machine.scores.add(testScore(id, { beatmapKey: "bid:2", pp: 150, date: PLAYED_AT + HOUR }), undefined);
    await machine.plays.add(testPlay(id, { beatmapKey: "bid:1", pp: 300 }));
    await machine.plays.add(testPlay(id, { beatmapKey: "bid:2", date: PLAYED_AT + HOUR }));
    await machine.plays.add(
        testPlay(id, { beatmapKey: "bid:2", outcome: "quit", grade: "F", date: PLAYED_AT + 2 * HOUR })
    );
    await machine.database.store("kv").put(PICTURE, avatarKeyOf(id));
    return id;
}

async function statisticsOn(machine: Browser, id: UserId) {
    const { userId: _unused, ...statistics } = userStatisticsOf(
        id,
        machine.plays.forUser(id),
        await machine.scores.forUser(id)
    );
    return statistics;
}

/** Export `ids` from one browser and read the file back as another would (through JSON text). */
async function exportAndRead(from: Browser, destination: Browser, ids: readonly UserId[]): Promise<ParsedUserExport> {
    const text = JSON.stringify(await from.userData.exportFile(ids));
    const parsed = await destination.userData.readFile(new Blob([text], { type: "application/json" }));
    if (!parsed.ok) throw new Error(parsed.error.message);
    return parsed.value;
}

beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("UserData export → import", () => {
    it("rebuilds the same statistics on another browser (the plan's round-trip test)", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "KangaZero");
        const away = await browser(userIdSequence(1));
        const parsed = await exportAndRead(home, away, [kanga]);
        const [match] = await away.userData.matches(parsed);
        expect(match?.kind).toBe("new");
        okValue(await away.userData.apply(parsed, [{ action: "add", name: "KangaZero", replacing: null }], false));
        const imported = away.profile.users.value.find((user) => user.name === "KangaZero");
        if (!imported) throw new Error("not imported");
        expect(await statisticsOn(away, imported.id)).toEqual(await statisticsOn(home, kanga));
        expect(await away.database.store("kv").get(avatarKeyOf(imported.id))).toBeInstanceOf(Blob);
    });

    it("merging the same file twice adds nothing the second time", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "KangaZero");
        const parsed = await exportAndRead(home, home, [kanga]);
        const [match] = await home.userData.matches(parsed);
        expect(match?.kind).toBe("update");
        const before = await statisticsOn(home, kanga);
        const outcome = okValue(
            await home.userData.apply(parsed, [{ action: "merge", target: kanga, name: "KangaZero" }], false)
        );
        expect(outcome.users[0]).toMatchObject({ scoresAdded: 0, playsAdded: 0, newAvatar: false, newCover: false });
        expect(await statisticsOn(home, kanga)).toEqual(before);
    });

    it("a merge that brings only a new picture is something new, and writes it", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "KangaZero");
        const parsed = await exportAndRead(home, home, [kanga]);
        const [user] = parsed.users;
        if (!user) throw new Error("expected one user in the file");
        expect(await home.userData.picturesNewFor(user, kanga)).toEqual({ avatar: false, cover: false });

        await home.database.store("kv").put(OTHER_PICTURE, avatarKeyOf(kanga));
        expect(await home.userData.picturesNewFor(user, kanga)).toEqual({ avatar: true, cover: false });
        const outcome = okValue(
            await home.userData.apply(parsed, [{ action: "merge", target: kanga, name: "KangaZero" }], false)
        );
        expect(outcome.users[0]).toMatchObject({ scoresAdded: 0, playsAdded: 0, newAvatar: true, newCover: false });
        expect(await home.userData.picturesNewFor(user, kanga)).toEqual({ avatar: false, cover: false });
    });

    it("an imported user takes an empty Guest's place, and play goes on as them", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "KangaZero");
        okValue(await home.profile.rename("Guest Kanga"));
        const fresh = await browser(userIdSequence(1));
        const guest = fresh.profile.current.value;
        if (!guest) throw new Error("no guest");
        // Someone else is on this browser too, listed first: play must still go on as the imported user.
        const zed = okValue(await fresh.profile.create("Zed"));
        await fresh.plays.add(testPlay(zed.id));
        const file = JSON.parse(JSON.stringify(await home.userData.exportFile([kanga])));
        file.users[0].name = DEFAULT_PLAYER_NAME;
        const parsed = await fresh.userData.readFile(new Blob([JSON.stringify(file)]));
        if (!parsed.ok) throw new Error(parsed.error.message);
        const [match] = await fresh.userData.matches(parsed.value);
        expect(match).toEqual({ kind: "replace-empty", holder: guest });
        const choice: ImportChoice = { action: "add", name: DEFAULT_PLAYER_NAME, replacing: guest.id };
        okValue(await fresh.userData.apply(parsed.value, [choice], false));
        expect(fresh.profile.users.value.map((user) => user.id)).toEqual([zed.id, kanga]);
        expect(fresh.profile.current.value?.id).toBe(kanga);
        expect(fresh.scores.topGrade("bid:1", kanga)).toBe("SH");
    });

    it("imports settings only when asked, and never this browser's own state", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "KangaZero");
        home.settings.apply({ showFps: true, lastBeatmap: "home-map" });
        const away = await browser(userIdSequence(1));
        away.settings.apply({ lastBeatmap: "away-map" });
        const awayUser = away.settings.currentUserId.value;
        const exported = await home.userData.exportFile([kanga]);
        expect(exported.settings).not.toHaveProperty("lastBeatmap");
        // A hand-edited file may still carry them: the import must not take them either.
        exported.settings = { ...exported.settings, lastBeatmap: "edited-map", currentUserId: kanga };
        const parsed = await away.userData.readFile(new Blob([JSON.stringify(exported)]));
        if (!parsed.ok) throw new Error(parsed.error.message);
        // Only the preference differs: this browser's own state never counts.
        expect(away.userData.settingsChangesFrom(parsed.value)).toEqual(["showFps"]);
        const outcome = okValue(
            await away.userData.apply(parsed.value, [{ action: "add", name: "KangaZero", replacing: null }], true)
        );
        expect(outcome.settingsChanged).toBe(1);
        expect(away.settings.toJSON()).toMatchObject({ showFps: true, lastBeatmap: "away-map" });
        expect(away.settings.currentUserId.value).toBe(awayUser);
        expect(away.userData.settingsChangesFrom(parsed.value)).toEqual([]);
    });

    it("imports settings on their own when the records are already here, and counts them", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "KangaZero");
        const parsed = await exportAndRead(home, home, [kanga]);
        expect(home.userData.settingsChangesFrom(parsed)).toEqual([]);
        home.settings.apply({ showFps: true, uiScale: 1.2 });
        expect(home.userData.settingsChangesFrom(parsed)).toEqual(["uiScale", "showFps"]);
        expect(home.userData.importSettings(parsed)).toBe(2);
        expect(home.settings.showFps.value).toBe(false);
        expect(home.userData.importSettings(parsed)).toBe(0);
    });

    it("lowers a pp the file claims beyond what the library's beatmap allows, and counts it", async () => {
        const fixture = join(__dirname, "..", "fixtures", "map1");
        const osuFile = readdirSync(fixture).find((name) => name.endsWith(".osu")) ?? "";
        const map = parseOsu(readFileSync(join(fixture, osuFile), "utf8"));
        const home = await browser();
        const { id } = okValue(await home.profile.create("Mira"));
        const faked = testScore(id, { beatmapKey: "bid:1", mechanics: "lazer", pp: 99_999 });
        await home.scores.add(faked, undefined);
        await home.scores.add(testScore(id, { beatmapKey: "bid:2", pp: 99_999, date: PLAYED_AT + HOUR }), undefined);
        const away = await browser(userIdSequence(), async (key) => (key === "bid:1" ? map : null));
        const parsed = await exportAndRead(home, away, [id]);
        const outcome = okValue(
            await away.userData.apply(parsed, [{ action: "add", name: "Mira", replacing: null }], false)
        );
        expect(outcome.ppLowered).toBe(1);
        const stored = await away.scores.forUser(id);
        const onLibraryMap = stored.find((record) => record.beatmapKey === "bid:1");
        expect(onLibraryMap?.pp).toBeLessThan(99_999);
        expect(onLibraryMap?.pp).toBeGreaterThan(0);
        expect(stored.find((record) => record.beatmapKey === "bid:2")?.pp).toBe(99_999);
    });

    it("replace swaps the user's records for the file's", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "KangaZero");
        const parsed = await exportAndRead(home, home, [kanga]);
        await home.scores.add(testScore(kanga, { beatmapKey: "bid:9", pp: 900 }), undefined);
        await home.plays.add(testPlay(kanga, { beatmapKey: "bid:9" }));
        okValue(await home.userData.apply(parsed, [{ action: "replace", target: kanga, name: "KangaZero" }], false));
        expect((await home.scores.forUser(kanga)).map((score) => score.beatmapKey).sort()).toEqual(["bid:1", "bid:2"]);
        expect(home.plays.forUser(kanga)).toHaveLength(3);
    });

    it("lists what a replace would lose: the local records the file lacks", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "KangaZero");
        const parsed = await exportAndRead(home, home, [kanga]);
        const [user] = parsed.users;
        if (!user) throw new Error("no user in the file");
        expect(await home.userData.recordsLostBy(user, kanga)).toEqual({ scores: [], plays: [] });
        await home.scores.add(testScore(kanga, { beatmapKey: "bid:9", pp: 900 }), undefined);
        await home.plays.add(testPlay(kanga, { beatmapKey: "bid:9" }));
        const lost = await home.userData.recordsLostBy(user, kanga);
        expect(lost.scores.map((score) => score.beatmapKey)).toEqual(["bid:9"]);
        expect(lost.plays.map((play) => play.beatmapKey)).toEqual(["bid:9"]);
    });
});

describe("UserData file names", () => {
    it("names a one-user export after the user, and dates every export", async () => {
        const home = await browser();
        const kanga = await playedUser(home, "Kanga/Zero");
        expect(home.userData.fileNameOf(await home.userData.exportFile([kanga]))).toBe(
            "kosu-Kanga_Zero-2026-12-22.json"
        );
        const guest = home.profile.users.value[0]?.id ?? "";
        expect(home.userData.fileNameOf(await home.userData.exportFile([guest, kanga]))).toBe(
            "kosu-users-2026-12-22.json"
        );
    });
});
