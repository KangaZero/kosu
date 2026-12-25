import type { Strings } from "@/localisation";
import { japaneseList } from "@/localisation/ja/grammar";

/**
 * lazer's Japanese where it has one (osu-resources `ModSelectOverlay`:
 * スコア倍率, カスタマイズ, カスタマイズ可能なMODが選択されていません).
 * lazer leaves mod descriptions and setting captions untranslated, so
 * these are kosu's own; mod names stay English, as in lazer.
 */
export const mods = {
    descriptions: {
        EZ: "サークルが大きくなり、HP の減少が緩やかになり、求められる精度も下がります。さらに追加ライフ付き！",
        NF: "何があっても失敗しません。",
        HT: "のんびり…",
        DC: "うぉぉぉぉ…",
        HR: "すべてが少し難しくなります…",
        SD: "ミスしたら失敗。",
        PF: "SS 以外は失敗。",
        DT: "ビューーーン…",
        NC: "うぐぅぅぅぅ…",
        HD: "アプローチサークルが表示されず、サークルとスライダーが消えていく中でプレイします。",
        FL: "視界が制限されます。",
        DA: "ビートマップの難易度設定を上書きします。",
        RX: "クリックは不要です。クリックやタップをする指を休ませましょう。",
        AP: "カーソルが自動で動きます。リズムに合わせるだけです。",
        SO: "スピナーが自動でクリアされます。",
        AT: "曲全体を通した完璧な自動プレイを観戦します。",
    },
    settings: {
        speedIncrease: { caption: "速度の上昇", description: "実際に適用する上昇量" },
        speedDecrease: { caption: "速度の低下", description: "実際に適用する低下量" },
        adjustPitch: { caption: "ピッチの調整", description: "速度に合わせてピッチを変えるかどうか" },
        restart: { caption: "失敗時にリトライ", description: "失敗すると自動でリトライします。" },
        retries: { caption: "追加ライフ", description: "追加ライフの数" },
        onlyFadeApproachCircles: {
            caption: "アプローチサークルのみフェード",
            description: "有効にすると、オブジェクト本体はフェードしません。",
        },
        cs: { caption: "サークルサイズ", description: "ビートマップの CS を上書きします。" },
        hp: { caption: "HP 減少", description: "ビートマップの HP を上書きします。" },
        od: { caption: "精度", description: "ビートマップの OD を上書きします。" },
        ar: { caption: "アプローチレート", description: "ビートマップの AR を上書きします。" },
        extendedLimits: { caption: "範囲の拡張", description: "常識的な範囲を超えて難易度を調整します。" },
        sizeMultiplier: {
            caption: "フラッシュライトのサイズ",
            description: "デフォルトのフラッシュライトのサイズに掛ける倍率です。",
        },
        comboBasedSize: {
            caption: "コンボに応じてサイズを変更",
            description: "コンボが増えるほどフラッシュライトが小さくなります。",
        },
        followDelay: { caption: "追従の遅延", description: "フラッシュライトがカーソルに追いつくまでのミリ秒数" },
    },
    toggle: { on: "オン", off: "オフ" },
    select: {
        title: "MOD の選択",
        description:
            "MOD はゲームプレイをさまざまな形で楽しむためのものです。獲得できるスコアに影響するものもあれば、純粋に楽しむためのものもあります。",
        deselectAll: "すべての選択を解除",
        scoreMultiplier: "スコア倍率",
        incompatible: (description: string, names: readonly string[]) =>
            `${description}\n${japaneseList.format(names)} とは併用できません`,
    },
    categories: {
        reduction: "難易度低下",
        increase: "難易度上昇",
        conversion: "変換",
        automation: "自動化",
    },
    customisation: {
        title: "カスタマイズ",
        disabled: "カスタマイズできる MOD が選択されていません。",
    },
} as const satisfies Strings["mods"];
