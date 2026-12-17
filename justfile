_default:
    @just --list

# Start the Next.js dev server.
dev:
    pnpm dev

# Production static export into ./out.
build:
    pnpm build

# Auto-fix + format everything (Biome, writes in place).
# fix:
#     pnpm exec biome check --write .

# Lint + format check, no writes (what CI runs).
# lint:
#     pnpm exec biome ci .


#NOTE: This is not yet true,,, need to update it 
# Type-check with the native TypeScript 7 compiler, via the package.json
# script so CI and just share one command. It runs `next typegen` first:
# PageProps/LayoutProps are globals generated into .next/types, absent on a
# clean checkout (CI), so a bare `tsc` reds there. `--incremental false`:
# tsconfig's `incremental: true` (for next's builds) makes a plain `--noEmit`
# trust tsconfig.tsbuildinfo, and TS7 then missed errors in files that depend
# on a changed type (a false green). CI starts clean, so this only bit locally.
typecheck:
    pnpm typecheck

# Run the test suite once (non-watch).
test:
    pnpm test
# Full gate: everything CI runs, in the same order.
# verify: lint typecheck test build
verify: typecheck test build

# Remove build + preview artifacts.
# clean:
#     rm -rf out .next .preview

# Push; the GitHub Actions workflow deploys to Pages. No `verify` dependency:
# the pre-push hook already runs `just verify`, so depending on it here would
# run the whole gate twice.
push:
    git push

# Alias for push (deployment happens in CI).
deploy: push
