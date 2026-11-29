# Phase 15 — deterministic release, doctor, product polish and signed curation

Last updated: 2026-11-29

## Scope

Phase 15 adds five enhancements without replacing any existing component: deterministic release archives, a read-only `doctor`, a GitHub Pages landing page, a polished in-app control panel, and a more product-like marketplace with signed curation and source provenance. Detector, backup/restore, patcher, loopback overlay/proxy, themes, extensions, marketplace and installer keep their existing responsibilities. No Stremio ASAR, account, library, credential, shortcut outside the managed target, or real user `PATH` is modified by this work.

`STREMIOX_VERSION` in `@stremiox/core` is the single source of truth and is now `0.2.1`; every workspace package is aligned with it.

## 1. Deterministic release archives

- `tools/build-release.mjs` normalizes recognized text files (`.js`, `.mjs`, `.cjs`, `.ts`, `.json`, `.md`, `.txt`, `.ps1`, `.css`, `.html`, `.yml`, `.yaml`, `.map`, `LICENSE`, `VERSION`) to LF before packaging, sorts entries bytewise by name and writes `MANIFEST.json` with `version`, `fileCount`, size and SHA-256 for every other entry.
- Signed marketplace bytes under `marketplace/community/` are excluded from normalization: their hashes are covered by the catalog signature and must remain byte-identical.
- `tools/validate-release.mjs` requires `MANIFEST.json` and checks its version, exact file coverage, duplicate entries, sizes and digests against the archive bytes. The existing tag/version, asset-name, sidecar and package-version checks still apply.
- Verified locally: two consecutive `pnpm release:pack` runs produced identical SHA-256 values; simulating a CRLF checkout of `install.ps1` also produced the identical archive hash.
- Release artifact: `stremiox-0.2.1-windows-x64.zip` plus `stremiox-0.2.1-windows-x64.zip.sha256`. Published archive SHA-256: `71c68efa68403aad9293f4a16b7b4f29b20040b11b96db9f318563634bb9ed92`; published sidecar SHA-256: `e0a5d13a02624ba3fb49a69f5937581968696b575d8e4c9b166ae63738a9db48`. The release contains exactly those two assets.

## 2. `stremiox doctor`

- New workspace package `@stremiox/doctor` exposes `buildDoctorReport()` and `collectDoctorReport()`. It depends on existing core, detector, backup, patcher and marketplace helpers; it never opens a socket or fetches a URL itself.
- CLI: `stremiox doctor [--offline] [--json]`. The CLI injects live overlay state and a signed release lookup result; `--offline` skips the release check entirely.
- The panel exposes the same diagnostic through `GET /stremiox/api/doctor`, always offline, using runtime state already available to the server. The loopback token is never included in a report.
- Checks: version, Stremio detection, active patch, latest backup integrity, overlay state, marketplace catalog, signed-source policy, standalone install metadata and release freshness.
- Reports contain `pass`, `warn`, `fail` or `skip` per check, summary counts, an overall status, and only non-sensitive facts. Paths are redacted and messages truncated; no credentials, tokens or file contents are emitted.
- Tests: 5 doctor unit tests and 4 CLI tests (including doctor text/JSON and isolation) pass with temporary `APPDATA`/`LOCALAPPDATA`.

## 3. Control panel polish

- `Ctrl` + `Shift` + `S` toggles the drawer and `Escape` closes it; the launcher tooltip shows the shortcut.
- Actions show busy, success, info and error toasts with correct ARIA status and reduced-motion handling.
- Marketplace entries show a signed "★ Sélection" badge, effective trust, signature count and publisher link. Featured entries appear in a dedicated "Sélection" section only in the unfiltered view.
- The Themes tab includes a sandboxed thumbnail gallery generated from installed CSS, with a full isolated preview action.
- The Updates tab shows an explicit refresh state and uses the existing read-only update API; no patch is applied from the panel.
- The Settings tab runs offline diagnostics and renders the report with per-check status dots.
- Generated panel JavaScript is checked with `new Function(js)` after build; overlay HTTP/API tests cover the doctor route, token guard, real marketplace operations and injection layering.

## 4. Marketplace curation and provenance

- `MarketplaceEntry.featured?: boolean` is parsed only when the signed catalog explicitly sets it to `true`. There is no unsigned local override.
- The bundled community catalog marks `theme/aurora-accent@1.0.0` as featured and was re-signed with `community-2026`. `pnpm validate:catalog` verified the signature, published file hashes and package manifest. New envelope digest: `2a627ef3765519d4c39248627b65aabec556d4b9bda6712533ad9b3e46cf1ad5`.
- `auditSources()` and `stremiox marketplace sources audit [--json]` provide a read-only summary of trust, key IDs, signature threshold, priority, cache timestamp, signed entry count and envelope digest. They never fetch, write state or return key material. Findings flag unsafe URLs, missing keys, a mismatched threshold, disabled sources and an unreadable local catalog.
- Marketplace installs remain local unless `--source` is supplied. Remote entries still require signed provenance plus complete SHA-256 hashes for every published file.
- Publisher workflow is documented in `docs/MARKETPLACE_PUBLISHERS.md`.

## 5. GitHub Pages landing page

- Static site lives in `docs-site/` (`index.html`, `styles.css`, `script.js`) and describes install, features, safety, doctor and signed marketplace with no runtime dependencies or analytics.
- `.github/workflows/pages.yml` validates the three assets and deploys them with `actions/upload-pages-artifact@v4` and `actions/deploy-pages@v4` on `main` changes to the site or workflow, or on manual dispatch.
- Site URL: `https://zxldrok.github.io/StremioX/`.

## Validation evidence

- `pnpm build`, `pnpm typecheck`, `pnpm test`: pass; final totals are **107 tests, 104 passed, 3 skipped** (core 5, detector 9, themes 9, extensions 12, backup 12 pass + 2 skip, marketplace 22 pass + 1 skip, overlay 15, patcher 8, doctor 5, cli 7) and are also recorded in `docs/STATUS.md`.
- `pnpm validate:catalog`: signature valid, one signed entry, remote bytes and manifest verified; envelope digest above.
- `pnpm release:pack` + `pnpm validate:release`: manifest coverage and digests verified; repeat builds byte-identical.
- `pnpm cli -- doctor --offline --json` and `pnpm cli -- marketplace sources audit --json`: verified with isolated state and no network.
- Panel JavaScript syntax re-checked with `new Function(js)`; overlay suite covers panel APIs and doctor route.
- CI run `46220073588`, Pages run `46220280492` and Release run `46220346107` succeeded. The deployed site was browser-verified at `https://zxldrok.github.io/StremioX/` (HTTP 200, no console errors, working copy button). The public one-liner was verified in an isolated environment: release `v0.2.1`, checksum verified, shim created, CLI reported `0.2.1`, and user `PATH` unchanged.
- Isolated installer/update/uninstall and backup/restore smoke tests passed with 0.2.1 state; a tampered checksum was rejected before installation, and a drifted shortcut was restored with a pre-restore safety backup.
- Isolation rule: every Phase 15 test used temporary directories for `APPDATA`, `LOCALAPPDATA`, install, bin and temp paths. A test helper argument-order mistake briefly wrote a temporary diagnostic catalog to the real `%APPDATA%\StremioX\marketplace`; the created directory was inspected and removed immediately, and the helper was corrected before re-running tests. No Stremio installation file, shortcut, account, library or credential was touched, and subsequent runs confirmed the real marketplace directory remains absent.
