# SPDX-License-Identifier: MIT
{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";

    # Support a particular subset of the Nix systems
    systems = {
      url = "github:nix-systems/default";
    };

    git-hooks = {
      url = "github:cachix/git-hooks.nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    {
      self,
      nixpkgs,
      systems,
      ...
    }@inputs:
    let
      forEachSystem =
        f: nixpkgs.lib.genAttrs (import systems) (system: f system nixpkgs.legacyPackages.${system});
    in
    {
      checks = forEachSystem (
        system: pkgs:
        let
          # A whole-repo gate that runs one `just` recipe, so the hooks, CI and
          # `just verify` all execute the same commands. pass_filenames = false:
          # the checks are project-wide (a staged-files-only typecheck would miss
          # errors in files that depend on a changed type).
          # deadnix: skip
          justGate = recipe: stage: {
            enable = true;
            name = "just ${recipe}";
            entry = "${pkgs.just}/bin/just ${recipe}";
            language = "system";
            pass_filenames = false;
            always_run = true;
            stages = [ stage ];
          };
        in
        {
          pre-commit-check = inputs.git-hooks.lib.${system}.run {
            src = ./.;
            hooks = {
              # Nix hygiene.
              nixfmt.enable = true;
              statix.enable = true;
              deadnix.enable = true;

              # Pre-commit: the fast CI checks. `just lint` is `biome ci .`: no
              # writes, and every file type Biome handles (CSS, Markdown, YAML,
              # HTML, SVG too), not just the JS/TS/JSON the stock biome hook
              # filters to. Format with `just fix` before committing.
              lint = justGate "lint" "pre-commit";
              typecheck = justGate "typecheck" "pre-commit";
              test = justGate "test" "pre-commit";
              #
              # just-hook = {
              #   enable = true;
              #   name = "just hook";
              #   entry = "${pkgs.writeShellScriptBin "just-hook" ''
              #     just review-count
              #     # Nudge only (never blocks the commit): remind to refresh the
              #     # README image when UI files are staged. Screenshot stays a
              #     # manual `just screenshot` so PNG blobs don't bloat git history.
              #     if git diff --cached --name-only | grep -qE '^(app|components)/'; then
              #       echo "note: UI files staged - refresh the README image with: just screenshot"
              #     fi
              #   ''}/bin/just-hook";
              #   language = "system";
              #   pass_filenames = false;
              #   always_run = true;
              #   stages = [ "pre-commit" ];
              # };
              #
              # Pre-push: the full CI gate (lint, typecheck, test, build, audit). It
              # repeats the pre-commit checks on purpose: a commit made with
              # --no-verify, or amended afterwards, is still caught here.
              verify = justGate "verify" "pre-push";

              # Pre-push guard: reject any incoming commit whose author OR
              # committer is not the personal identity. Keeps work identity out
              # of this repo's history for good.
              # check-author = {
              #   enable = true;
              #   name = "check git author";
              #   # writeShellScriptBin puts the binary at $out/bin/<name>, so the
              #   # entry must suffix /bin/check-author (the drv alone is $out).
              #   entry = "${pkgs.writeShellScriptBin "check-author" ''
              #     expected="samuelyongw@gmail.com"
              #     zero="0000000000000000000000000000000000000000"
              #     while IFS=' ' read -r _local_ref local_sha _remote_ref remote_sha; do
              #       # Skip branch deletions.
              #       [ "$local_sha" = "$zero" ] && continue
              #
              #       # Isolate only the new incoming commits.
              #       if [ "$remote_sha" = "$zero" ]; then
              #         commits=$(git rev-list "$local_sha" --not --remotes 2>/dev/null)
              #       else
              #         commits=$(git rev-list "$remote_sha..$local_sha" 2>/dev/null)
              #       fi
              #
              #       [ -z "$commits" ] && continue
              #
              #       while IFS= read -r commit; do
              #         IFS='|' read -r author_email committer_email <<< "$(git log -1 --format="%ae|%ce" "$commit" 2>/dev/null)"
              #
              #         if [ "$author_email" != "$expected" ]; then
              #           echo "Push rejected: $commit not authored by KangaZero <$expected> (got: $author_email)"
              #           exit 1
              #         fi
              #         if [ "$committer_email" != "$expected" ]; then
              #           echo "Push rejected: $commit not committed by KangaZero <$expected> (got: $committer_email)"
              #           exit 1
              #         fi
              #       done <<< "$commits"
              #     done
              #   ''}/bin/check-author";
              #   language = "system";
              #   pass_filenames = false;
              #   always_run = true;
              #   stages = [ "pre-push" ];
              # };
            };
          };
        }
      );

      devShells = forEachSystem (
        system: pkgs:
        let
          # The browser builds of the Playwright release package.json pins.
          playwrightBrowsers = pkgs.playwright-driver.browsers.override {
            withFirefox = false;
            withWebkit = false;
          };

          # The browser `just e2e` (Playwright) and `just fuzz` (Bombadil) drive.
          # Bombadil starts it with flags of its own and has no option to add
          # any, so this wrapper adds them. Bombadil accepts it only under the
          # real executable's name, so it stays off PATH (as OFFLINE_CHROME)
          # rather than pass for the plain browser there.
          offlineChrome = pkgs.writeShellApplication {
            name = "chrome-headless-shell";
            text = ''
              # Headless never needs a display. Under WSLg one makes ANGLE ask
              # Vulkan for a Wayland surface, the GPU process dies, and the page
              # loses WebGL.
              unset WAYLAND_DISPLAY DISPLAY
              shells=("${playwrightBrowsers}"/chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell)
              if [[ ! -x "''${shells[0]}" ]]; then
                echo "OFFLINE_CHROME: no chrome-headless-shell in ${playwrightBrowsers}" >&2
                exit 1
              fi
              # Nothing but loopback resolves, where the dev server runs: random
              # clicks on "download" must not reach the public beatmap mirrors,
              # and replies that change from run to run would make tests flaky
              # and fuzz traces impossible to reproduce.
              exec "''${shells[0]}" \
                --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost" "$@"
            '';
          };
        in
        {
          default = pkgs.mkShell {
            # shellHook = installs the git pre-commit hook defined above.
            inherit (self.checks.${system}.pre-commit-check) shellHook;

            packages = [
              # Node 26 (Current). CI runs inside this same dev shell
              # (.github/workflows/ci.yml), so these pins are CI's too.
              # TypeScript comes from node_modules (tsc = native TS7), so no
              # nix-provided typescript here — same single-binary rule as Biome.
              pkgs.nodejs_26
              # Same major as package.nix and package.json `packageManager`.
              pkgs.pnpm_12
              pkgs.just
              # `just ci-lint`: static checks for the GitHub Actions workflows.
              pkgs.actionlint
              # `just placeholders` encodes the blur-up WebP data URIs.
              # pkgs.ffmpeg-headless
            ]
            ++ self.checks.${system}.pre-commit-check.enabledPackages;

            # Playwright drives nixpkgs' Chromium: the browsers it downloads
            # itself are linked for FHS distros and don't start on NixOS.
            # Browser builds belong to one Playwright release, so package.json
            # pins `playwright` to exactly playwright-driver's version.
            env = {
              PLAYWRIGHT_BROWSERS_PATH = "${playwrightBrowsers}";
              PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
              OFFLINE_CHROME = pkgs.lib.getExe offlineChrome;
            };
          };
        }
      );

      # `nix build` → ./result: the production site (see package.nix).
      packages = forEachSystem (
        _system: pkgs: {
          default = pkgs.callPackage ./package.nix {
            rev = self.rev or self.dirtyRev or "dev";
          };
        }
      );

      apps = forEachSystem (
        system: pkgs:
        let
          inherit (pkgs) lib;
          mkApp = drv: {
            type = "app";
            program = lib.getExe drv;
            inherit (drv) meta;
          };
        in
        {
          # `nix run` → serve the built site on http://localhost:4173 (PORT overrides).
          default = mkApp (
            pkgs.writeShellApplication {
              name = "kosu-serve";
              runtimeInputs = [ pkgs.static-web-server ];
              text = ''
                port="''${PORT:-4173}"
                echo "kosu → http://localhost:$port"
                exec static-web-server --root ${self.packages.${system}.default} \
                  --host 127.0.0.1 --port "$port" --log-level warn
              '';
              meta.description = "Serve the production build of kosu locally";
            }
          );

          # `nix run .#dev` → install deps + Vite dev server, with the dev shell's toolchain.
          # Runs in the current directory (a checkout of this repo), not the store. PORT overrides
          # Vite's default port; anything after `--` goes to Vite.
          dev = mkApp (
            pkgs.writeShellApplication {
              name = "kosu-dev";
              runtimeInputs = [
                pkgs.nodejs_26
                pkgs.pnpm_12
              ];
              text = ''
                if [[ ! -f package.json ]] || ! grep -q '"name": "kosu"' package.json; then
                  echo "kosu-dev: run this from the root of a kosu checkout" >&2
                  exit 1
                fi
                pnpm install --frozen-lockfile
                if [[ -n "''${PORT:-}" ]]; then
                  set -- --port "$PORT" "$@"
                fi
                exec pnpm dev "$@"
              '';
              meta.description = "Install dependencies and start the kosu Vite dev server";
            }
          );
        }
      );
    };
}
