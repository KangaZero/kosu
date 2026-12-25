import type { Action } from "@/input/bindings";
import type { Strings } from "@/localisation";

type Keys = (action: Action) => string;

export const menu = {
    intro: {
        tapToStart: "タップしてスタート",
        clickToStart: "画面をクリックしてスタート",
        welcome: "ようこそ",
        farewell: "またね！",
        disclaimer:
            "kosu はブラウザだけで動く、非公式のオープンソース osu!standard クライアントです。\nosu! は ppy Pty Ltd の商標です。ビートマップはコミュニティのミラーから提供されています。",
        tip: (tip: string) => `ヒント：${tip}`,
        tips: {
            settings: (keys: Keys) => `どの画面でも ${keys("toggleSettings")} を押すと設定を開けます。`,
            beatmapListing: (keys: Keys) =>
                `${keys("toggleBeatmapListing")} を押すとビートマップを探してダウンロードできます。`,
            dragAndDrop: () => ".osz ファイルをどこにでもドラッグ＆ドロップするとインポートできます。",
            mods: (keys: Keys) =>
                `曲選択で ${keys("toggleMods")} を押すと MOD を選べます。${keys("random")} でランダムなビートマップを選びます。`,
            volume: () => "Alt + マウスホイールで、どこからでも音量を調整できます。",
            quickRetry: (keys: Keys) => `ゲームプレイ中に ${keys("quickRetry")} を長押しするとすぐにリトライできます。`,
            renderer: () => "「設定 → グラフィック」で WebGPU レンダラーを試してみましょう。",
            skip: (keys: Keys) => `ゲームプレイ中は ${keys("skip")} で長いイントロをスキップできます。`,
            search: () => "曲選択でそのまま文字を入力すると、ビートマップを検索できます。",
        },
    },
    buttons: {
        solo: "ソロ",
        import: "インポート",
        play: "遊ぶ",
        browse: "ブラウズ",
        exit: "終了",
        settings: "設定",
        back: "戻る",
    },
} as const satisfies Strings["menu"];
