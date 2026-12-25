import type { Strings } from "@/localisation";
import type { NewPictures } from "@/localisation/en/profile";
import { counted, japaneseNumbers } from "@/localisation/ja/grammar";

/** "12月3日": a date within a backup line, in UTC like the English copy. */
const SHORT_DATE = new Intl.DateTimeFormat("ja", { day: "numeric", month: "short", timeZone: "UTC" });
/** "2026年12月3日": a backup's own date. */
const LONG_DATE = new Intl.DateTimeFormat("ja", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
});

function scores(count: number): string {
    return `スコア ${counted(count, "件")}`;
}

function plays(count: number): string {
    return `プレイ ${counted(count, "回")}`;
}

function people(count: number): string {
    return counted(count, "人");
}

function users(count: number): string {
    return `ユーザー ${people(count)}`;
}

/** "スコア +3 件": the scores an import adds. */
function addedScores(count: number): string {
    return `スコア +${counted(count, "件")}`;
}

function settingsCount(count: number): string {
    return `設定 ${counted(count, "件")}`;
}

function newPicturesText(pictures: NewPictures): string | null {
    if (pictures === "both") return "新しいプロフィール画像とバナー";
    if (pictures === "avatar") return "新しいプロフィール画像";
    return pictures === "cover" ? "新しいバナー" : null;
}

export const profile = {
    common: {
        localPlayer: "ローカルプレイヤー",
        localPp: "ローカル pp",
        accuracy: "精度",
        viewProfile: "プロフィールを表示",
        editProfile: "プロフィールを編集",
        cancel: "キャンセル",
    },
    overlay: {
        subtitle: (scoreCount: number) => `ローカルプレイヤー · この端末で記録した${scores(scoreCount)}`,
        namePlaceholder: "名前",
        save: "保存",
        displayName: "表示名",
        profilePicture: "プロフィール画像",
        banner: "バナー",
        uploadPicture: "画像をアップロード",
        uploadBanner: "バナーをアップロード",
        useDefault: "デフォルトに戻す",
        pictureNote: "正方形に切り抜き、この端末に保存します。",
        bannerNote: "中央を横長に切り抜きます。",
        deleteData: "プロフィールのデータを削除…",
        nameHintCurrent: (maxCharacters: number) =>
            `スコアやランキングに表示されます（${japaneseNumbers.format(maxCharacters)} 文字まで）。`,
        nameHintChanged: "Enter キーか「保存」でこの名前にします。",
        renamed: (name: string) => `名前を ${name} に変更しました。`,
        saveFailed: "プロフィールを保存できませんでした。",
        cropTitle: "画像の切り抜き",
        savePicture: "画像を保存",
        zoom: "ズーム",
        cropHint: "ドラッグで画像を移動、スクロールかスライダーで拡大・縮小します。",
    },
    pictureProblems: {
        notImage: "このファイルは画像ではありません。",
        tooLarge: (megabytes: number) => `画像が大きすぎます（${japaneseNumbers.format(megabytes)} MB まで）。`,
        empty: "この画像は空です。",
        unreadable: "この画像を読み込めませんでした。",
    },
    nameProblems: {
        empty: "名前を入力してください。",
        tooLong: (maxCharacters: number) => `名前は ${japaneseNumbers.format(maxCharacters)} 文字までです。`,
        unprintable: "名前に表示できない文字が含まれています。",
        damagedRecord: "このユーザーのデータは破損しています。",
    },
    userErrors: {
        nameTaken: (name: string) => `このブラウザには ${name} という名前のユーザーがすでに登録されています。`,
        idTaken: "このユーザーはすでにこのブラウザに登録されています。",
        notFound: "このユーザーはこのブラウザにもう登録されていません。",
        tooManyUsers: (limit: number) => `このブラウザに登録できるユーザーは ${people(limit)}までです。`,
        busyGameplay: "先に今のプレイを終えるか中断してください。",
        busyEditor: "先にエディターを閉じてください。",
        invalidRecord: "ファイル内のスコアかプレイが破損しているため、何もインポートしませんでした。",
        corruptRecord: "保存されたユーザーが破損していたため、スキップしました。",
        storageFailed: "ユーザーを保存できませんでした。",
    },
    view: {
        playTime: "プレイ時間",
        bestPerformance: "ベストパフォーマンス",
        bestPerformanceEmpty: "pp のあるスコアはまだありません。ビートマップをクリアすると記録されます。",
        historical: "履歴",
        playHistory: "プレイ回数の履歴",
        mostPlayed: "プレイ回数の多いビートマップ",
        noPlays: "まだプレイがありません。",
        recentPlays: "最近のプレイ（24 時間以内）",
        recentPlaysEmpty: "過去 24 時間のプレイはありません。",
        scoresWithoutPp: (count: number) => `kosu が pp を保存する前の${scores(count)}は集計に含まれません。`,
        playsAtMost: (count: number) => `最多 ${counted(count, "回")}`,
        playCount: (count: number) => counted(count, "回"),
        weighted: (performance: string, percent: number) => `${performance}  ·  割合 ${percent}%`,
        outcomes: { passed: "クリア", failed: "失敗", quit: "中断" },
        stats: {
            rankedScore: "合計 Ranked スコア",
            accuracy: "精度",
            playCount: "プレイ回数",
            totalScore: "合計スコア",
            totalHits: "合計ヒット数",
            hitsPerPlay: "1 回プレイの平均ヒット数",
            maximumCombo: "最大コンボ",
        },
    },
    card: {
        addUser: "ユーザーを追加…",
        userLimit: (limit: number) => `kosu は 1 つのブラウザにユーザーを ${people(limit)}まで登録できます。`,
        localRankings: "ローカルランキング",
        exportData: "自分のデータをエクスポート…",
        importData: "データをインポート…",
    },
    actions: {
        playingAs: (name: string) => `${name} としてプレイ中です。`,
        addTitle: "ユーザーの追加",
        addText:
            "このブラウザのユーザーは全員、ビートマップ、スキン、設定を共有します。スコア、プレイ、プロフィール画像はユーザーごとに分かれます。",
        addConfirm: "追加して切り替え",
        namePlaceholder: "名前",
        added: (name: string) => `${name} を追加し、切り替えました。`,
    },
    userData: {
        shortDate: (epochMs: number) => SHORT_DATE.format(epochMs),
        longDate: (epochMs: number) => LONG_DATE.format(epochMs),
        exportCaption: (selected: number) => `${users(selected)}をエクスポート`,
        continueCaption: (selected: number) => `${users(selected)}で続ける`,
        userLimit: (limit: number, localUsers: number) =>
            `このブラウザに登録できるユーザーは ${people(limit)}までです（現在 ${people(localUsers)}）`,
        results: {
            newUser: "新しいユーザー",
            update: (newScores: number) => `更新 · ${addedScores(newScores)}`,
            renamed: (newScores: number) => `名前変更 · ${addedScores(newScores)}`,
            nameTaken: "名前が重複",
            replaces: (name: string) => `${name} と置き換え`,
        },
        olderBackup: (exportedOn: string, lastPlay: string) =>
            `このバックアップは${exportedOn}のものです。その後もプレイしています（最後のプレイ：${lastPlay}）。`,
        nothingNew: (scoreCount: number, playCount: number) =>
            `このファイルに新しいデータはありません。${scores(scoreCount)}と${plays(playCount)}はすべて登録済みです。`,
        settingsOption: (differing: number) => `設定もインポート · ${counted(differing, "件")}が現在の設定と異なります`,
        settingsImported: (changed: number) =>
            `${settingsCount(changed)}をインポートしました。スコアとプレイはすでに最新でした。`,
        ppLowered: (count: number) =>
            `${scores(count)}が、手元のビートマップでのヒットに見合う以上の pp を記録していたため、その値に下げました。`,
        importedAdded: (name: string) => `${name}（新規）`,
        importedReplaced: (name: string) => `${name}（置き換え）`,
        importedMerged: (name: string, scoresAdded: number, pictures: NewPictures) => {
            const added = addedScores(scoresAdded);
            const newPictures = newPicturesText(pictures);
            if (newPictures === null) return `${name}（${added}）`;
            return scoresAdded > 0 ? `${name}（${added}、${newPictures}）` : `${name}（${newPictures}）`;
        },
        importDone: (parts: readonly string[], settingsChanged: number) => {
            const settings = settingsChanged > 0 ? `${settingsCount(settingsChanged)}を変更しました。` : "";
            return `${users(parts.length)}をインポートしました：${parts.join("、")}。${settings}`;
        },
        switchHint: (summary: string, name: string) => `${summary}クリックで ${name} に切り替えます。`,
        picturesSkipped: (count: number) =>
            `ファイル内の画像 ${counted(count, "枚")}を読み込めなかったため、現在の画像のままにしました。`,
        saved: (fileName: string) => `${fileName} を保存しました。`,
        exportFailed: "エクスポートを保存できませんでした。",
        importCancelled: "インポートをキャンセルしました。何も変更されていません。",
        checkingPp: "pp を確認中…",
        columns: {
            user: "ユーザー",
            userInFile: "ファイル内のユーザー",
            scores: "スコア",
            plays: "プレイ",
            lastPlayed: "最終プレイ",
            result: "結果",
        },
        rows: {
            name: "名前",
            userId: "ユーザー ID",
            pictures: "画像 / バナー",
            scores: "スコア",
            plays: "プレイ",
            playTime: "プレイ時間",
            exported: "エクスポート日",
            backupFrom: "バックアップの日付",
            deleted: "削除されるもの",
            kept: "残るもの",
        },
        headings: {
            thisBrowser: "このブラウザ",
            file: "ファイル",
            now: "現在",
            afterReplace: "置き換え後",
            local: (name: string) => `ローカルの ${name}`,
        },
        pictureState: (avatar: boolean, cover: boolean) => `${avatar ? "あり" : "なし"} / ${cover ? "あり" : "なし"}`,
        newCount: (count: number) => `+${japaneseNumbers.format(count)} 件`,
        exportDialog: {
            title: "ユーザーデータのエクスポート",
            text: "データがこの端末の外に送信されることはありません。ファイルにはユーザーのスコア、プレイ、画像と、このブラウザの設定が入ります（リプレイは含みません）。別のブラウザの kosu で読み込めます。",
        },
        unreadableFile: {
            title: "このファイルはインポートできません",
            text: (problem: string) =>
                `kosu のデータのエクスポートではないか、破損しています：${problem}何も変更されていません。`,
            ok: "OK",
        },
        importDialog: {
            title: "ユーザーデータのインポート",
            text: (exportedOn: string) =>
                `このファイルは${exportedOn}にエクスポートされました。取り込むユーザーを選んでください。判断が必要なユーザーは、このあと 1 人ずつ確認します。`,
        },
        updateCard: {
            title: "プロフィールを更新しますか？",
            text: (name: string, olderBackup: string | null) =>
                `このファイルは ${name} のもので、このプロフィールと同じユーザーです。統合すると、手元にないデータが追加されます。プロフィール画像とバナーはファイルのものに上書きされます。${olderBackup ? `\n\n${olderBackup}` : ""}`,
            merge: "自分のプロフィールに統合",
            replace: "長押しですべて置き換え",
        },
        replaceCard: {
            titleSmaller: "データの少ないバックアップで置き換えますか？",
            titleLoss: "データが失われますが、置き換えますか？",
            text: (name: string, nothingToAdd: boolean) =>
                `置き換えると、${name} にあってこのファイルにないデータは完全に削除されます。統合ならすべて残し、足りないものだけを追加します${nothingToAdd ? "（今回は追加するものはありません）" : ""}。`,
            backupFrom: (exportedOn: string, lastPlay: string | null) =>
                `${exportedOn}${lastPlay === null ? "" : ` · その後もプレイしています（最後のプレイ：${lastPlay}）`}`,
            exportFirst: "先に現在のデータをエクスポート",
            mergeInstead: "代わりに統合（すべて残す）",
            loseScores: (count: number) => `長押しで置き換え（${scores(count)}を失います）`,
            losePlays: (count: number) => `長押しで置き換え（${plays(count)}を失います）`,
        },
        renamedCard: {
            title: (oldName: string, newName: string) => `${oldName} は ${newName} に名前が変わりました`,
            text: "このファイルは同じユーザー（ID が一致）のもので、名前だけが変わっています。統合すると、手元にないデータが追加され、このユーザーのプロフィール画像とバナーが上書きされます。",
            rename: (name: string) => `統合して ${name} に名前を変更`,
        },
        mergeKeep: (name: string) => `統合して ${name} のままにする`,
        nameTakenTitle: (name: string) => `「${name}」はすでに使われています`,
        takenByAnotherText: (localName: string, fileName: string) =>
            `このファイルは ${localName}（同じ ID）ですが、名前が ${fileName} になっており、この名前はこのブラウザの別のユーザーが使っています。データを ${localName} に統合して名前をそのままにするか、キャンセルしてください。`,
        nameTakenCard: {
            text: (name: string) =>
                `このファイルは、このブラウザのユーザーと同じ名前の別のユーザー（ID が異なる）です。ここでは名前の重複はできないため、新しい名前でインポートするか、ローカルの ${name} を完全に置き換えてください。`,
            placeholder: "インポート後の名前",
            taken: (name: string) => `${name} という名前のユーザーがすでに登録されています。`,
            importNew: "新しいユーザーとしてインポート",
            replace: (name: string) => `長押しでローカルの ${name} を置き換え`,
        },
        deleteCard: {
            title: (name: string) => `${name} を削除しますか？`,
            text: "このユーザーと以下のすべてがこのブラウザから完全に削除されます。元に戻せないため、あとで必要になりそうなら先にバックアップをエクスポートしてください。",
            deleted: (name: string, scoreCount: number, playCount: number, playTime: string) =>
                `ユーザー ${name} · ${scores(scoreCount)}とそのリプレイ · ${plays(playCount)}（${playTime}） · プロフィール画像とバナー`,
            kept: (otherNames: readonly string[], moreOthers: number, next: string | null, isCurrent: boolean) => {
                const named = otherNames.join("、");
                const others = moreOthers > 0 ? `${named} ほか ${people(moreOthers)}` : named;
                const kept =
                    next === null
                        ? "ビートマップ、スキン、設定。"
                        : `ほかのユーザー（${others}）、ビートマップ、スキン、設定。`;
                if (!isCurrent) return kept;
                return next === null
                    ? `${kept}削除後は新しい「Guest」が作られます。`
                    : `${kept}削除後は ${next} に切り替わります。`;
            },
            exportFirst: "先にバックアップをエクスポート",
            hold: "長押しで削除",
            done: (name: string) => `${name} を削除しました。`,
        },
    },
    exportFile: {
        sentence: (path: string, problem: string) => (path ? `${path}：${problem}。` : `${problem}。`),
        problems: {
            notJson: "このファイルは JSON ではないため、kosu のユーザーデータのエクスポートではありません",
            tooLarge: "このファイルは kosu のユーザーデータのエクスポートにしては大きすぎます",
            notExport: "kosu のユーザーデータのエクスポートではありません",
            newerVersion: "新しいバージョンの kosu のものです。このページを更新してからもう一度お試しください",
            version: (version: number) => `${version} である必要があります`,
            text: "テキストである必要があります",
            notEmpty: "空にはできません",
            flag: "true か false である必要があります",
            amount: "0 以上の数値である必要があります",
            whole: "整数である必要があります",
            unit: "0 から 1 までの数値である必要があります",
            oneOf: (members: readonly string[]) => `${members.join("、")}のいずれかである必要があります`,
            mods: "MOD のリストである必要があります",
            unknownMod: "不明な MOD です",
            date: "2026-12-22T05:10:00.000Z のような UTC の日時である必要があります",
            future: "未来の日時です",
            picture: "画像の data: URL か null である必要があります",
            object: "オブジェクトである必要があります",
            list: "リストである必要があります",
            unusableName: (reason: string) => `使えない名前です（${reason}）`,
            uuid: "バージョン 4 の UUID である必要があります",
            incompleteScore: "スコアのデータが不完全です",
            incompletePlay: "プレイのデータが不完全です",
            noUsers: "ユーザーが 1 人以上必要です",
            duplicate: "このファイル内で重複しています",
            noOwner: "このファイル内のどのユーザーも指していません",
        },
    },
    checkboxTable: {
        all: "すべて",
        none: "なし",
        selected: (count: number, size: number) => `${size} 件中 ${count} 件を選択`,
    },
    statisticsUpdate: { title: "パフォーマンス" },
} as const satisfies Strings["profile"];
