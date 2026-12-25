import type { Strings } from "@/localisation";

/** The beatmap offset control's caption, which the in-game offset toast repeats. */
const OFFSET_CAPTION = "ビートマップオフセット";

export const player = {
    visualSettings: "視覚設定",
    audioSettings: "オーディオ設定",
    inputSettings: "入力設定",
    storyboard: "ストーリーボード",
    backgroundVideo: "背景動画",
    disableMouseButtons: "マウスボタンを無効化",
    offset: {
        caption: OFFSET_CAPTION,
        tooltip:
            "この難易度のみに適用されます。正の値にすると叩くタイミングが遅くなります（ヒットオブジェクトが遅れて表示されます）。",
        previousPlay: "前回のプレイ：",
        calibrate: "前回のプレイからキャリブレーション",
        onTime: "タイミングぴったり",
        late: (milliseconds: string) => `${milliseconds} ms 遅い`,
        early: (milliseconds: string) => `${milliseconds} ms 早い`,
        adjusted: (offset: string) => `${OFFSET_CAPTION}：${offset}`,
        adjustRefused: "オフセットは最初のヒットオブジェクトの前、休憩中、一時停止中にのみ調整できます",
    },
    loader: {
        source: "ソース",
        mapper: "マッパー",
        audioSyncMigrated: (previousOffset: string, newOffset: string) =>
            `オーディオの同期を修正しました。ほとんどの環境でオフセット 0 ms が合うようになりました。タイミングの感覚が変わらないよう、オーディオオフセットを ${previousOffset} から ${newOffset} に変更しました。叩くタイミングがずれていると感じて変更しただけなら、0 ms に設定してください。`,
        loadFailed: (beatmap: string, reason: string) => `${beatmap} を読み込めませんでした：${reason}`,
        startFailed: (title: string, reason: string) => `${title} を開始できませんでした：${reason}`,
    },
    menu: {
        pausedTitle: "一時停止中",
        pausedDescription: "まさか、あれをするつもりじゃないよね？",
        failedTitle: "失敗",
        failedDescription: "やられちゃったね。もう一回やる？",
        continue: "続ける",
        retry: "リトライ",
        quit: "やめる",
        retryCount: "リトライした回数：",
        songProgress: "曲の進捗度：",
        accuracy: "精度：",
    },
    holdForMenu: "長押しでメニュー",
    skip: "スキップ",
    resumePrompt: "リングのついたカーソルをクリックして再開",
    scoreSaveFailed: "スコアを保存できませんでした。",
    hudVisibility: (mode: string) => `HUD の表示モード：${mode}`,
    gameplayLeaderboard: (enabled: boolean) => `ゲームプレイ中のリーダーボード：${enabled ? "有効" : "無効"}`,
    breakInfo: {
        accuracy: "精度",
        rank: "グレード",
    },
    beatmapInfo: {
        mappedBy: (version: string, creator: string) => `[${version}] 作者 ${creator}`,
        noMods: "MOD なし",
    },
    replay: {
        tag: "リプレイ",
        watching: (player: string, beatmap: string) => `${player} のプレイを再生中：${beatmap}`,
        seekBack: (seconds: number) => `${seconds} 秒戻る`,
        seekForward: (seconds: number) => `${seconds} 秒進む`,
        pauseResume: "一時停止 / 再開",
        pause: "一時停止",
        resume: "再開",
        playback: "再生",
        playbackSpeed: "再生速度",
        visibility: "表示",
        showHud: "HUD を表示",
        showLeaderboard: "リーダーボードを表示",
        cursorTrail: "カーソルの軌跡",
        hide: (keys: string) => `隠す（${keys}）`,
        open: (keys: string) => `リプレイ設定（${keys}）`,
    },
} as const satisfies Strings["player"];
