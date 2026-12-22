# Contributing to kosu

Thanks for considering a contribution! Bug reports, feature ideas and pull requests are all welcome.

## Questions

Keep the issue tracker for bugs and feature requests. For anything else, open an issue with the [question](https://github.com/KangaZero/kosu/labels/question) label.

## Reporting bugs

Open an issue with:

- what you did, what you expected, and what happened instead
- your browser, OS and GPU, and the renderer shown in Settings → General (WebGL or WebGPU)
- the beatmap (a link or set id) if it only happens on one map
- any errors from the browser console (F12)

Security problems go through the private channel in [SECURITY.md](SECURITY.md), not an issue.

## Working on the code

kosu is a single [PixiJS](https://pixijs.com) app written in TypeScript and built with [Vite](https://vite.dev). The toolchain (Node, pnpm, just, Playwright's Chromium and the git hooks) is pinned by the Nix flake:

```bash
nix develop        # or `direnv allow` once, with nix-direnv
pnpm install
just dev           # dev server with hot reload
just verify        # lint, typecheck, tests, build and pnpm audit: the CI gate
```

Without Nix you need Node 26 and pnpm 12 yourself. `just` lists every recipe; the README's [Tasks](README.md#tasks) table explains them.

`src/` is laid out like osu!lazer: `app/` (game root, cursors, background), `screens/` (menu, song select, player, results, skin editor), `overlays/` (settings, mod select, notifications), `gameplay/` (judgement rules, drawables, HUD), `beatmap/` (parsing, library, difficulty), `skin/`, `audio/`, `online/` (mirrors), `storage/` and `ui/` (shared widgets). The README's [Project Layout](README.md#project-layout) has the full map.

Before opening a pull request:

1. `just verify` passes. The git hooks run lint, typecheck and tests on commit and the whole gate on push; CI runs it again.
2. Gameplay changes keep judgement and scoring faithful to osu!. Add a test in `tests/gameplay/` where you can.
3. Visual changes come with a screenshot or short clip in the PR.
4. Keep PRs focused. One fix or feature per PR is easiest to review.
5. Used an AI tool? You still own the code: read it, run it and say so in the PR. See [AI-assisted contributions](CODE_OF_CONDUCT.md#ai-assisted-contributions).

## Looking for something to do?

Check the issues labelled [good first issue](https://github.com/KangaZero/kosu/labels/good%20first%20issue) and [help wanted](https://github.com/KangaZero/kosu/labels/help%20wanted).
