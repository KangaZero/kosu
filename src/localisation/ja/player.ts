import type { Strings } from "@/localisation";

export const player = {
    visualSettings: "視覚設定",
    audioSettings: "オーディオ設定",
    inputSettings: "入力設定",
    storyboard: "ストーリーボード",
    backgroundVideo: "背景動画",
    disableMouseButtons: "マウスボタンを無効化",
    offset: {
        caption: "ビートマップオフセット",
        tooltip:
            "この難易度のみに適用されます。正の値にすると叩くタイミングが遅くなります（ヒットオブジェクトが遅れて表示されます）。",
        previousPlay: "前回のプレイ：",
        calibrate: "前回のプレイからキャリブレーション",
        onTime: "タイミングぴったり",
        late: (milliseconds: string) => `${milliseconds} ms 遅い`,
        early: (milliseconds: string) => `${milliseconds} ms 早い`,
    },
    replay: {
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
