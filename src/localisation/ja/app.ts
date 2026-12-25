import type { PictureKind } from "@/app/Profile";
import type { Strings } from "@/localisation";
import { counted } from "@/localisation/ja/grammar";

export const app = {
    canvasLabel: "kosu ゲーム",
    bootFailed: (detail: string) =>
        `kosu を起動できませんでした：お使いのブラウザまたはデバイスは WebGL にも WebGPU にも対応していません。（${detail}）`,
    back: "戻る",
    toolbar: {
        settings: "設定",
        home: "ホーム",
        beatmapListing: "ビートマップ一覧",
        nowPlaying: "再生中",
        notifications: "通知",
        user: "プロフィールとユーザー",
        running: (time: string) => `稼働時間 ${time}`,
    },
    volume: {
        effects: "効果音",
        master: "全体",
        music: "音楽",
        toggleMute: "ミュートの切り替え",
    },
    nowPlaying: {
        previous: "前の曲",
        next: "次の曲",
        nothingToPlay: "再生できる曲がありません",
        nothingToPlayHint: "ビートマップをインポートまたはダウンロードしてください",
    },
    notifications: {
        title: "通知",
        runningTasks: "実行中のタスク",
        cancelAll: "すべてキャンセル",
        clearAll: "すべて消去",
        empty: "通知はありません",
        cancel: "キャンセル",
    },
    dialog: {
        cancel: "キャンセル",
    },
    time: {
        now: "今",
        justNow: "たった今",
        ago: (age: string) => `${age}前`,
        minutes: (count: number) => `${count} 分`,
        hours: (count: number) => `${count} 時間`,
        days: (count: number) => `${count} 日`,
        months: (count: number) => `${count} か月`,
        years: (count: number) => `${count} 年`,
    },
    notices: {
        webGpuFallback: "このブラウザでは WebGPU が使えないため、WebGL を使用しています。",
        updatedInAnotherTab: "別のタブで kosu が更新されました。保存を続けるには、このページを再読み込みしてください。",
        storageTemporary:
            "このブラウザでは kosu のデータを保存できないため、変更はこのタブを閉じるまでしか残りません。",
        loadingGame: "ゲームを読み込んでいます…",
        partFailedToLoad: "kosu の一部を読み込めませんでした。接続を確認して、もう一度お試しください。",
        skinEditorUnavailable: "スキンエディターはメニューと曲選択から開けます。ゲームプレイ中は開けません。",
        replayUnreadable: "このスコアのリプレイを読み込めませんでした。",
        noReplay: "このスコアにはリプレイがありません。",
        fullscreenUnavailable: "フルスクリーンは使用できません。",
        screenshotSaved: "スクリーンショットを保存しました。",
        screenshotFailed: "スクリーンショットを撮影できませんでした。",
        pictureUnreadable: (kind: PictureKind, otherUser: string | null) =>
            `${otherUser === null ? "あなたの" : `${otherUser} の`}${kind === "avatar" ? "プロフィール画像" : "バナー"}を読み込めませんでした。「プロフィールを編集」からもう一度アップロードしてください。`,
    },
    audio: {
        clockGlitch: (details: string) =>
            `オーディオクロックの異常を検出しました（${details}）。ゲームの動作がおかしい場合は報告してください。`,
        pitchFallback: "このブラウザではピッチを保ったまま速度を変えられないため、DT/HT では音の高さが変わります。",
    },
    import: {
        nothingToImport: ".osz ビートマップか .osk スキンをドロップしてインポートしてください。",
        importing: (count: number) => `ビートマップ ${counted(count, "個")}をインポートしています…`,
        importedSet: (artist: string, title: string) => `${artist} - ${title} をインポートしました`,
        importedSets: (count: number) => `ビートマップ ${counted(count, "個")}をインポートしました`,
        failed: "インポートに失敗しました。",
        fileFailed: (fileName: string, reason: string) => `${fileName}：${reason}`,
        notOsz: ".osz ファイルではありません",
        problems: {
            notArchive: "有効な .osz アーカイブではありません",
            noOsuFiles: "アーカイブに .osu ファイルがありません",
            noStandardDifficulties: "osu!standard の難易度がありません",
            filesMissing:
                "ビートマップのファイルが見つかりません。もう一度インポートするか、ダウンロードし直してください",
        },
    },
    download: {
        title: "ダウンロード中",
        failed: (title: string, error: string | null) =>
            `ダウンロードに失敗しました：${title}${error ? `（${error}）` : ""}`,
        cancelled: (title: string) => `キャンセルしました：${title}`,
        importing: (title: string) => `${title} をインポートしています…`,
        downloaded: (artist: string, title: string) => `${artist} - ${title} をダウンロードしました`,
        importFailed: (title: string) => `インポートに失敗しました：${title}`,
    },
} as const satisfies Strings["app"];
