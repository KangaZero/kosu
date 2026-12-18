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
# Compare time, CPU, memory and bundle size between two refs (default main vs HEAD).
# Flags pass through: `just bench --base main --head refactor --rounds 5`.
bench *flags:
    node bench/run.ts {{flags}}

# Full gate: everything CI runs, in the same order.
verify: lint typecheck test build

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

# Push; Vercel's Git integration deploys it. No `verify` dependency: the
# pre-push hook already runs `just verify`, so depending on it here would run
# the whole gate twice.
push:
    git push

# Alias for push (Vercel deploys on push).
deploy: push
