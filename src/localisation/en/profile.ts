import { counted, englishNumbers, englishPlurals } from "@/localisation/en/grammar";

/** "3 Dec": a date within a backup line. Fixed to en-GB so the copy reads the same everywhere. */
const SHORT_DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
/** "3 Dec 2026": a backup's own date. */
const LONG_DATE = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});

/** What a merge brought besides records: both pictures, one of them, or neither. */
export type NewPictures = "both" | "avatar" | "cover" | null;

function isOne(count: number): boolean {
    return englishPlurals.select(count) === "one";
}

function scores(count: number): string {
    return counted(count, "score", "scores");
}

function plays(count: number): string {
    return counted(count, "play", "plays");
}

function users(count: number): string {
    return counted(count, "user", "users");
}

function settingsCount(count: number): string {
    return counted(count, "setting", "settings");
}

export const profile = {
    /** Words the profile overlay and the toolbar's user card share. */
    common: {
        localPlayer: "Local player",
        localPp: "Local pp",
        accuracy: "Accuracy",
        viewProfile: "View profile",
        editProfile: "Edit profile",
        cancel: "Cancel",
    },
    overlay: {
        subtitle: (scoreCount: number) => `Local player · ${scores(scoreCount)} set on this device`,
        namePlaceholder: "Your name",
        save: "Save",
        displayName: "Display name",
        profilePicture: "Profile picture",
        banner: "Banner",
        uploadPicture: "Upload picture",
        uploadBanner: "Upload banner",
        useDefault: "Use default",
        pictureNote: "Cropped square, saved on this device.",
        bannerNote: "Centre-cropped to a wide strip.",
        deleteData: "Delete profile data…",
        nameHintCurrent: (maxCharacters: number) =>
            `Shown on your scores and leaderboards (up to ${maxCharacters} characters).`,
        nameHintChanged: "Press Enter or Save to use this name.",
        renamed: (name: string) => `Your name is now ${name}.`,
        saveFailed: "Your profile could not be saved.",
        cropTitle: "Crop your picture",
        savePicture: "Save picture",
        zoom: "Zoom",
        cropHint: "Drag to move the picture, scroll or use the slider to zoom.",
    },
    /** Why a picked picture was refused. */
    pictureProblems: {
        notImage: "That file is not an image.",
        tooLarge: (megabytes: number) => `That image is too large (${megabytes} MB at most).`,
        empty: "That image is empty.",
        unreadable: "That image could not be read.",
    },
    /** Why a name was refused. */
    nameProblems: {
        empty: "Your name cannot be empty.",
        tooLong: (maxCharacters: number) => `Your name can be at most ${maxCharacters} characters.`,
        unprintable: "Your name contains characters that cannot be shown.",
        damagedRecord: "That user record is damaged.",
    },
    /** Why a user operation was refused (`UserError`), as the player reads it. */
    userErrors: {
        nameTaken: (name: string) => `Another user on this browser is already called ${name}.`,
        idTaken: "That user is already on this browser.",
        notFound: "That user is no longer on this browser.",
        tooManyUsers: (limit: number) => `This browser can hold at most ${limit} users.`,
        busyGameplay: "Finish or quit the current play first.",
        busyEditor: "Close the editor first.",
        invalidRecord: "A score or play in that file is damaged, so nothing was imported.",
        corruptRecord: "A saved user is damaged and was skipped.",
        storageFailed: "Your users could not be saved.",
    },
    view: {
        playTime: "Play time",
        bestPerformance: "Best performance",
        bestPerformanceEmpty: "No scores with pp yet. Pass a beatmap to set one.",
        historical: "Historical",
        playHistory: "Play history",
        mostPlayed: "Most played beatmaps",
        noPlays: "No plays yet.",
        recentPlays: "Recent plays (24h)",
        recentPlaysEmpty: "No plays in the last 24 hours.",
        scoresWithoutPp: (count: number) =>
            `${scores(count)} from before kosu saved pp ${isOne(count) ? "isn't" : "aren't"} counted.`,
        playsAtMost: (count: number) => `${plays(count)} at most`,
        playCount: (count: number) => plays(count),
        /** Best performance's value: the pp, then osu-web's "weighted 95%". */
        weighted: (performance: string, percent: number) => `${performance}  ·  weighted ${percent}%`,
        /** How a recent play ended, when it didn't pass. */
        outcomes: { passed: "passed", failed: "failed", quit: "quit" },
        stats: {
            rankedScore: "Ranked score",
            accuracy: "Accuracy",
            playCount: "Play count",
            totalScore: "Total score",
            totalHits: "Total hits",
            hitsPerPlay: "Hits per play",
            maximumCombo: "Maximum combo",
        },
    },
    card: {
        addUser: "Add user…",
        userLimit: (limit: number) => `kosu holds up to ${limit} users on one browser.`,
        localRankings: "Local rankings",
        exportData: "Export my data…",
        importData: "Import data…",
    },
    actions: {
        playingAs: (name: string) => `Playing as ${name}.`,
        addTitle: "Add a user",
        addText:
            "Everyone on this browser shares its beatmaps, skins and settings. Each user has their own scores, plays and picture.",
        addConfirm: "Add and switch",
        namePlaceholder: "Name",
        added: (name: string) => `Added ${name}. You're playing as them now.`,
    },
    /** The export, import and delete cards (plan PR 3, cards A–F) and their notifications. */
    userData: {
        shortDate: (epochMs: number) => SHORT_DATE.format(epochMs),
        longDate: (epochMs: number) => LONG_DATE.format(epochMs),
        exportCaption: (selected: number) => `Export ${users(selected)}`,
        continueCaption: (selected: number) => `Continue with ${users(selected)}`,
        userLimit: (limit: number, localUsers: number) => `This browser can hold ${limit} users (${localUsers} now)`,
        results: {
            newUser: "New user",
            update: (newScores: number) => `Update · +${scores(newScores)}`,
            renamed: (newScores: number) => `Renamed · +${scores(newScores)}`,
            nameTaken: "Name taken",
            replaces: (name: string) => `Replaces ${name}`,
        },
        olderBackup: (exportedOn: string, lastPlay: string) =>
            `This backup is from ${exportedOn}; you have played since then (last play ${lastPlay}).`,
        nothingNew: (scoreCount: number, playCount: number) =>
            `Nothing new in this file: you already have all ${scores(scoreCount)} and ${plays(playCount)}.`,
        settingsOption: (differing: number) =>
            `Also import settings · ${englishNumbers.format(differing)} ${isOne(differing) ? "differs" : "differ"} from yours`,
        settingsImported: (changed: number) =>
            `${settingsCount(changed)} imported; your scores and plays were already up to date.`,
        ppLowered: (count: number) =>
            `${scores(count)} claimed more pp than ${isOne(count) ? "its" : "their"} hits are worth on your copy of the beatmap; lowered to that.`,
        importedAdded: (name: string) => `${name} (new)`,
        importedReplaced: (name: string) => `${name} (replaced)`,
        /** A merged user: the scores it added and its new pictures (a merge that only brought pictures says so, not "+0 scores"). */
        importedMerged: (name: string, scoresAdded: number, pictures: NewPictures) => {
            const added = `+${scores(scoresAdded)}`;
            const newPictures =
                pictures === "both"
                    ? "new picture and banner"
                    : pictures === "avatar"
                      ? "new picture"
                      : pictures === "cover"
                        ? "new banner"
                        : null;
            if (newPictures === null) return `${name} (${added})`;
            return scoresAdded > 0 ? `${name} (${added}, ${newPictures})` : `${name} (${newPictures})`;
        },
        importDone: (parts: readonly string[], settingsChanged: number) => {
            const settings = settingsChanged > 0 ? ` ${settingsCount(settingsChanged)} changed.` : "";
            return `Imported ${users(parts.length)}: ${parts.join(", ")}.${settings}`;
        },
        switchHint: (summary: string, name: string) => `${summary} Click to switch to ${name}.`,
        picturesSkipped: (count: number) =>
            `${counted(count, "picture", "pictures")} in the file couldn't be read; the current ones stay.`,
        saved: (fileName: string) => `Saved ${fileName}.`,
        exportFailed: "The export could not be saved.",
        importCancelled: "Import cancelled. Nothing was changed.",
        checkingPp: "Checking pp…",
        columns: {
            user: "User",
            userInFile: "User in file",
            scores: "Scores",
            plays: "Plays",
            lastPlayed: "Last played",
            result: "Result",
        },
        rows: {
            name: "Name",
            userId: "User id",
            pictures: "Picture / banner",
            scores: "Scores",
            plays: "Plays",
            playTime: "Play time",
            exported: "Exported",
            backupFrom: "Backup from",
            deleted: "Deleted",
            kept: "Kept",
        },
        headings: {
            thisBrowser: "This browser",
            file: "File",
            now: "Now",
            afterReplace: "After replace",
            local: (name: string) => `Local ${name}`,
        },
        /** "set / none": whether a picture and a banner are there. */
        pictureState: (avatar: boolean, cover: boolean) => `${avatar ? "set" : "none"} / ${cover ? "set" : "none"}`,
        newCount: (count: number) => `+${englishNumbers.format(count)} new`,
        exportDialog: {
            title: "Export user data",
            text: "Everything stays on this device. The file holds the users' scores, plays, pictures and this browser's settings (not replays); load it into kosu in another browser.",
        },
        unreadableFile: {
            title: "This file can't be imported",
            text: (problem: string) => `It isn't a kosu data export, or it's damaged: ${problem} Nothing was changed.`,
            ok: "OK",
        },
        importDialog: {
            title: "Import user data",
            text: (exportedOn: string) =>
                `This file was exported on ${exportedOn}. Pick who to bring in; anyone who needs a decision gets their own card next.`,
        },
        updateCard: {
            title: "Update your profile?",
            text: (name: string, olderBackup: string | null) =>
                `This file is from ${name}, the same user as this profile. Merging adds what you don't have. Your picture and banner will be overwritten by the file's.${olderBackup ? `\n\n${olderBackup}` : ""}`,
            merge: "Merge into my profile",
            replace: "Hold to replace everything",
        },
        replaceCard: {
            titleSmaller: "Replace with a smaller backup?",
            titleLoss: "Replace and lose data?",
            text: (name: string, nothingToAdd: boolean) =>
                `Replacing deletes what ${name} has that this file doesn't, for good. Merge keeps everything and only adds what's missing${nothingToAdd ? " (nothing, in this case)" : ""}.`,
            backupFrom: (exportedOn: string, lastPlay: string | null) =>
                `${exportedOn}${lastPlay === null ? "" : ` · you've played since then (last play ${lastPlay})`}`,
            exportFirst: "Export my current data first",
            mergeInstead: "Merge instead (keeps everything)",
            loseScores: (count: number) => `Hold to replace and lose ${scores(count)}`,
            losePlays: (count: number) => `Hold to replace and lose ${plays(count)}`,
        },
        renamedCard: {
            title: (oldName: string, newName: string) => `${oldName} was renamed to ${newName}`,
            text: "This file belongs to the same user (matching id) under a new name. Merging adds what you don't have and overwrites this user's picture and banner.",
            rename: (name: string) => `Merge and rename to ${name}`,
        },
        /** Card B and card E: merge into the local user and keep their name. */
        mergeKeep: (name: string) => `Merge, keep ${name}`,
        nameTakenTitle: (name: string) => `"${name}" is already taken`,
        takenByAnotherText: (localName: string, fileName: string) =>
            `This file is ${localName} (the same id) under the name ${fileName}, which another user on this browser has. Merge the data into ${localName} and keep that name, or cancel.`,
        nameTakenCard: {
            text: (name: string) =>
                `This file is a different user (different id) with the same name as one of this browser's users. Names must be unique here, so import it under a new name, or replace the local ${name} entirely.`,
            placeholder: "Import as",
            taken: (name: string) => `Another user is already called ${name}.`,
            importNew: "Import as new user",
            replace: (name: string) => `Hold to replace local ${name}`,
        },
        deleteCard: {
            title: (name: string) => `Delete ${name}?`,
            text: "This permanently removes this user and everything below from this browser. It can't be undone, so export a backup first if you might want it back.",
            deleted: (name: string, scoreCount: number, playCount: number, playTime: string) =>
                `The user ${name} · ${scores(scoreCount)} and their replays · ${plays(playCount)} (${playTime}) · picture and banner`,
            /**
             * What stays: the other users (the first few by name, then "and N more"),
             * and who plays next when the deleted user is the current one.
             */
            kept: (otherNames: readonly string[], moreOthers: number, next: string | null, isCurrent: boolean) => {
                const named = otherNames.join(", ");
                const others = moreOthers > 0 ? `${named} and ${moreOthers} more` : named;
                const kept =
                    next === null
                        ? "Beatmaps, skins, settings."
                        : `Other users (${others}), beatmaps, skins, settings.`;
                if (!isCurrent) return kept;
                return next === null
                    ? `${kept} A fresh "Guest" is made afterwards.`
                    : `${kept} You switch to ${next} afterwards.`;
            },
            exportFirst: "Export a backup first",
            hold: "Hold to delete",
            done: (name: string) => `Deleted ${name}.`,
        },
    },
    /** Why an export file was refused: a field's path, then what is wrong with it. */
    exportFile: {
        sentence: (path: string, problem: string) => (path ? `${path} ${problem}.` : `${problem}.`),
        problems: {
            notJson: "This file isn't JSON, so it isn't a kosu user data export",
            tooLarge: "This file is too large to be a kosu user data export",
            notExport: "This isn't a kosu user data export",
            newerVersion: "is from a newer kosu: update this page and try again",
            version: (version: number) => `must be ${version}`,
            text: "must be text",
            notEmpty: "must not be empty",
            flag: "must be true or false",
            amount: "must be a number of at least 0",
            whole: "must be a whole number",
            unit: "must be a number from 0 to 1",
            oneOf: (members: readonly string[]) => `must be one of ${members.join(", ")}`,
            mods: "must be a list of mods",
            unknownMod: "is not a known mod",
            date: "must be a UTC date like 2026-12-22T05:10:00.000Z",
            future: "is in the future",
            picture: "must be an image data: URL or null",
            object: "must be an object",
            list: "must be a list",
            unusableName: (reason: string) => `is not a usable name (${reason})`,
            uuid: "must be a version 4 UUID",
            incompleteScore: "is not a complete score",
            incompletePlay: "is not a complete play",
            noUsers: "must hold at least one user",
            duplicate: "appears twice in this file",
            noOwner: "names no user in this file",
        },
    },
    checkboxTable: {
        all: "All",
        none: "None",
        selected: (count: number, size: number) => `${count} of ${size} selected`,
    },
    statisticsUpdate: { title: "Performance" },
} as const;
