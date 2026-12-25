import type { Strings } from "@/localisation";

/** "2026/03/05 09:04": Japanese writes dates year first, every field zero-padded, 24-hour, in the browser's time zone. */
const japaneseDateTime = new Intl.DateTimeFormat("ja", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
});

export const results = {
    retry: "リトライ",
    watchReplay: "リプレイを見る",
    unknownMapper: "不明",
    dateTime: (timestamp: number) => japaneseDateTime.format(timestamp),
    panel: {
        mappedBy: (creator: string) => `作者 ${creator}`,
        playedBy: (player: string) => `プレイヤー ${player}`,
        failed: "失敗",
        accuracy: "精度",
        maxCombo: "最大コンボ",
        perfect: "パーフェクト",
        sliderTicks: "スライダーティック",
        sliderEnds: "スライダーの終点",
        unstableRate: "不安定レート（UR）",
    },
    statistics: {
        hitTiming: "ヒットタイミングの分布",
        averageError: (signedMs: string, tendency: string) => `平均 ${signedMs} ms（${tendency}）`,
        noTimedHits: "タイミングを測れるヒットなし",
        onTime: "ぴったり",
        early: "早い",
        late: "遅い",
        earlyLateCounts: (early: number, late: number) => `早い ${early} 回 · 遅い ${late} 回`,
        health: "HP",
        length: "長さ",
        mapCombo: "総コンボ数",
        hits: "ヒット数",
    },
    legacy: {
        beatmapBy: (creator: string) => `ビートマップ作者：${creator}`,
        playedBy: (player: string, date: string) => `${player} が ${date} にプレイしました。`,
    },
} as const satisfies Strings["results"];
