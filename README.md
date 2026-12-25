<!-- markdownlint-disable MD033 MD041 -->
<div align="center">

<h1>kosu</h1>

[**Play now**](https://kangazero.github.io/kosu/) &nbsp;•&nbsp;
[Highlights](#highlights) &nbsp;•&nbsp;
[Controls](#controls) &nbsp;•&nbsp;
[Getting Started](#getting-started) &nbsp;•&nbsp;
[Tasks](#tasks) &nbsp;•&nbsp;
[Contributing](CONTRIBUTING.md)

**An unofficial osu!standard client that runs entirely in your browser.**
Click the circles to the beat with nothing to install: download beatmaps
in-game from community mirrors or drop in your own `.osz` files. The whole
game (menus included) is drawn by PixiJS on WebGL or WebGPU, and everything
it saves stays in your browser.

[![Stars](https://img.shields.io/github/stars/KangaZero/kosu?style=social)](https://github.com/KangaZero/kosu/stargazers)
[![License MIT](https://img.shields.io/badge/License-MIT-blue?style=social)](./LICENSE)
[![Play now](https://img.shields.io/badge/Play-now-brightgreen?style=social&logo=github)](https://kangazero.github.io/kosu/)

[![CI](https://github.com/KangaZero/kosu/actions/workflows/ci.yml/badge.svg)](https://github.com/KangaZero/kosu/actions/workflows/ci.yml)
![Last commit](https://img.shields.io/github/last-commit/KangaZero/kosu?style=flat-square&color=58839b)
![PixiJS](https://img.shields.io/badge/PixiJS-8.23-e72264?style=flat-square)
![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white)
![Biome](https://img.shields.io/badge/Biome-2.6.11-60a5fb?style=flat-square&logo=biome&logoColor=white)
![Nix](https://img.shields.io/badge/Nix-flake-5277c3?style=flat-square&logo=nixos&logoColor=white)

<br/>

[![kosu gameplay: YOASOBI - Yoru ni Kakeru (Keirelia's Insane) on Autoplay](screenshots/gameplay.gif)](https://kangazero.github.io/kosu/)

<sub>YOASOBI - Yoru ni Kakeru [Keirelia's Insane], mapped by [Petal](https://osu.ppy.sh/beatmapsets/1238759) (Autoplay).</sub>

> **A custom osu!lazer replication, built for the browser:** lazer's rules and
> look plus kosu's own touches, no download, no account.

</div>

> [!NOTE]
> Judgement and scoring follow osu!'s rules closely, but they can still differ
> from official osu!. Only osu!standard is supported.

## Table of Contents

- [Highlights](#highlights)
- [Tech Stack](#tech-stack)
- [Controls](#controls)
- [Requirements](#requirements)
- [Getting Started](#getting-started)
- [Tasks](#tasks)
- [Project Layout](#project-layout)
- [Deployment](#deployment)
- [Privacy and money](#privacy-and-money)
- [Credits](#credits)
- [License](#license)

## Highlights

|                          |                                                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🎯 **osu!standard play** | Hit circles, sliders and spinners judged and scored like osu!lazer. The rules run headless, so they are unit-tested without a browser.                              |
| 🧩 **Mods**              | EZ, NF, HT, DC, HR, SD, PF, DT, NC, HD, FL, DA, RX, AP, SO and Autoplay, with lazer's mod select and per-mod settings.                                              |
| 🔎 **Beatmap listing**   | Search and download from [Sayobot](https://osu.sayobot.cn), [Mino](https://catboy.best) and [NeriNyan](https://nerinyan.moe), or import your own `.osz` files.      |
| 🗂️ **Song select**       | Carousel with filters, collections, local leaderboards and star ratings that follow the selected mods.                                                              |
| 🎨 **Skins**             | Import `.osk` skins and play beatmap skins. kosu's own skin is drawn in code from its settings (presets, palettes, sizes) and exports as an `.osk` that osu! reads. |
| 🧱 **Skin editor**       | Lay out each skin's HUD: drag, scale, rotate and reorder its elements, with snapping and undo.                                                                      |
| 🎬 **Replays**           | Every play is recorded. Watch it back at any speed, or export it as an osu! `.osr` file.                                                                            |
| 📊 **Results**           | Accuracy circle, hit statistics and a pp estimate, or osu!stable's ranking screen when the skin has one.                                                            |
| 🎞️ **Beatmap extras**    | Storyboards, background video, beatmap hitsounds and skins, background dim and blur.                                                                                |
| ⌨️ **Input**             | Mouse, keyboard or touch, rebindable keys, an audio offset with calibration, and per-beatmap offsets.                                                               |
| 💾 **Saved locally**     | Library, scores, replays, settings and profile live in IndexedDB and localStorage. No account, no server.                                                           |

## Tech Stack

- **[PixiJS](https://pixijs.com) 8** (WebGPU, falling back to WebGL), with a custom GPU slider renderer
- **TypeScript 7** (the Go-native `tsc`), strict, with no `any`
- **[Vite](https://vite.dev) 8** for dev and the production build, plus three small plugins in `tools/`
- **[Biome](https://biomejs.dev/) 2.6.11** for lint and format, with custom GritQL rules in `biome-plugins/`
- **Vitest** for unit tests, **Playwright** for browser tests, **[Bombadil](https://github.com/antithesishq/bombadil)** for fuzzing
- **Nix flake** + **just** for a reproducible toolchain and git hooks

## Controls

| Action                                     | Default                                 |
| ------------------------------------------ | --------------------------------------- |
| Hit                                        | `Z` / `X`, mouse buttons, or tap        |
| Pause                                      | `Esc` (or hold the bottom-right button) |
| Skip intro                                 | `Space`                                 |
| Quick retry                                | hold `` ` ``                            |
| Cycle HUD visibility / peek at HUD         | `Shift` + `Tab` / hold `Ctrl`           |
| Mods / random beatmap (song select)        | `F1` / `F2`                             |
| Settings / beatmap listing / notifications | `Ctrl+O` / `Ctrl+D` / `Ctrl+N`          |
| Volume                                     | `Alt` + mouse wheel, `Alt` + `↑`/`↓`    |

Keys can be rebound in Settings → Input.

## Requirements

- **Node.js 26** and **pnpm 12**, or simply `nix develop`, which pins both
  (plus `just`, Playwright's Chromium and the git hooks).
- A browser with **WebGPU or WebGL 2**. kosu picks WebGPU when it can.

> [!NOTE]
> `dist/` is plain static files with relative paths, so the same build works
> from a site root or any sub-path (GitHub Pages serves it under `/kosu/`).

## Getting Started

### Quick start with Nix

Play a local production build, no clone needed (Nix with flakes enabled):

```bash
nix run github:KangaZero/kosu              # http://localhost:4173
PORT=5074 nix run github:KangaZero/kosu    # on another port
```

Or, from a checkout, install the dependencies and start the dev server
(`just dev`) in one command:

```bash
git clone https://github.com/KangaZero/kosu.git && cd kosu
nix run .#dev                              # http://localhost:5173
PORT=5074 nix run .#dev                    # on another port; Vite flags go after --
```

### Development

With **Nix** (recommended):

```bash
nix develop      # enter the dev shell (or `direnv allow` once, with nix-direnv)
pnpm install
just dev         # http://localhost:5173
```

Without Nix, install Node 26 and pnpm 12 yourself, then `pnpm install && just dev`.

To play a production build locally: `just preview` (builds, then serves
`dist/`) or `just serve` (serves exactly what the flake packages).

## Tasks

Everything runs through `just`:

| Recipe                        | What it does                                                                |
| ----------------------------- | --------------------------------------------------------------------------- |
| `just dev` / `just dev-host`  | Dev server on localhost / on the LAN (test on phones)                       |
| `just build`                  | Production build into `dist/`                                               |
| `just preview` / `just serve` | Build and serve `dist/` / serve the flake's package (`nix run`)             |
| `just fix`                    | Auto-fix and format (Biome, writes)                                         |
| `just lint`                   | Lint and format check, no writes (what CI runs)                             |
| `just typecheck`              | Type-check with native TS 7                                                 |
| `just test`                   | Run the Vitest suite once                                                   |
| `just audit`                  | Check the locked dependencies against known advisories                      |
| `just verify`                 | The full gate: lint, typecheck, test, build, audit                          |
| `just e2e`                    | Playwright browser tests against their own dev server                       |
| `just fuzz`                   | Fuzz the game in headless Chromium with Bombadil (traces in `.cache/fuzz/`) |
| `just bench`                  | Benchmark build size and speed across commits                               |
| `just ci` / `just ci-lint`    | Run CI locally on the committed HEAD / lint the workflows                   |
| `just push` (alias `deploy`)  | Push; the pre-push hook runs `verify`, and a push to `main` deploys         |
| `just clean`                  | Remove build artifacts                                                      |

## Project Layout

```text
src/
  main.ts          # entry: boots the game into #app, or explains why it can't
  app/             # game root (Game.ts), Pixi app and layers, screen and overlay stacks, music, cursors
  screens/         # intro, main menu, song select, player loader, player, results, skin editor
  overlays/        # toolbar, settings, beatmap listing, mod select, profile, notifications, now playing
  gameplay/        # rules and judgement, scoring, mods, replays, drawables, HUD and its layouts
  beatmap/         # .osu parsing, curves, processing (stacking, combos), .osz archives, library, difficulty, storyboards
  skin/            # osu! skins (.osk, beatmap skins), the skin chain, and kosu/: kosu's skin, drawn in code
  graphics/        # GPU slider renderer (WebGL and WebGPU shaders), texture helpers
  audio/           # Web Audio engine, music, hitsound and UI sample banks
  online/          # beatmap mirror APIs and downloads
  storage/         # IndexedDB and localStorage stores, import of old WebOsu data
  settings/        # the typed, persisted settings
  localisation/    # UI strings per language (English, Japanese), typed against the English dictionary
  input/           # key bindings, pointer lock, relative pointer input
  ui/              # the in-house UI kit: buttons, text boxes, sliders, dropdowns, scroll containers, tooltips
  core/            # shared building blocks: signals, bindables, tweens, easing, colour, formatting
  debug/           # dev-only diagnostics (long-frame stutter watch)
public/
  assets/          # fonts, UI samples, cursor textures, default background, default-skin hitsounds
  vendor/          # Signalsmith Stretch (time-stretching, so rate mods keep the pitch)
  404.html         # sends unknown paths back to the game
art/
  hitsounds/       # source hitsounds, copied into the exported kosu skin
  sprites/         # source sprites of the retired texture atlas (not loaded)
tests/             # Vitest suites, mirroring src/
  e2e/             # Playwright browser tests (offline Chromium from the flake)
  fuzz/            # Bombadil fuzzing spec and fixture packer
  fixtures/        # a sample beatmap and legacy-format data
  support/         # helpers shared by the suites
tools/             # Vite plugins (asset packs, icon-font subset, Pixi bind-group cache), font and skin builders
bench/             # `just bench`: size and timing benchmarks between commits
biome-plugins/     # custom lint rules (descriptive names, no `object` type)
screenshots/       # README media
flake.nix          # dev shell, git hooks and `nix run` apps (package.nix builds the site)
justfile           # every task (see Tasks)
```

## Deployment

Every pull request into `main` runs CI (`just verify` plus the Nix package
build). A push to `main` runs the same checks, then deploys `dist/` to GitHub
Pages. Live at **<https://kangazero.github.io/kosu/>**.

## Privacy and money

kosu collects **no data**, and never will:

- **No analytics, tracking, cookies, ads or accounts.** There is no kosu server
  to send anything to.
- **Your data stays in your browser.** Beatmaps, skins, scores, replays and
  settings live in IndexedDB and localStorage on your device. Clearing site
  data deletes them.
- **No money, ever.** No paid features, no ads, no donations or sponsorships,
  and nothing is sold. kosu is a free hobby project and will stay that way.

kosu only talks to the outside world when you ask it to: searching or
downloading beatmaps goes to the community mirrors above, which see your
request like any website does. The site itself is hosted on GitHub Pages,
which keeps its own server logs under
[GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Credits

kosu is a fork of **[wosu!](https://github.com/Mostlime12195/wosu)** by
Mostlime12195, which it builds on. Its gameplay, look and behaviour are modelled
on **[osu!lazer](https://github.com/ppy/osu)** by ppy and contributors.

### Licences

| What                                                                                                                                                                                                    | Licence                                                         | Where                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Cursor textures, menu background, interface sounds and default hitsounds, from [osu!resources](https://github.com/ppy/osu-resources) by ppy Pty Ltd and contributors (some sounds converted to MP3/OGG) | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/) | `public/assets/skin/`, `public/assets/samples/`, `public/assets/skins/default/` |
| Venera bitmap font, inherited from wosu!                                                                                                                                                                | Not confirmed                                                   | `public/assets/fonts/venera*`                                                   |
| Other media                                                                                                                                                                                             | Their own; check before reuse                                   | `art/`                                                                          |
| [Exo 2](https://fonts.google.com/specimen/Exo+2)                                                                                                                                                        | SIL OFL 1.1 (`public/assets/fonts/Exo2-OFL.txt`)                | `public/assets/fonts/`                                                          |
| [Font Awesome Free](https://fontawesome.com)                                                                                                                                                            | Icons CC BY 4.0, font SIL OFL 1.1                               | icon font (subset at build)                                                     |
| [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch)                                                                                                                         | MIT (`public/vendor/SignalsmithStretch.LICENSE.txt`)            | `public/vendor/`                                                                |

Beatmaps come from the community mirrors above and belong to their mappers and
artists.

kosu is not affiliated with or endorsed by ppy. osu! is a trademark of ppy Pty Ltd.

## License

The code is released under the [MIT License](./LICENSE). The media in `public/assets/` keeps its own licences: see [Licences](#licences) and `public/assets/NOTICE.md`, which ships with the site.
