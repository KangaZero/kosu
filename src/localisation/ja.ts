import type { Strings } from "@/localisation";
import type { RendererStatus } from "@/localisation/en";

/** The full-width space Japanese puts after a ？ or ！ that ends a sentence mid-text (U+3000). */
const IDEOGRAPHIC_SPACE = "\u3000";

const japaneseNumbers = new Intl.NumberFormat("ja");
/** "A、B、C": Japanese joins a list with the ideographic comma (CLDR `conjunction`). */
const japaneseList = new Intl.ListFormat("ja", { type: "conjunction" });

/** Japanese has no plural forms: a count takes a counter word instead ("3 件"). */
function counted(count: number, counter: string): string {
    return `${japaneseNumbers.format(count)} ${counter}`;
}

/**
 * Japanese. Drafted by Claude, not yet reviewed by a native speaker. osu!
 * terms follow osu!lazer's Japanese UI (ppy/osu-resources, crowdin): game
 * words it writes in katakana are katakana here, and names it keeps in
 * English (HUD, pp, MOD, kosu, osu!stable) stay so.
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
            general: { title: "全般", about: "kosu について", shortcuts: "ショートカット" },
            graphics: { title: "グラフィック", renderer: "レンダラー", layout: "レイアウト" },
            gameplay: {
                title: "ゲームプレイ",
                background: "背景",
                hitObjects: "ヒットオブジェクト",
                hud: "HUD",
                general: "全般",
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
        general: {
            buildInfo: (build: string, renderer: string) => `kosu · ビルド ${build} · ${renderer} で描画中`,
            about: "ブラウザだけで動く、非公式のオープンソース osu!std クライアントです。",
            viewSource: "GitHub でソースを見る",
            credits:
                "osu! は ppy Pty Ltd の商標です。ビートマップはコミュニティのミラー（SayoBot、Mino、NeriNyan）から取得しています。使用ライブラリ：PixiJS（MIT）、Exo 2（OFL）、Font Awesome Free（CC BY 4.0 / OFL）、Signalsmith Stretch（MIT）。",
            shortcuts: {
                settings: "設定",
                beatmapListing: "ビートマップ一覧",
                notifications: "通知",
                nowPlaying: "再生中の曲",
                modsRandom: "MOD / ランダム（曲選択）",
                wheel: "ホイール",
                volume: "音量",
                fps: "FPS カウンター",
                fullscreen: "フルスクリーン",
                screenshot: "スクリーンショット",
            },
        },
        graphics: {
            renderer: {
                caption: "レンダラー",
                auto: "自動（WebGPU、使えなければ WebGL）",
                description: "再起動が必要です。",
            },
            status: ({ renderer, fellBack, lowLatency }: RendererStatus) => {
                const latency = lowLatency === "on" ? "（低遅延モード）" : "";
                const fallback = fellBack ? "WebGPU を指定しましたが、この環境では使えません。" : "";
                const unsupported =
                    lowLatency === "unsupported" ? "このブラウザは低遅延モードに対応していません。" : "";
                return `現在 ${renderer} で描画しています${latency}。${fallback}${unsupported}`;
            },
            restartNotice: "一部のグラフィック設定は再起動後に反映されます。",
            restartNow: "今すぐ再起動",
            frameLimiter: {
                caption: "フレームレート制限",
                description:
                    "ブラウザはディスプレイのリフレッシュごとに 1 フレームしか表示しないため、リフレッシュレートを超える制限は、ブラウザが対応していれば低遅延モード（ゲームプレイ中）でのみ有効です。完全に無制限にするには、Chrome か Edge を終了して --disable-frame-rate-limit --disable-gpu-vsync を付けて起動し、「VSync」か「無制限」を選んでください（ティアリングが発生し、消費電力も増えます）。",
                vsync: "VSync",
                refreshMultiple: (factor: number) => `リフレッシュレートの ${factor} 倍`,
                unlimited: "無制限",
                fixed: (fps: number) => `${fps} fps`,
            },
            lowLatency: {
                caption: "低遅延モード",
                description:
                    "ブラウザのコンポジターを通さず画面に直接描画します。入力遅延が 1 フレーム減ることがあり、フレームレート制限がリフレッシュレートを超えられるようになります。ティアリングが出ることがあります。対応は Windows、ChromeOS、Android の Chrome と Edge のみで、ほかのブラウザでは無視されます。WebGL を使います。再起動が必要です。",
            },
            uncappedInMenus: {
                caption: "メニューでフレームレートを制限しない",
                description:
                    "オフにすると、フレームレート制限がリフレッシュレートを超えるのはゲームプレイ中だけになり、メニューでの消費電力を抑えます。",
            },
            showFps: "FPS カウンターを表示",
            antialias: {
                caption: "アンチエイリアス（MSAA）",
                description: "図形の縁を滑らかにします。再起動が必要です。",
            },
            resolution: {
                caption: "描画解像度",
                description: "低くすると、性能の低い端末で動作が軽くなります。",
            },
            uiScale: "UI の表示倍率",
            parallax: "背景のパララックス",
            animatedTabIcon: {
                caption: "タブアイコンのアニメーション",
                description:
                    "音楽の再生中、ブラウザのタブのアイコンが小節ごとに脈打ちます。ゲームプレイ中、ミュート中、「モーションを減らす」がオンのときは止まります。",
            },
            reduceMotion: {
                caption: "モーションを減らす",
                options: { auto: "システム設定に従う", on: "オン", off: "オフ" },
                description:
                    "メニューの動く装飾（漂う三角形、ロゴのビートに合わせた脈動と跳ね、背景のパララックス）を止めます。ゲームプレイのアニメーションは変わりません。",
            },
        },
        gameplay: {
            snakingIn: "伸びるスライダー",
            snakingOut: "縮むスライダー",
            instafadeCircles: {
                caption: "ヒットサークルを即座に消す",
                description:
                    "ヒットサークルとスライダーの始点・折り返し・終点のサークルが、拡大してフェードせず、叩いた瞬間に消えます（instafade）。判定とヒット時のライティングは、ここでオフにしない限り表示されます。",
            },
            instafadeSliders: {
                caption: "スライダーを即座に消す",
                description: "スライダー全体が、フェードアウトせず終わった瞬間に消えます。",
            },
            hitLighting: "ヒット時のライティング効果",
            hideNumbers: "コンボ数字を隠す",
            hideGreat: "「Great」判定を隠す",
            hideFollowPoints: "フォローポイントを隠す",
            comboBursts: {
                caption: "コンボバースト",
                description:
                    "osu!stable の、コンボの節目に出る画像とサウンド（30、60、100、以降 50 コンボごと）。スキンかビートマップに含まれている場合に表示されます。",
            },
            kiaiFlash: {
                caption: "キアイ中にヒットオブジェクトを光らせる",
                description:
                    "kosu のデフォルトスキンで、キアイ区間の拍ごとに lazer のデフォルトスキンと同じくサークルが光ります。インポートした osu! スキンは常に osu!stable と同じく光ります。",
            },
            hudVisibility: {
                caption: "HUD の表示モード",
                options: { always: "常に", hideDuringGameplay: "ゲームプレイ中は隠す", never: "非表示" },
                description:
                    "「ゲームプレイ中は隠す」でも、休憩中と一時停止中は表示されます。ゲーム中は Shift+Tab でモードを切り替え、Ctrl を押している間だけ表示できます。",
            },
            hudScale: "HUD の表示倍率",
            skinEditor: {
                caption: "スキンレイアウトエディターを開く",
                description: (keys: string) =>
                    `HUD のコンポーネント（ビートマップ情報、UR、リアルタイム pp など）の移動、拡大縮小、非表示、追加ができます。スキンごとに保存されます。メニューでは ${keys} で開けます。`,
            },
            hudScore: "スコア",
            hudAccuracy: "精度",
            hudCombo: "コンボカウンター",
            hudHealthBar: "HP バー",
            hudHealthWhenCantFail: "失敗できない場合でも HP バーを表示",
            progressBar: "曲の進行バー",
            progressGraph: "進行バーに難易度グラフを表示",
            gameplayLeaderboard: {
                caption: "ゲームプレイ中のリーダーボードを常に表示",
                description:
                    "このビートマップのローカルスコアと比べた自分のスコアを左側に表示します。ゲーム中は Tab で切り替えます。",
            },
            hitErrorMeter: "ヒットエラーメーター",
            keyOverlay: "キーオーバーレイ",
            keyOverlayStyle: {
                caption: "キーオーバーレイの形式",
                options: {
                    lazer: "lazer（2 キー、キーボードとマウスをまとめる）",
                    stable: "stable（K1 K2 M1 M2）",
                },
            },
            breakOverlay: "休憩オーバーレイ",
            mechanics: {
                caption: "ゲームプレイの仕様",
                description:
                    "ノートロック、スライダー、スピナー、HP のルールです。lazer：後のノートは前のノートの時刻までだけロックされ、遅れて叩いたスライダーの始点も通過したティックを保ち、スライダーの終点を逃しても HP は減りません。stable：従来のノートロック、旧来のスライダー終点、stable のスピナーと HP のルールです。次のプレイから反映されます。",
            },
            fullscreenOnPlay: "プレイ中はフルスクリーン",
            holdToConfirm: {
                caption: "長押し確定までの時間",
                description: "一時停止ボタンやクイックリトライキーが反応するまでに長押しする時間です。",
            },
        },
        audio: {
            master: "全体の音量",
            music: "音楽",
            effects: "効果音",
            offsetDescription:
                "正の値にすると叩くタイミングが遅くなります（ヒットオブジェクトが遅れて表示されます）。ほとんどの環境では 0 ms で合います。どのビートマップも早く感じるなら上げ、遅く感じるなら下げてください。音楽側の音（スライダーのティックと終点）は音楽に合わせたままです。",
            uiSounds: "インターフェースのサウンド",
            menuMusic: "メニューの音楽",
            beatmapHitsounds: "ビートマップのヒットサウンド",
        },
        input: {
            sensitivity: {
                caption: "カーソルの感度",
                description:
                    "「高精度マウス」がオンのとき、メニューを含むすべての画面で有効です（ブラウザはポインターを保持している間しかカーソルの移動量を変えられないため）。「ローインプット」がオンなら、1x でマウス加速オフのシステムカーソルと同じ速さで動きます（osu! のローインプットと同じ）。オフなら、システムの速度と加速にこの倍率を掛けます。",
            },
            rawInput: {
                caption: "ローインプット",
                description:
                    "osu! と同じく、OS のマウス加速を無視します。速く振っても遅く動かしても同じ距離だけ動くので、加速が強い macOS の既定設定では、感度を上げるまでカーソルが遅く感じることがあります。オフにすると、システムの加速を（感度を掛けて）使います。",
            },
            leftButton: "左ボタン",
            rightButton: "右ボタン",
            smoke: "スモーク",
            highPrecision: {
                caption: "高精度マウス",
                description:
                    "ポインターを固定して「カーソルの感度」（と「ローインプット」）を有効にします。次のクリックで（メニューでも）ポインターを固定し、ゲーム独自のカーソルを描画します。Esc で解除され（ゲームプレイは一時停止します）、クリックで再び固定します。タブレットとタッチは絶対位置のままです。",
                tooltip:
                    "lazer の相対マウスモードと同じく、ブラウザのポインターロックを使います。フルスクリーンでは Esc 長押しで抜けます。",
            },
            confineMouse: {
                caption: "カーソルをウィンドウに収める",
                options: { never: "常に無効", duringGameplay: "ゲームプレイ中にのみ有効", always: "常に有効" },
                description:
                    "カーソルをゲーム内に収めます（ポインターロック）。動きはシステムカーソルとまったく同じです。「高精度マウス」がオンなら常に収めます。",
            },
            mouseButtons: {
                caption: "ゲームプレイ中のマウスボタン",
                description: "オフにすると、キーボードでしか叩けなくなります。",
            },
            wheelVolume: "ゲームプレイ中にマウスホイールで音量を変える",
        },
        bindings: {
            sections: {
                global: "全体",
                audio: "オーディオ",
                songSelect: "曲選択",
                inGame: "ゲーム中",
                replay: "リプレイ",
            },
            sectionTitle: (section: string) => `${section}のキー割り当て`,
            resetAll: "すべてのキー割り当てをリセット",
            resetDone: "キー割り当てを初期値に戻しました。",
            slotTooltip: "クリックで変更、右クリックで解除",
            pressKey: "キーを押してください…",
            unbound: (binding: string, actions: readonly string[]) =>
                `${japaneseList.format(actions.map((action) => `「${action}」`))}から ${binding} の割り当てを解除しました。`,
        },
        online: {
            browseWith: "ビートマップの検索に使うサービス",
            downloadWith: "ビートマップのダウンロードに使うサービス",
            coversNote: "カバー画像と音声プレビューは常に SayoBot から取得します。",
            editProfile: "プロフィールを編集",
        },
        skin: {
            randomSkin: "<ランダムなスキン>",
            defaultSkin: "kosu（デフォルト）",
            current: {
                caption: "現在のスキン",
                description:
                    "メニューとカーソルはすぐに切り替わります。プレイ中のスキンは、そのプレイが終わるまで変わりません。",
            },
            loading: (name: string) => `${name} を読み込み中…`,
            imported: (name: string, author: string, date: string) =>
                `${name}（作者：${author}）。${date} にインポートしました。`,
            builtIn:
                "kosu の内蔵スキンです。画面のどこかに .osk ファイルをドロップするか、下のボタンからインポートすると、スキンを追加できます。",
            layoutEditor: "スキンレイアウトエディター",
            importSkin: "スキンをインポート",
            exportSkin: "スキンをエクスポート",
            exported: (name: string) => `${name} をエクスポートしました。`,
            exportFailed: (name: string, reason: string) => `${name} をエクスポートできませんでした：${reason}`,
            deleteSkin: "スキンを削除",
            deleteDialog: {
                title: "スキンを削除しますか？",
                text: (name: string) =>
                    `本当に「${name}」を削除しますか？${IDEOGRAPHIC_SPACE}このブラウザから削除されます。`,
                confirm: "削除する",
            },
            deleted: (name: string) => `${name} を削除しました。`,
            deleteFailed: (name: string) => `${name} を削除できませんでした。`,
            resultsScreen: {
                caption: "スキンのリザルト画面を使う",
                description:
                    "スキンにランキングパネル（ranking-panel）があれば、スキンのパネル・数字・ランクで osu!stable のランキング画面を表示します。なければ osu!lazer と同じリザルト画面です。",
            },
            skinInMenus: {
                caption: "メニューでもスキンを使う",
                description:
                    "osu!stable と同じく、スキンのカーソル、インターフェースのサウンド、メニュー背景、メニューの光の色、MOD アイコンをゲームプレイ以外でも使います。",
            },
            beatmapSkins: {
                caption: "ビートマップスキン",
                description:
                    "ビートマップに含まれるヒットサークル、数字、スライダー、判定の画像を使います。ヒットサウンドは「オーディオ → ビートマップのヒットサウンド」にあります。次のプレイから反映されます。",
            },
            beatmapColours: {
                caption: "ビートマップの色",
                description:
                    "スキンの色の代わりに、ビートマップが指定したコンボ色とスライダー色を使います。次のプレイから反映されます。",
            },
            menuCursorSize: "メニューカーソルのサイズ",
            cursorSize: "ゲームプレイ中のカーソルサイズ",
            autoCursorSize: "プレイ中のカーソルサイズを現在のビートマップに合わせる",
            cursorTrail: "カーソルの軌跡を表示",
            cursorRipples: "カーソルの波紋を表示",
            cursorExpand: "押したときにカーソルを広げる",
            cursorRotation: "ドラッグ時にカーソルを回転",
            touchCursor: "タッチ入力時のゲームプレイカーソルの表示",
            systemCursor: {
                caption: "メニューでシステムカーソルを使う",
                description:
                    "メニューでゲームが描くカーソルの代わりに OS のカーソルを表示します。ゲームプレイでは常にスキンのカーソルを描きます。「高精度マウス」がオン、または「カーソルをウィンドウに収める」が「常に有効」のときは、メニューでポインターを固定しなくなります。",
                tooltip:
                    "システム（ハードウェア）カーソルは OS が描くので、マウスから 1 フレームも遅れませんが、スキン、「メニューカーソルのサイズ」、「カーソルの感度」は反映されません。",
            },
        },
        kosuSkin: {
            preset: {
                caption: "プリセット",
                options: {
                    clean: "クリーン（平らなサークル、300 なし）",
                    classic: "クラシック（osu! 風、すべて表示）",
                    neon: "ネオン（光るリング、暗いスライダー）",
                    minimal: "ミニマル（輪郭のみ、数字なし）",
                    custom: "カスタム",
                },
                description: "下のすべての項目を一度に設定します。どれかを変えれば自分好みにできます。",
            },
            circles: {
                caption: "ヒットサークル",
                options: {
                    flat: "フラット（塗りつぶし、白い縁）",
                    ring: "リング（色付きのリング、中央は透明）",
                    outline: "アウトライン（白い縁のみ）",
                    glossy: "光沢（クラシックな陰影）",
                    neon: "ネオン（光るリング）",
                },
            },
            palette: {
                caption: "コンボ色",
                options: {
                    kosu: "kosu（ピンク、スカイブルー、ラベンダー、イエロー）",
                    classic: "osu! クラシック（オレンジ、グリーン、ブルー、レッド）",
                    pastel: "パステル",
                    neon: "ネオン",
                    mono: "モノクロ（白とグレー）",
                    custom: "カスタム",
                },
                description:
                    "ビートマップに独自の色があり、下の「ビートマップの色」がオンの場合は、ビートマップの色が優先されます。",
            },
            customColours: {
                caption: "カスタムコンボ色",
                description: "16 進数の色を最大 8 個、カンマ区切りで入力します。",
            },
            comboNumbers: "コンボ数字",
            numberSize: "コンボ数字のサイズ",
            approachWidth: "アプローチサークルの太さ",
            sliderBody: {
                caption: "スライダー本体",
                options: {
                    combo: "コンボ色",
                    dark: "ダーク",
                    gradient: "グラデーション（osu! クラシック）",
                    hollow: "中空（透明）",
                },
            },
            sliderBorder: {
                caption: "スライダーの縁",
                options: { white: "ホワイト", combo: "コンボ色", accent: "カーソル色" },
            },
            sliderBorderWidth: "スライダーの縁の太さ",
            followPoints: { caption: "フォローポイント", options: { dots: "点", arrows: "矢印", off: "オフ" } },
            judgements: {
                caption: "判定",
                options: {
                    numbers: "数字（100、50、✕）",
                    words: "文字（GREAT、OK、MEH、MISS）",
                    minimal: "ミニマル（小さな点、ミスは ✕）",
                },
            },
            show300: "300 を表示",
            hitLighting: "ヒット時のライティング効果",
            cursor: { caption: "カーソル", options: { dot: "ドット", ring: "リング", classic: "クラシック（光る）" } },
            cursorColour: {
                caption: "カーソル色",
                description: "HP バーの色にもなります。",
                colours: {
                    pink: "ピンク",
                    white: "ホワイト",
                    sky: "スカイブルー",
                    yellow: "イエロー",
                    lavender: "ラベンダー",
                    lime: "ライム",
                    red: "レッド",
                },
            },
            trail: { caption: "カーソルの軌跡", options: { short: "短い", long: "長い", off: "オフ" } },
            export: {
                caption: "kosu スキンをエクスポート",
                description:
                    "現在の見た目のまま .osk としてダウンロードします。osu! でプレイしたり編集したりできます。",
                done: "kosu スキンをエクスポートしました。画像と skin.ini は osu! でも使えます。",
                failed: "kosu スキンをエクスポートできませんでした。",
            },
        },
        maintenance: {
            stats: (sets: number, difficulties: number, size: string, scores: number) =>
                `ビートマップセット ${counted(sets, "個")}（難易度 ${counted(difficulties, "個")}、${size}）、ローカルスコア ${counted(scores, "件")}。`,
            importBeatmaps: "ビートマップをインポート（.osz）",
            deleteAll: "すべてのビートマップを削除",
            alreadyEmpty: "ライブラリはすでに空です。",
            deleteAllDialog: {
                title: "すべてのビートマップを削除しますか？",
                text: (sets: number) =>
                    `このブラウザに保存されたビートマップセット ${counted(sets, "個")}をすべて削除します。スコアは残ります。`,
                confirm: "すべて削除",
            },
            deleting: (sets: number) => `ビートマップセット ${counted(sets, "個")}を削除中…`,
            deleted: (sets: number) => `ビートマップセット ${counted(sets, "個")}を削除しました。`,
            deletedSome: (deleted: number, total: number) =>
                `ビートマップセット ${counted(total, "個")}のうち ${japaneseNumbers.format(deleted)} 個を削除しました。残りは削除できませんでした。`,
            clearScores: "すべてのスコアを消去",
            clearDialog: {
                title: "すべてのスコアを消去しますか？",
                text: "すべてのローカルスコアとプレイ履歴が完全に削除されます。",
                confirm: "スコアを消去",
            },
            clearFailed: "スコアを消去できませんでした。",
            cleared: "すべてのスコアを消去しました。",
            resetSettings: "すべての設定をリセット",
            resetDialog: {
                title: "すべての設定をリセットしますか？",
                text: "すべての設定が初期値に戻ります。ビートマップとスコアには影響しません。",
                confirm: "設定をリセット",
            },
            resetDone: "設定を初期値に戻しました。",
        },
    },
    player: {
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
    },
    sliders: { backgroundDim: "背景の暗さ", backgroundBlur: "背景のぼかし", audioOffset: "オーディオオフセット" },
    actions: {
        back: "戻る",
        select: "選択",
        up: "前へ",
        down: "次へ",
        left: "前のグループを選択",
        right: "次のグループを選択",
        pageUp: "前のページ",
        pageDown: "次のページ",
        home: "最初の項目",
        end: "最後の項目",
        toggleSettings: "設定の切り替え",
        toggleNotifications: "通知の切り替え",
        toggleBeatmapListing: "ビートマップ一覧の切り替え",
        toggleNowPlaying: "曲再生オーバーレイの切り替え",
        toggleSkinEditor: "スキンエディターの切り替え",
        toggleFps: "FPS カウンターの切り替え",
        screenshot: "スクリーンショットを撮影",
        fullscreen: "フルスクリーンの切り替え",
        deleteItem: "選択項目を削除",
        volumeUp: "音量を上げる",
        volumeDown: "音量を下げる",
        toggleMute: "ミュートの切り替え",
        musicPlay: "再生 / 一時停止",
        musicNext: "次の曲",
        musicPrev: "前の曲",
        toggleMods: "MOD 選択の切り替え",
        random: "ランダム",
        randomRewind: "ランダムを巻き戻す",
        toggleBeatmapOptions: "ビートマップオプションの切り替え",
        deselectAllMods: "MOD の選択をすべて解除",
        skip: "カットシーンをスキップ",
        quickRetry: "クイックリトライ（長押し）",
        quickExit: "クイック終了（長押し）",
        pauseGameplay: "ゲームプレイの一時停止",
        toggleInGameInterface: "ゲーム内インターフェースの切り替え",
        toggleInGameLeaderboard: "ゲーム内リーダーボードの切り替え",
        increaseOffset: "オフセットを増やす",
        decreaseOffset: "オフセットを減らす",
        togglePauseReplay: "リプレイの一時停止 / 再開",
        seekReplayBackward: "リプレイを巻き戻す",
        seekReplayForward: "リプレイを早送り",
        toggleReplaySettings: "リプレイ設定の切り替え",
    },
} as const satisfies Strings;
