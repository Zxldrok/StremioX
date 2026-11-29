# Phase 14 — release stability, applied self-update and integrated panel

Last updated: 2026-11-29

## Scope

Phase 14 completes the distribution and in-app management story without replacing any existing StremioX component. It reuses the detector, backup/restore, patcher, loopback overlay/proxy, themes, sandboxed extensions, marketplace and installer. No Stremio ASAR, shortcut unrelated to the managed target, account, library or credential is modified.

## Versioning and release artifacts

- `STREMIOX_VERSION` in `@stremiox/core` is the single source of truth; all ten `package.json` files are at `0.2.0`.
- `tools/build-release.mjs` checks core/package version consistency before packing and writes both `stremiox-0.2.0-windows-x64.zip` and the alias sidecar `stremiox-windows-x64.zip.sha256`.
- `tools/validate-release.mjs` validates the tag/version match, the exact archive name, the SHA-256 sidecar name and digest, required ZIP entries and the versions of packaged packages.
- `.github/workflows/ci.yml` runs `pnpm validate:release` after `pnpm release:pack`.
- `.github/workflows/release.yml` triggers on `v*` tags with `contents: write`, re-runs `pnpm validate:release -- --tag ${{ github.ref_name }}`, and publishes exactly the archive and its `.sha256` with `gh release create ... --verify-tag`.
- Validation result for this phase: `stremiox-0.2.0-windows-x64.zip`, SHA-256 `24b7afc1f0dede93eb17884a590fa0c48deb01299dab340679439f7864994fc2` for the published `v0.2.0` asset, 350 entries. The local `pnpm release:pack` archive is self-consistent with its own sidecar; the CI-built published bytes are authoritative and contain the hardened installer.

## Installer and uninstaller hardening

- `install.ps1` requires the exact `stremiox-<version>-windows-x64.zip` asset and its exact `.sha256` sidecar. A missing, malformed, misnamed or mismatched checksum is a hard failure; no installation directory is created.
- `-SkipPath` is honored during install/update/uninstall. Isolated tests set `STREMIOX_SKIP_PATH=1`, `STREMIOX_SKIP_STREMIO_DETECTION=1`, `STREMIOX_SKIP_APPLY=1`, `STREMIOX_INSTALL_DIR`, `STREMIOX_BIN_DIR` and `STREMIOX_TEMP`.
- `install.json` records version, install directory, bin directory and the resolved Node executable. Forced updates preserve the portable runtime and remove stale temporary runtime copies.
- `tools/uninstall.ps1` was rewritten with an install-root marker guard, a protected-directory guard and `install.json` resolution. It refuses a directory that is not a StremioX install and refuses protected Windows locations instead of deleting a parent tree.
- Isolated install/update/uninstall verification covered fresh install, forced update with runtime preservation, checksum-mismatch fail-closed, bundled uninstaller, installer-driven removal, marker/protected-directory refusal, and unchanged user/process `PATH`. Real StremioX local state was left as found.

## Applied self-update

`stremiox update --check` remains read-only. `stremiox update --confirm` now:

1. Resolves `STREMIOX_VERSION_URL` (default: GitHub latest release) and requires a stable `x.y.z` version newer than the installed CLI.
2. Selects the exact `stremiox-<version>-windows-x64.zip` asset and its `.sha256` sidecar from the release payload, or requires both `STREMIOX_UPDATE_ASSET_URL` and `STREMIOX_UPDATE_CHECKSUM_URL` overrides.
3. Downloads both, validates the sidecar filename/content and verifies the archive SHA-256 before writing anything.
4. Re-runs the bundled `install.ps1` with `-Force -SkipPath -SkipStremioDetection -SkipApply`, using `install.json` for the bin directory and preserving the portable runtime.
5. Uses `STREMIOX_UPDATE_INSTALLER` and `STREMIOX_UPDATE_POWERSHELL` as test seams only.

End-to-end verification used a local release server and the installed CLI shim: check-only reported `0.2.1` without applying; applied update returned `applied: true`, re-ran the bundled installer and left a working CLI; URL overrides worked; a bad checksum failed closed with metadata unchanged.

## Integrated control panel

- `packages/overlay/src/panel.ts` generates namespaced `#stremiox-launcher` / `#stremiox-panel` CSS and the panel JavaScript. `customization.ts` injects it into `/stremiox/inject.css` and `/stremiox/inject.js` after the official tags, preserving badge CSS/JS, enabled theme CSS, sandboxed extension runtime, custom CSS/JS and issue comments.
- `packages/overlay/src/panel-api.ts` exposes narrow routes under `/stremiox/api/*`: `state`, `marketplace`, `marketplace/details`, `marketplace/media`, `themes`, `themes/preview`, `extensions`, `settings`, `settings/sources/*`, `updates`, `about`, plus install/enable/disable/remove actions. Every route requires `x-stremiox-token` and calls the same functions as the CLI; JSON bodies are limited to 64 KB.
- `loadView()` fetches the route matching the active tab (`state`, `marketplace`, `themes`, `extensions`, `settings`, `updates`, `about`). Marketplace details use metadata-only `describeCatalogEntry()`; materialization still goes through `showPackage()` where needed.
- Media requests fetch through the token header and render as blob URLs. Theme previews use an iframe with `sandbox=""`; no theme CSS is added to the official Stremio document during preview.
- Headless-browser QA against a local shell fixture confirmed all seven tabs, details, install, enable, isolated preview, disable, remove, settings, updates and about views, with no failed panel API requests. Screenshot: `%TEMP%\opencode\stremiox-panel.png`.
- `packages/overlay/test/panel.test.ts` exercises injection layering, token rejection, real install/enable/preview/disable/remove HTTP calls, settings/source APIs, updates and about with isolated `APPDATA`/`LOCALAPPDATA`.

## Validation evidence

- `pnpm build`, `pnpm typecheck`, `pnpm test`: **94 tests, 91 passed, 3 skipped** (all three skips are Windows `EPERM` on file-symlink creation; junction/hardlink cases are covered and rejected). Overlay suite is 15/15, including the two new panel tests.
- `pnpm validate:catalog`: signature `community-2026` valid, published bytes verified.
- `pnpm release:pack` then `pnpm validate:release`: archive and sidecar valid, 350 entries.
- Isolated install/update/uninstall and applied self-update scripts live under `%TEMP%\opencode\` and were run against temporary directories only.
- No real Stremio installation file, shortcut, account, library, credential, user `PATH` or user StremioX state was modified by Phase 14 validation.
