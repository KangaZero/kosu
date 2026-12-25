# kosu — Working Rules

> [!IMPORTANT]
> **Human review needed.** This file is AI-generated prose and has not yet been
> confirmed by a human. Once reviewed, remove this notice.

A browser osu!standard client. PixiJS 8 (WebGL/WebGPU) · TypeScript 7 · Vite 8 ·
static build on GitHub Pages at `kangazero.github.io/kosu`. `src/` is laid out
like osu!lazer; the README's Project Layout is the map.

## Non-negotiables

1. **Faithful to osu!lazer.** Judgement, scoring, difficulty, timing and layout
   mirror lazer. When a value or formula is ported, its doc comment names
   where it comes from (lazer class, bindable range, wiki page). Gameplay
   changes get a test in `tests/gameplay/`.

2. **One source of truth.** Each concept lives in one place and is imported
   everywhere else. Reuse before inventing:
    - units → `@/core/units` (`MILLISECONDS_PER_SECOND`, `MILLISECONDS_PER_MINUTE`,
      `PERCENT_PER_UNIT`)
    - colours → `@/ui/theme` (role groups: `UiColors`, `SelectColors`,
      `PlayColors`, `ResultsColors`, `ModTypeColors`; brand in `KangaColors`,
      `KangaStatusColors`, `KangaMetrics`); colour maths → `@/core/color`
      (`CHANNEL_MAX`, `lerpColor`, `cssRgba`)
    - anchors → `@/graphics/anchor` (`ANCHOR_CENTRE`)
    - UI text → `@/localisation` (`strings()`, one dictionary per language:
      `en/<area>.ts`, `ja/<area>.ts`; see rule 8)
    - "latest wins" async work → `@/core/LatestRequest` (aborts the superseded
      request's signal; check `signal.aborted` after every `await`)

3. **No magic numbers.** Biome `style/noMagicNumbers` is `error` in `src/`.
    - Every literal gets a named constant with a doc comment saying where the
      value comes from: `SEMITONES_PER_OCTAVE`, not `12`; `/ MILLISECONDS_PER_SECOND`,
      not `/ 1000`.
    - A constant initialised with a bare literal is the naming itself:
      `const HANDOVER_FADE_MS = 100;` is fine, `512 * 1024` inline is not.
    - Index arithmetic gets a named helper (`oppositeCorner()` for `(i + 2) % 4`).
    - Character codes are named strings written as escapes
      (`const BOM = "﻿"`), never the invisible character.
    - A true data table gets one reasoned `biome-ignore` (one line) or
      `biome-ignore-start` / `biome-ignore-end` (several) at the table. Never add a
      file to the `noMagicNumbers` override in `biome.json`; its four files are
      legacy.
    - Tests are exempt from the rule, but name anything that isn't fixture data
      (`SEEK_TO_MS`, not a bare `4000` repeated three times).

4. **Names say what they hold.** `biome-plugins/descriptive-names.grit` warns
   on 1–2 letter names and clipped abbreviations (`ctx`, `opts`, `prev`, `el`,
   `cb`, `idx`…). Allowed: `x y z id ok it vi pp _` and the uppercase mod
   acronyms (`HD`, `DT`…; lowercase `dt` still warns). The name matches the
   behaviour. Rename the short names in any line you touch.

5. **Strict TypeScript, no escape hatches.**
    - Banned: `any` (Biome error), `object` (`no-object-type.grit`, error),
      non-null `!` (error in `src/`), and `as` casts — except `as const` /
      `as const satisfies`.
    - `object` → the real class or interface, a generic, or `WeakKey` only for a
      pure identity key (WeakMap keys, owners).
    - Data from outside (`localStorage`, network, `.osu`/`.osz`/skin files,
      workers) arrives as `unknown`; the runtime guard is the real check. Prefer a
      generic guard (`isThing<Value>(value: Value): value is Value & Thing`).
    - `tsconfig` runs `strict`, `exactOptionalPropertyTypes`,
      `noUncheckedIndexedAccess`, `noImplicitOverride`,
      `noFallthroughCasesInSwitch`, `noUnused*`, `verbatimModuleSyntax`. Write
      code that satisfies them; `elementAt` (`@/core/typeHelpers`) reads an index
      that must exist.
    - A type is only strict if breaking it fails the build: when you tighten
      one, break a call site and confirm `just typecheck` goes red.

6. **No needless optionals.** A parameter or property is optional (`?` or
   `= default`) only when a real call site leaves it out; check the callers.
   Legitimate: DI seams production omits, `signal?: AbortSignal`, types that
   mirror browser or third-party APIs, decoded file/network data.

7. **Colours only through the theme.** `colours-in-theme.grit` errors on a hex
   number or CSS colour string anywhere in `src/` except `ui/theme.ts`,
   `core/color.ts` and `skin/` (skin-format defaults are data). Name the colour
   by role in `theme.ts`.

8. **Text only through the dictionaries.** No hard-coded text the UI shows
   (captions, descriptions, buttons, dialogs, notifications, tooltips,
   dropdown options): it goes in `@/localisation`, in English (`en/<area>.ts`) and
   Japanese (`ja/<area>.ts`) in the same change, and is read with `strings()`.
    - One file per area in each language, composed in `en/index.ts` and
      `ja/index.ts`. English is the shape; each Japanese area file
      `satisfies Strings["<area>"]`, so a key missing
      from either fails the build.
    - Text built from values is a function in the dictionary, so each
      language orders its own words. English plurals go through
      `Intl.PluralRules`, lists through `Intl.ListFormat`, dates through
      `formattingLocales()` (the browser's regional tags for the page's
      language); never glue fragments.
    - Read `strings()` when the label is built, never at module load (a
      top-level constant would freeze English before boot sets the language).
    - Stay in code: product and proper names (osu!lazer, WebGL, kosu),
      search `keywords` (English, so English search keeps working), log and
      console text, and file-format strings.
    - Every change that adds or changes text gets a translator review
      (Verification step 8) before its diff page.

9. **Imports** go through the `@/` alias, extensionless, in `src/` and
   `tests/` (`noRestrictedImports` errors on relative paths). `import type`
   for types (`useImportType`).

10. **Web-verify everything external.** Never trust memory for versions, API
    shapes or syntax: check the release page or official docs first. Latest
    stable, never deprecated.
    - **PixiJS:** v8 only, no v7 names (`beginFill`, `drawRect`, `lineStyle`).
      Run the `pixijs` skill before writing or fixing Pixi code: list the
      router topics the change touches, read them, then check the code against
      its silent-failure pitfalls. Beyond the skill: `pixijs.download/release/docs/llms.txt`.
    - **DOM/CSS/client JS:** run the `modern-web-guidance` skill first. Baseline
      _Widely available_ needs no fallback; _Newly available_ needs one or a
      feature-detected degradation.

11. **Always test, then verify.** Every change goes through the
    [Verification](#verification) ladder below before a diff page, a commit
    or a PR.

12. **Dependencies earn their place.** Runtime deps are `pixi.js`, `fflate`
    and Font Awesome. Propose a new one only when a well-known library,
    released within the last year, beats hand-rolling, with the trade-off;
    never add one unasked.

## Verification

Run it in this order; stop at the first red.

1. **Check the assumptions before the code.**
    - PixiJS: the `pixijs` skill is the check, not only a reference. List the
      router topics the change touches, read each file, then check the code
      against its silent-failure pitfalls. Past the skill: the class's API page,
      `https://pixijs.download/release/docs/<module>.<Class>.html.md`.
    - Browser APIs, CSS, DOM: `modern-web-guidance`. Libraries and browser
      behaviour: their official docs, or measure it in a probe (step 6).
      Never memory.
2. **Static gates:** `just typecheck`, `just lint`, `just build`
   (`just verify` runs them all plus `just test` and `just audit`).
3. **Biome warnings must not grow.** Warn-level rules (descriptive names) do
   not fail `biome ci`, so count them: run `biome ci --max-diagnostics=0` on a
   clean `git archive` of `main` and of the branch (symlinked
   `node_modules`, `git init` so `vcs` works) and compare.
4. **Unit tests** (`just test`, Vitest): new behaviour gets a test that fails
   without the change; break the code once and watch it go red. Pure logic
   next to its area in `tests/`, gameplay in `tests/gameplay/`. Extend the
   shared fakes (`tests/audio/stubs.ts` → `createFakeAudioElement`) instead
   of writing another. `it.only` fails lint.
5. **Browser tests** (`just e2e`, Playwright, `tests/e2e/`): anything a user
   does in the running game gets a spec, driven through `window.game` (dev
   builds only, `src/main.ts`).
6. **Fuzz** (`just fuzz`, Bombadil): changes to input, screens, overlays or
   playback state (pause, seek, song switches) get a fuzz run; a new
   invariant becomes a property in `tests/fuzz/specification.ts`. That file
   imports nothing from the game (Bombadil bundles it without `@/`); it reads
   `window.game`. Traces: `pnpm exec bombadil browser inspect <trace>`.
7. **Measure what you claim.** Perf or latency work ships with numbers from
   before and after, run back to back.

8. **Translator review** for any change that adds or changes UI text: a
   translator agent (read-only) checks `ja/` against `en/` every time,
   for meaning, natural register (です/ます sentences, noun-phrase captions),
   the sentences that functions build, typography (full-width （）「」、 and
   one half-width space between Latin and kana) and caption length. Where
   lazer has the same string, it uses lazer's Japanese: `ppy/osu-resources`,
   `osu.Game.Resources/Localisation/<Name>.ja.resx` (no `Strings` suffix,
   e.g. `GameplaySettings.ja.resx`), except lazer's own mistranslations.
   Apply its fixes, then list what changed on the diff page.

**Probe rules** (throwaway browser measurements):

- Spec in `tests/e2e/zz-<name>.spec.ts`, plus a copy of
  `playwright.config.ts` on another port (`playwright.zz.config.ts`), run
  with `CI=1` so it starts its own dev server and never reuses one another
  session has on 5198. Delete both afterwards.
- Headless WebGL here is CPU-rendered: counts (draw calls, clears, redraws)
  are exact, milliseconds are only relative. Stop the render loop
  (`game.app.loop.stop()`) when timing audio, and never run e2e alongside a
  timed probe.
- Audio alignment: tap both sources with an `AnalyserNode`. Identical
  signals (element vs buffer source at 1×): cross-correlate the waveforms.
  Anything through a time-stretch differs sample by sample, so match each
  tap's loudness envelope over a long window (~700 ms, `fftSize` 32768)
  against the decoded song read at the mod's rate, and compare the song
  positions. Short windows (~100 ms) lock onto the wrong beat and give
  different answers run to run.
- e2e timing headroom is thin here (the pause specs take ~40 s on SwiftShader;
  tests get 120 s, assertions and polls 15 s, both in `playwright.config.ts`):
  a timeout under load is not a verdict until the same run on `main` passes.
  Compare with `--workers=1` on both. Wait for state, not wall time: a spec
  that needs game time to pass (a hit, a fade) polls for it, because Pixi caps
  a frame at 100 ms and below 10 fps game time trails wall time.
- Speed: time the `vite build` output (`just bench`), never Vitest (its
  module getters skew hot paths).

## Frame loop and rendering

- Per-frame work subscribes through `UIComponent.onFrame` (the global `frame`
  Signal, dt in ms), so the subscription dies with the component and pauses
  when it is hidden. No bare `requestAnimationFrame` loops.
- Redraw only when an input changed: a `Graphics` rebuild or a new texture
  every frame is a bug (the perf audit removed them; keep the redraw guards).
- Share textures and generated canvases; never create one per object per frame.
- Song time is milliseconds read live from the audio clock
  (`GameplayClock.now` → `MusicTrack.currentTime`), never wall time or summed
  frame dt.

## Audio

- `MusicController` owns menu and song-select music: one decoded `MusicTrack`
  (an `AudioBuffer`) plus a `PreviewPlayer` (`<audio>` element) that plays the
  file while it decodes. Switches go through `LatestRequest`.
- Rate mods: NC/DC change rate and pitch together (`AudioBufferSourceNode`
  `playbackRate`). DT/HT keep the pitch through the Signalsmith Stretch
  worklet in `public/vendor/` (vendored, excluded from Biome).
- `.osz` entries inflate off the main thread (`@/beatmap/inflate`, a module
  worker), and in place where `Worker` is missing (tests).

## Toolchain (verified facts — do not regress)

- **Nix flake** pins Node 26, pnpm 12, just, Playwright's Chromium
  (`PLAYWRIGHT_BROWSERS_PATH`) and the git hooks. Run everything inside
  `nix develop` (or direnv). `.pre-commit-config.yaml` is generated by
  git-hooks.nix: change hooks in `flake.nix`, never in the YAML.
- **Biome 2.6.12 only** (no ESLint/Prettier): `preset` + `nursery.preset`
  recommended, `domains.project` all, the three GritQL plugins in
  `biome-plugins/`. 4-space indent, 120 columns, double quotes. Tests override:
  `noMagicNumbers` and `noNonNullAssertion` off, `noFocusedTests` error.
- **TypeScript 7** (native `tsc`) is only the type checker; Vite transpiles.
  `incremental: false` on purpose: TS7 trusted a stale `.tsbuildinfo` and
  missed errors.
- **Vite 8** with `--configLoader native`; `base: "./"` so the build works
  from any path. `public/404.html` redirects deep links and keeps query and
  hash.
- **Vitest 5**, **Playwright 1.65** (`tests/e2e`), **Bombadil 0.9** fuzzing
  (properties in `tests/fuzz/specification.ts`, traces in `.cache/fuzz/`).

| Recipe                    | Does                                             |
| ------------------------- | ------------------------------------------------ |
| `just dev` / `dev-host`   | Dev server, localhost / LAN                      |
| `just fix`                | Biome auto-fix and format (writes)               |
| `just lint`               | Biome check, no writes (what CI runs)            |
| `just typecheck` / `test` | `tsc --noEmit` / Vitest once                     |
| `just e2e` / `fuzz`       | Playwright / Bombadil in headless Chromium       |
| `just verify`             | Lint, typecheck, test, build, audit: the CI gate |
| `just bench`              | Build size and speed across commits              |

Hooks: **pre-commit** runs `just lint`, `just test`, `just typecheck` (plus
deadnix, nixfmt, statix on `.nix`); **pre-push** runs `just verify`. Never
`--no-verify` a commit. The hook checks the staged snapshot but sees
untracked files, so keep a new test file out of the tree until its commit.

## Workflow

- **Plan before building.** "html plan" = an HTML page with current
  behaviour, options, trade-offs and a pick; build nothing until one is
  chosen. A requested fix = build it, verify it, show the real diffs as an
  HTML page, then ask before shipping.
- **Commits:** subject `<type> Sentence case summary`; types in use: `feat`,
  `fix`, `perf`, `refactor`, `types`, `lint`, `test`, `docs`, `chore`, `ci`,
  `nix`, `dev`, `style`. One logical change per commit. The repo runs under
  the personal `KangaZero` identity, set repo-local, never global.
- **Significant features and big fixes ship as a work item (WI) + PR.**
  A WI is a GitHub issue in `KangaZero/kosu`.
    1. Plan page (or diff page for a fix) approved.
    2. Branch from current `main`; build in commits that each pass the
       hook; run the [Verification](#verification) ladder.
    3. Diff page with the real hunks and the numbers; wait for "ship".
    4. Issue: the problem as measured, assignee `KangaZero`.
    5. Push the branch; PR into `main`, assignee `KangaZero`, body opens
       `Closes #<issue>` and gives what changed, measured numbers, what is
       not covered, and the checks (type errors, test count, Biome warnings
       vs `main`, e2e).
    6. Merge locally: `git merge --no-ff <branch> -m "Merge #<PR>: short
     summary" -m "<PR title>"`, push `main`, confirm the remote tip is the
       merge, then delete the branch (local and remote). Never `gh pr merge`
       (it makes GitHub the committer); GitHub marks the PR merged by itself.
    7. CI runs `just verify` and `nix build`, then deploys `main` to Pages.
- **Upstream credit** lives only at the bottom of the README: link the fork
  parent and osu!lazer; never @-mention, assign or request review from the
  upstream author.
- **README** header follows KangaFlow's style; its Project Layout section
  must match the real tree (`ls`) before a README change ships.
