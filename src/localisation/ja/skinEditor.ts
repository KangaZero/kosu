import type { Strings } from "@/localisation";
import type { SkinEditorHintKeys } from "@/localisation/en/skinEditor";
import { counted, IDEOGRAPHIC_SPACE } from "@/localisation/ja/grammar";

/** The counter for skins (and files): 件. */
const SKIN_COUNTER = "件";

export const skinEditor = {
    title: "スキンレイアウトエディター",
    loadingPreview: "プレビューを読み込み中…",
    defaultSkinName: "kosu（デフォルトスキン）",
    subtitle: (skinName: string, builtIn: boolean, unsaved: boolean) =>
        `${skinName} · ${builtIn ? "組み込みレイアウト" : "カスタムレイアウト"}${unsaved ? " · 未保存の変更あり" : ""}`,
    hint: (keys: SkinEditorHintKeys) =>
        `ドラッグで移動（${keys.noSnap}：スナップなし） · 角をドラッグで拡大縮小 · 矢印キーで微調整 · ${keys.remove} で削除 · ${keys.undo} / ${keys.redo} · ${keys.save} で保存 · ${keys.toggle} または ${keys.back} で閉じる`,
    toolbar: {
        undo: (keys: string) => `元に戻す（${keys}）`,
        redo: (keys: string) => `やり直し（${keys}）`,
        reset: "初期値に戻す",
        resetTooltip: "スキンの組み込みレイアウトに戻します（保存すると確定します）",
        revert: "変更を破棄",
        revertTooltip: "最後に保存してからの変更をすべて取り消します",
        save: "保存",
        saveTooltip: (keys: string) => `このレイアウトをスキンに保存します（${keys}）`,
        close: "閉じる",
    },
    saved: {
        builtIn: (skinName: string) => `${skinName} は組み込みの HUD レイアウトに戻りました。`,
        custom: (skinName: string) => `${skinName} の HUD レイアウトを保存しました。`,
    },
    unsavedDialog: {
        title: "レイアウトの変更を保存しますか？",
        text: (skinName: string) => `${skinName} の HUD レイアウトに未保存の変更があります。`,
        confirm: "保存して閉じる",
        cancel: "変更を破棄",
    },
    list: {
        components: "コンポーネント",
        addComponent: "コンポーネントを追加",
        empty: "コンポーネントがありません。下から追加してください。",
        numbered: (name: string, number: string) => `${name}（${number}）`,
        hiddenBySettings: "HUD の設定で非表示になっています（設定 → ゲームプレイ → HUD）",
        hide: "非表示",
        show: "表示",
        remove: "削除",
    },
    properties: {
        selectedComponent: "選択中のコンポーネント",
        help: "プレビュー（またはリスト）のコンポーネントをクリックして選択します。\n\nドラッグで移動します。画面の端と中央にスナップします（Shift を押しながらドラッグすると自由に移動できます）。角をドラッグすると大きさを変更できます。\n\nレイアウトはスキンごとに保存されます。「初期値に戻す」でスキンの組み込みレイアウトに戻ります。",
        hiddenBySettings: "HUD の設定で非表示になっています（設定 → ゲームプレイ → HUD）。",
        anchor: "アンカー",
        origin: "原点",
        closest: "最寄り",
        scale: "大きさ",
        rotation: "回転",
        visible: "表示",
        bringToFront: "最前面に配置",
        sendToBack: "最背面に配置",
        removeComponent: "コンポーネントを削除",
    },
    anchors: {
        TopLeft: "左上",
        TopCentre: "上中央",
        TopRight: "右上",
        CentreLeft: "左中央",
        Centre: "中央",
        CentreRight: "右中央",
        BottomLeft: "左下",
        BottomCentre: "下中央",
        BottomRight: "右下",
    },
    components: {
        score: { name: "スコア", description: "スコア（スキンのスコアフォント）。" },
        accuracy: { name: "精度", description: "ここまでの精度（スキンのスコアフォント）。" },
        combo: { name: "コンボカウンター", description: "現在のコンボ（スキンのコンボフォント）。" },
        health: { name: "HP バー", description: "スキンの HP バー（scorebar）。" },
        songProgress: {
            name: "曲の進行バー",
            description: "画面幅いっぱいの経過時間 / 残り時間と、難易度グラフ。",
        },
        legacySongProgress: { name: "曲の進行円グラフ", description: "osu!stable の進行円グラフ。" },
        hitErrorMeter: {
            name: "ヒットエラーメーター",
            description: "kosu のヒットエラーメーター。判定幅と、ヒットごとの目盛り。",
        },
        legacyHitErrorMeter: { name: "ヒットエラーバー（stable）", description: "osu!stable のヒットエラーバー。" },
        keyCounter: { name: "キーオーバーレイ", description: "キーとマウスボタンの入力。" },
        leaderboard: {
            name: "ゲームプレイ中のリーダーボード",
            description: "この難易度でのローカルスコアをリアルタイムで表示。",
        },
        beatmapInfo: {
            name: "ビートマップ情報",
            description: "アーティスト、タイトル、難易度、マッパー、スターレーティング、MOD。",
        },
        unstableRate: {
            name: "不安定レート（UR）",
            description: "ヒットタイミングのばらつき。ヒットエラーの標準偏差の 10 倍（低いほど良い）。",
        },
        performancePoints: {
            name: "パフォーマンスポイント（pp）",
            description:
                "ここまでのプレイに対する pp の推定値をリアルタイムで表示（osu!standard の計算式、kosu 独自の難易度計算）。",
        },
        judgementCounter: { name: "判定カウンター", description: "ここまでの 300、100、50、ミスの数。" },
        modDisplay: {
            name: "MOD 表示",
            description: "プレイ中の MOD。スキンに selection-mod アイコンがあればそれを、なければ kosu の MOD バッジ。",
        },
    },
    sampleBeatmap: { title: "サンプルビートマップ", version: "プレビュー" },
    samplePlayer: (letter: string) => `プレイヤー ${letter}`,
    imports: {
        importing: (count: number) => `スキン ${counted(count, SKIN_COUNTER)}をインポート中…`,
        importedSome: (imported: number, total: number) =>
            `${counted(total, SKIN_COUNTER)}中 ${counted(imported, SKIN_COUNTER)}のスキンをインポートしました。クリックで表示します。`,
        importedMany: (count: number) =>
            `${counted(count, SKIN_COUNTER)}のスキンをインポートしました！${IDEOGRAPHIC_SPACE}クリックで表示します。`,
        importedOne: (skinName: string) =>
            `「${skinName}」をインポートしました！${IDEOGRAPHIC_SPACE}クリックで表示します。`,
        failed: "スキンのインポートに失敗しました。",
        fileFailed: (fileName: string, reason: string) => `${fileName}：${reason}`,
        loadFailed: (skinName: string) => `スキン「${skinName}」を読み込めなかったため、デフォルトスキンを使用します。`,
        problems: {
            invalidArchive: "有効なスキンアーカイブではありません",
            beatmapNotSkin: "スキンではなくビートマップです",
            noSkinIni: "アーカイブに skin.ini がありません",
            emptyArchive: "スキンアーカイブが空です",
            filesMissing: "スキンのファイルが見つかりません",
        },
    },
} as const satisfies Strings["skinEditor"];
