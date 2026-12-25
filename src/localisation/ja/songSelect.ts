import type { Strings } from "@/localisation";
import type { BeatmapName, DifficultyName, DifficultyStats } from "@/localisation/en/songSelect";
import { counted } from "@/localisation/ja/grammar";

/**
 * Terms follow osu!lazer's Japanese (osu-resources `SongSelect`,
 * `Collections`, `BeatmapLeaderboardWedge`, `Leaderboard`): 並び替え,
 * コレクションを管理, 新しいコレクションを作成, ローカルスコア.
 */
export const songSelect = {
    footer: {
        mods: "MOD",
        random: "ランダム",
        rewind: "巻き戻し",
        options: "オプション",
    },
    options: {
        deleteSet: { first: "削除", second: "このビートマップセット" },
        clearScores: { first: "クリア", second: "ローカルスコア" },
        importFiles: { first: "インポート", second: ".osz ファイル" },
        browseListing: { first: "閲覧", second: "ビートマップ一覧" },
        skinLayout: { first: "スキンレイアウト", second: "HUD を編集" },
    },
    noMatches: {
        title: "一致するビートマップがありません",
        search: "別のキーワードで検索するか、Esc キーで検索をクリアしてください。",
        collection: "このコレクションには一致するものがありません。ビートマップの右クリックメニューから追加できます。",
    },
    emptyLibrary: {
        title: "ライブラリは空です",
        body: "オンラインの一覧からビートマップをダウンロードするか、\n手持ちの .osz ファイルをインポートしてください。",
        browse: "ビートマップを探す",
        importFiles: ".osz をインポート",
        hint: "ヒント：.osz ファイルをこのウィンドウのどこかにドラッグ＆ドロップするとインポートできます。",
    },
    filter: {
        searchPlaceholder: "入力して検索",
        sortBy: "並び替え",
        sorts: {
            title: "タイトル",
            artist: "アーティスト",
            creator: "作者",
            difficulty: "難易度",
            length: "長さ",
            bpm: "BPM",
            dateAdded: "追加日",
            lastPlayed: "最終プレイ日",
        },
        allBeatmaps: "すべてのビートマップ",
        manageCollections: "コレクションを管理…",
        matches: (count: number) => `${counted(count, "件")}が一致`,
        beatmaps: (count: number) => `ビートマップ ${counted(count, "個")}`,
    },
    mappedBy: (creator: string) => `作者 ${creator}`,
    videoBadge: "動画",
    menu: {
        play: "プレイ",
        expand: "展開",
        details: "詳細",
        copyLink: "リンクをコピー",
        collections: "コレクション",
        newCollection: "新しいコレクション…",
        manage: "管理…",
        restoreAllHidden: "非表示をすべて復元",
        deleteSet: "削除…",
        clearAllLocalScores: "すべてのローカルスコアをクリア",
        deleteDifficulty: "難易度を削除…",
    },
    confirm: {
        deleteIt: "はい、削除します",
        keepIt: "いいえ、残します",
        clearThem: "はい、クリアします",
        keepThem: "いいえ、残します",
    },
    deleteScore: {
        title: "このスコアを削除しますか？",
        text: (player: string, accuracy: string, title: string, version: string) =>
            `${player} の ${title} [${version}] での ${accuracy} のプレイを、リプレイとともに削除します。`,
    },
    deleteSet: {
        title: "このビートマップセットを削除しますか？",
        text: (beatmap: BeatmapName) =>
            `${beatmap.artist} - ${beatmap.title} とそのすべての難易度をライブラリから削除します。`,
        deleted: (beatmap: BeatmapName) => `${beatmap.artist} - ${beatmap.title} を削除しました。`,
        failed: "ビートマップセットを削除できませんでした。",
    },
    clearScores: {
        none: (version: string) => `${version} にはローカルスコアがありません。`,
        title: "すべてのローカルスコアをクリアしますか？",
        text: (count: number, beatmap: DifficultyName) =>
            `${beatmap.artist} - ${beatmap.title} [${beatmap.version}] のローカルスコア ${counted(count, "件")}をすべて削除します。`,
        cleared: (count: number, version: string) =>
            `${version} のローカルスコアを ${counted(count, "件")}クリアしました。`,
    },
    deleteDifficulty: {
        title: "この難易度を削除しますか？",
        text: (beatmap: DifficultyName) =>
            `${beatmap.artist} - ${beatmap.title} [${beatmap.version}] をライブラリから削除します。セットのメニューの「非表示をすべて復元」で元に戻せます。`,
        deleted: (beatmap: DifficultyName) =>
            `${beatmap.artist} - ${beatmap.title} から ${beatmap.version} を削除しました。`,
        failed: "難易度を削除できませんでした。",
        restored: (count: number, beatmap: BeatmapName) =>
            `${beatmap.artist} - ${beatmap.title} の難易度を ${counted(count, "個")}復元しました。`,
    },
    copyLink: {
        copied: "リンクをクリップボードにコピーしました。",
        failed: "リンクをコピーできませんでした。",
    },
    exportReplay: {
        failed: (reason: string) => `リプレイをエクスポートできませんでした：${reason}`,
        noReplay: "このスコアにはリプレイがありません",
    },
    leaderboard: {
        tab: "ローカルランキング",
        emptyTitle: "まだスコアがありません",
        emptyBody: "この難易度をプレイして最初のスコアを記録しましょう！",
        count: (count: number) => counted(count, "件"),
        failed: "失敗",
        watchReplay: "リプレイを見る",
        useTheseMods: "この MOD を使用",
        exportReplay: "リプレイをエクスポート（.osr）",
        delete: "削除",
    },
    collections: {
        title: "コレクションを管理",
        empty: "コレクションはまだありません。下に名前を入力して作成してください。",
        newPlaceholder: "新しいコレクションを作成",
        items: (count: number) => counted(count, "件"),
        deleteTitle: "このコレクションを削除しますか？",
        deleteText: (name: string, count: number) => `「${name}」（ビートマップ ${counted(count, "個")}）`,
        added: (what: string, collection: string) => `${what} を「${collection}」に追加しました。`,
    },
    details: {
        mappedBy: "マッパー",
        source: "ソース",
        tags: "タグ",
        added: "追加日",
        lastPlayed: "最終プレイ日",
        size: "サイズ",
        deleted: "削除済み",
        deletedCount: (count: number) => `難易度 ${counted(count, "個")}（復元可能）`,
        stats: (stats: DifficultyStats) =>
            `${stats.length} · ${stats.bpm} BPM · CS ${stats.cs} AR ${stats.ar} OD ${stats.od} HP ${stats.hp} · オブジェクト ${counted(stats.objects, "個")}`,
    },
} as const satisfies Strings["songSelect"];
