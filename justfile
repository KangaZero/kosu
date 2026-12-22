_default:
    @just --list

# Start the Vite dev server (localhost only).
dev:
    pnpm dev

# Start the Vite dev server on all interfaces (test on phones/other devices on the LAN).
dev-host:
    pnpm dev --host

# Production build into ./dist (Vite; typechecking is `just typecheck`).
build:
    pnpm build

# Build, then serve ./dist on http://localhost:4173: the working tree as it is,
# bundled like production. Flags pass through: `just preview --host`.
preview *flags: build
    pnpm preview {{ flags }}

# Serve exactly what the flake ships (package.nix), on http://localhost:<port>.
# Nix sees only files git tracks: `git add` a new file for it to be built.
serve port="4173":
    PORT={{ port }} nix run

# Regenerate public/favicon.svg, favicon-32.png and apple-touch-icon.png from
# src/app/tabIconArt.ts (after a theme colour change); commit the results.
favicon:
    node tools/favicon.ts

# Auto-fix + format everything (Biome, writes in place).
fix:
    pnpm exec biome check --write .

# Lint + format check, no writes (what CI runs).
lint:
    pnpm exec biome ci .


# tsconfig sets `incremental: false`: no .tsbuildinfo to trust, so every
# run checks from scratch, locally the same as on a clean CI checkout.
# Type-check with the native TypeScript 7 compiler (`tsc --noEmit`).
typecheck:
    pnpm typecheck

# Run the test suite once (non-watch).
test:
    pnpm test

# Browser tests (Playwright, tests/e2e): the real game in headless Chromium,
# against a dev server of their own. Flags pass through: `just e2e --ui`.
e2e *flags:
    pnpm exec playwright test {{ flags }}

# Fuzz the whole game in a headless browser with Bombadil for `time` (5m, 1h…),
# in runs of `run` each, `workers` at once: random clicks, drags, wheels and
# bound keys, checking the properties in tests/fuzz/specification.ts. Each run
# gets a fresh browser profile, so parallel runs can't meet. Starts its own dev
# server, and the browser resolves no hostnames: nothing leaves the machine.
# Traces land in .cache/fuzz/: `pnpm exec bombadil browser inspect <trace>`.
fuzz time="5m" run="3m" workers="3":
    #!/usr/bin/env bash
    set -euo pipefail
    : "${OFFLINE_CHROME:?fuzz: run inside nix develop, which provides the browser}"
    port=5199
    node tests/fuzz/packFixture.ts .cache/fuzz/fixture.osz
    node_modules/.bin/vite --configLoader native --host 127.0.0.1 --port "$port" --strictPort --logLevel warn &
    vite=$!
    trap 'kill "$vite"' EXIT
    until (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; do
        kill -0 "$vite" || exit 1
        sleep 0.5
    done
    CHROME="$OFFLINE_CHROME" pnpm exec bombadil browser fuzz --chrome-variant headless-shell \
        --time-limit-fuzz {{ time }} --time-limit-run {{ run }} --parallelism {{ workers }} \
        --output-path ".cache/fuzz/$(date +%Y%m%d-%H%M%S).bin" \
        "http://127.0.0.1:$port/" tests/fuzz/specification.ts

# Compare time, CPU, memory and bundle size between two refs (default main vs HEAD).
# Flags pass through: `just bench --base main --head refactor --rounds 5`.
bench *flags:
    node bench/run.ts {{flags}}

# Known vulnerabilities in the whole dependency tree, dev tools included (they
# run on this machine and in CI), from the npm registry's advisories. Needs the
# network, and can fail with no code change: when an advisory is published
# against a version the lockfile already pins.
audit:
    pnpm audit

# Full gate: everything CI runs, in the same order. The audit goes last, so a
# new advisory doesn't hide what the code checks found.
verify: lint typecheck test build audit

# Lint the GitHub Actions workflows (syntax, expressions, shell scripts).
ci-lint:
    actionlint

# Clean checkout of the committed HEAD (uncommitted changes are NOT included,
# like the runner), inside the flake's dev shell: frozen-lockfile install,
# then `just verify`.
# Run the CI pipeline locally on committed HEAD, exactly as the runner does.
ci:
    #!/usr/bin/env bash
    set -euo pipefail
    dir="$(mktemp -d)"
    trap 'git worktree remove --force "$dir"' EXIT
    git worktree add --detach --quiet "$dir" HEAD
    cd "$dir"
    nix develop --command bash -euo pipefail -c 'pnpm install --frozen-lockfile && just verify'

# Remove build artifacts (Vite output, `nix build` link, Vite dep cache).
clean:
    rm -rf dist result node_modules/.vite

# Push. A push to main deploys to GitHub Pages (ci.yml). No `verify` dependency: the
# pre-push hook already runs `just verify`, so depending on it here would run
# the whole gate twice.
push:
    git push

# Alias for push (a push to main deploys).
deploy: push
