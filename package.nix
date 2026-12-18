# SPDX-License-Identifier: MIT
# Reproducible production build of the static site (the `dist/` Vite emits).
#   nix build            → ./result is the deployable site
#   nix run              → serves it locally (see `apps.default` in flake.nix)
{
  lib,
  stdenvNoCC,
  nodejs_26,
  pnpm_12,
  fetchPnpmDeps,
  pnpmConfigHook,
  # Commit shown in the build info (`__BUILD_INFO__`); the sandbox has no git.
  rev ? "dev",
}:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "wosu-kanga";
  inherit ((lib.importJSON ./package.json)) version;

  # Only what the build reads: editing tests/, docs or CI doesn't rebuild.
  src = lib.fileset.toSource {
    root = ./.;
    fileset = lib.fileset.unions [
      ./index.html
      ./package.json
      ./pnpm-lock.yaml
      ./public
      ./src
      ./tools
      ./tsconfig.json
      ./vite.config.ts
    ];
  };

  # Fixed-output derivation: the only step allowed network access, verified by
  # `hash`. Regenerate after any pnpm-lock.yaml change: set `hash = "";`,
  # run `nix build`, paste the hash from the mismatch error.
  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs) pname version src;
    pnpm = pnpm_12;
    fetcherVersion = 5;
    hash = "sha256-40dYwzPuYrr5ob1VsDDggQ8iL7bKJlYaXM0qYsrcrjU=";
  };

  nativeBuildInputs = [
    nodejs_26
    pnpm_12
    pnpmConfigHook
  ];

  strictDeps = true;
  __structuredAttrs = true;

  # vite.config.ts `buildInfo()` reads GITHUB_SHA before falling back to git.
  env.GITHUB_SHA = rev;

  # `vite build` directly, not `pnpm build`: typechecking is `just typecheck`'s
  # job (CI), not the package's.
  buildPhase = ''
    runHook preBuild
    pnpm exec vite build --configLoader native
    runHook postBuild
  '';

  installPhase = ''
    runHook preInstall
    cp -r dist "$out"
    runHook postInstall
  '';

  meta = {
    description = "wosu! — a browser osu!standard client rendered with PixiJS";
    homepage = "https://github.com/KangaZero/wosu-kanga";
    license = lib.licenses.mit;
    platforms = lib.platforms.all;
  };
})
