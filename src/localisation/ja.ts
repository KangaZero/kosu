import type { Strings } from "@/localisation";

/**
 * Japanese. Drafted by Claude, not yet reviewed by a Japanese speaker;
 * osu! terms lazer keeps in English in its Japanese UI (HUD, kosu) stay so.
 */
export const japanese = {
    settings: {
        header: {
            title: "設定",
            subtitle: "kosu の動作を変更します",
            searchPlaceholder: "入力して検索",
            noMatches: "一致する設定がありません",
        },
        language: {
            title: "言語",
            caption: "言語",
            reloadNotice: "再読み込みすると言語が切り替わります。",
            reload: "再読み込み",
        },
        sections: {
            general: { title: "一般", about: "kosu について", shortcuts: "ショートカット" },
            graphics: { title: "グラフィック", renderer: "レンダラー", layout: "レイアウト" },
            gameplay: {
                title: "ゲームプレイ",
                background: "背景",
                hitObjects: "ヒットオブジェクト",
                hud: "HUD",
                general: "一般",
            },
            audio: { title: "オーディオ", volume: "音量", offset: "オフセット", sounds: "サウンド" },
            input: { title: "入力", keyboard: "キーボード", mouse: "マウス" },
            skin: {
                title: "スキン",
                currentSkin: "現在のスキン",
                results: "リザルト",
                menus: "メニュー",
                beatmap: "ビートマップ",
                cursor: "カーソル",
                kosuSkin: "kosu スキン",
            },
            online: { title: "オンライン", beatmapMirrors: "ビートマップミラー", profile: "プロフィール" },
            maintenance: { title: "メンテナンス", beatmaps: "ビートマップ", scores: "スコア", settings: "設定" },
        },
    },
} as const satisfies Strings;
