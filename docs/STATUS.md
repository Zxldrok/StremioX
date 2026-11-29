# StremioX implementation status

Last updated: 2026-11-29

## Release status

**Beta — not functional for everyday use yet.** StremioX is experimental and still under active development. The tables and command results below document verified components and isolated tests; they are engineering evidence, not a claim that the product is ready for regular end-user use. Do not use StremioX as your primary Stremio setup.

## Implemented and verified

| Feature | Evidence |
| --- | --- |
| pnpm TypeScript workspace with `core`, `detector`, `backup`, `patcher`, `overlay`, `themes`, `extensions`, `marketplace`, `doctor`, and `cli` packages (10 packages, 11 workspace projects including the root) | `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm typecheck` succeed |
| Core filesystem/hash/version/config helpers | Unit tests pass |
| Windows Stremio detector | Unit tests pass with injected fixtures |
| Real installation detection | `pnpm cli -- detect` found Stremio `4.4.181` at the expected LNV path |
| Structured detection output | `pnpm cli -- detect --json` verified |
| Immutable backup creation | Unit tests and real CLI smoke test pass |
| Backup listing | Real CLI smoke test pass |
| Backup integrity and original-file drift verification | Unit tests and real CLI smoke test pass |
| Restore with confirmation, pre-restore safety backup, and rollback | Unit tests and isolated CLI smoke test pass |
| Refusal to write during restore while Stremio is running | Unit test pass |
| Refusal to back up Stremio user data | Unit test pass |
| CLI help and version | `pnpm cli -- --help` and `pnpm cli -- --version` verified |
| `--webui-url=` runtime validation | `node tools\validate-webui.mjs` passed; local page loaded and executed `initShellComm` |
| Reversible managed-launcher strategy | Unit tests and isolated CLI apply/status/remove smoke test pass |
| Reversible shortcut-arguments strategy | Unit tests and isolated CLI apply/remove smoke test pass |
| Active patch status | `status --json` verified in isolated CLI smoke test |
| Local overlay server with HTML patching, asset allowlist, and SHA-256 cache | Overlay unit/integration tests pass (15/15 in the final suite) |
| Loopback proxy with Stremio backend verification | End-to-end validation reports `/settings` → `200` via `127.0.0.2:11470` |
| Overlay CLI `start` / `status` / `stop` | Isolated CLI smoke test on port `11479` passed |
| Official shell end-to-end overlay validation | `pnpm validate:overlay` passed with real `stremio.exe` `4.4.181` |
| Token-protected overlay control endpoints | Health/shutdown requests require the generated state token |
| Optional `custom.css` / `custom.js` injection hooks | Unit/integration test confirms generated injection assets |
| `@stremiox/themes` package with validated CSS-only manifests | Theme unit tests pass; unsafe paths, missing compatibility, and bad hashes are rejected |
| Version/UI-build compatibility context | `overlay serve` refreshes Desktop `4.4.181`, Shell `4.4.183`, and UI build `d81e11`; isolated CLI smoke test verified `context.json` |
| Theme install/list/enable/disable/uninstall with reversible state | Unit tests and isolated CLI smoke test pass; uninstall retains package in `.trash` |
| Deterministic theme CSS composition with dependency ordering | Unit test verifies dependencies are emitted before dependents |
| Enabled themes injected into the official overlay shell | Overlay integration test verifies theme CSS is emitted before `custom.css` |
| Example theme package | `examples/themes/violet-accent` installed and enabled successfully in an isolated `APPDATA` |
| `@stremiox/extensions` package with validated manifests and a narrow permission allowlist | Extension unit tests pass; unsafe permissions, paths, compatibility, hashes, and source constructs are rejected |
| Sandboxed extension runtime with hidden iframe, CSP, and permission-gated actions | Unit and overlay integration tests verify generated runtime syntax, CSP, badge action, and composition |
| Extension install/list/enable/disable/uninstall with reversible state | Unit tests and isolated CLI smoke test pass; uninstall retains package in `.trash` |
| Deterministic extension CSS/JS composition with dependency ordering | Unit test verifies dependencies are emitted before dependents |
| Enabled extensions injected into the official overlay shell | Overlay integration test verifies sandboxed runtime appears in `/stremiox/inject.js` |
| Example extension package | `examples/extensions/badge-note` installed, enabled, disabled, and uninstalled in an isolated `APPDATA` |
| Full repository validation after extensions | `pnpm build`, `pnpm typecheck`, `pnpm test`, `pnpm validate:webui`, and `pnpm validate:overlay` all pass |
| Hardened backup/restore and patching | Managed-target allowlist, link/junction/hardlink rejection, hash and process re-checks before each write, non-Windows fail-closed, conservative version range; focused tests pass in `backup`, `patcher`, `detector`, and `core` |
| Hardened overlay proxy/daemon/assets | Token on every `/stremiox/*` control/injection endpoint, header allowlist, request/response timeouts, host+port self-loop guard, PID/orphan handling, HTTPS-only cache with quota/single-flight; 15 overlay tests pass |
| Hardened theme/extension packages | Safe install paths, degraded composition, CSS network-URL sanitization, integrity helpers, opaque-origin + nonce + `MessagePort` sandbox; 9 theme and 12 extension tests pass |
| Local marketplace foundation (`@stremiox/marketplace`) | 19 marketplace tests (18 pass, 1 Windows symlink skip); isolated CLI smoke verified browse/show/sources/install/update `--check`/applied update/remove |
| MIT license and Windows CI | `LICENSE` added; `.github/workflows/ci.yml` runs install/build/typecheck/test on `windows-latest` |
| Release packaging | `pnpm release:pack` produced `stremiox-0.2.1-windows-x64.zip` (368 entries, `MANIFEST.json` covering 367 files) with SHA-256 sidecar; `pnpm validate:release` verifies tag/version, exact asset name, sidecar name/digest, required entries, packaged versions, manifest coverage, sizes and digests |
| Deterministic release archives | Recognized text is normalized to LF, signed marketplace bytes are preserved byte-for-byte, ZIP entries are bytewise sorted, and two consecutive builds produced the same SHA-256; a simulated CRLF `install.ps1` checkout also produced the identical hash |
| One-command installer and global shim | `install.ps1` verified with an isolated release ZIP and `APPDATA`/`LOCALAPPDATA`; SHA-256 verified, shim created, `stremiox --version` returned `0.2.1` |
| Installer uninstall | `install.ps1 -Uninstall` removed the isolated shim and install directory, keeping StremioX state by default |
| CLI `install` / `uninstall` / `update --check` / `update --confirm` | `install --strategy managed-launcher --no-overlay --confirm` and `uninstall --confirm` verified with isolated state; `update --check --json` verified with an injected release endpoint; applied update verified end-to-end with a local release server and bundled installer; 3 CLI unit tests pass |
| Signed multi-source marketplace | Ed25519 key pinning, signature threshold, wrong-key/tamper rejection, priority merge, local fallback, source removal, local-only defaults, and remote install/update provenance verified by `pnpm --filter @stremiox/marketplace test` |
| GUI-shaped marketplace overview API | `marketplace overview --json` verified in isolated CLI smoke; source cache status, entries, installed records and counts returned without a network fetch |
| Bundled signed community catalog | `pnpm validate:catalog` verified signature `community-2026`, 13 published entries (Aurora Accent plus the 12 default addons), all file hashes and manifests, and the four signed featured picks; envelope digest `0ea0e0cefa67b1152e6d7a05c00c68d822ff7a564ab2c3077f9a1d4349e105b5`; `.gitattributes` keeps signed bytes byte-stable and CI runs catalog validation on every build |
| Signed marketplace curation | `featured` is parsed only from the signed catalog; `stremiox marketplace sources audit [--json]` reports trust, key IDs, signature threshold, priority, cache state and signed-entry count without fetching, writing state or exposing key material; 4 marketplace audit tests and CLI audit/help tests pass |
| Community Marketplace | Creator-owned `stremiox.json` manifests, real local theme/extension templates, `marketplace publish info\|validate\|template`, shared strict immutable raw-URL validation for CLI and PRs, SHA-256 checks with uppercase normalization, signed-baseline catalog generation with maintainer-only curation and workflow provenance, creator API route and dark storefront with search, categories, details and real install/update/uninstall; no ratings or download counters; 32 marketplace tests pass + 1 Windows skip, plus 15 CLI and 15 overlay tests pass |
| Phase 13 CLI surface | `--help`, `sources add-default --confirm --json`, `sources list --json`, `overview --json` and `browse --scope local --json` verified with isolated environment variables |
| Strict release publishing | `.github/workflows/release.yml` triggers only on `v*`, requires tag/version agreement and exact `.zip` + `.sha256` assets, and publishes with `gh release create --verify-tag`; CI runs `pnpm validate:release` |
| Hardened installer/uninstaller | Exact asset/checksum selection, `install.json`, `-SkipPath`, portable-runtime preservation, install-root marker guard, protected-directory guard; isolated install/update/uninstall and refusal tests pass |
| Applied self-update | `stremiox update --confirm` downloads, checks the sidecar filename/digest and SHA-256, then re-runs the bundled installer; local end-to-end test covers check, apply, URL overrides and checksum fail-closed |
| Integrated in-overlay control panel | Eight real API-backed tabs, token-protected `/stremiox/api/*`, metadata-only details, isolated theme preview, blob-URL media, source management and audit log; HTTP/API tests and headless-browser QA pass |
| Phase 14 documentation | `docs/PHASE14_STABILITY.md` records release, self-update, panel and validation evidence |
| Read-only doctor | `@stremiox/doctor` plus `stremiox doctor [--offline] [--json]` and the offline `/stremiox/api/doctor` panel route report version, detection, patch, backup integrity, overlay, marketplace provenance, install metadata and release state without secrets, repairs or fetches; 5 doctor and 4 CLI doctor tests pass |
| Polished control panel | `Ctrl`+`Shift`+`S` toggle, `Escape` close, busy/info/success/error toasts, signed "★ Sélection" badges, trust/signature badges, theme thumbnail gallery, explicit update-check state and offline diagnostics; generated panel JavaScript passes `new Function(js)` and overlay API tests |
| GitHub Pages landing page | `docs-site/` static assets and `.github/workflows/pages.yml` deploy the site at `https://zxldrok.github.io/StremioX/` |
| Phase 15 documentation | `docs/PHASE15_PRODUCT_POLISH.md` and `docs/MARKETPLACE_PUBLISHERS.md` record doctor, deterministic release, panel polish, site, signed curation and publisher rules |
| Published release and site | `CI` run `46220073588`, Pages run `46220280492` and Release run `46220346107` succeeded; `https://zxldrok.github.io/StremioX/` returned HTTP 200 with no console errors, and the public one-liner installed `0.2.1` in an isolated `APPDATA`/`LOCALAPPDATA`/bin/install root with user `PATH` unchanged |
| Static PowerShell completion | `stremiox completion powershell` (alias `pwsh`) prints an offline `Register-ArgumentCompleter` script for commands, subcommands, flags and literal values; six static/CLI tests plus a Windows `TabExpansion2` regression test pass, and manual QA confirmed real suggestions |
| Published v0.2.2 | Tag `v0.2.2` on `85d4665`; CI runs `46259909098` and `46260405861` and Release run `46260632385` succeeded; the release has exactly the ZIP and sidecar, API and downloaded digests match the deterministic local build, notes are in English, and the public one-liner installed `0.2.2` in isolation with user `PATH` unchanged |
| Published v0.3.0 | Tag `v0.3.0` on `988753f`; Release run `46268380334` succeeded; release ID `462377752` contains exactly the ZIP and sidecar, API and downloaded digests match the deterministic local build, English notes are applied, and the public one-liner installed `0.3.0` in isolation with checksum verification, shim, completion and user `PATH` unchanged |
| Published v0.4.0 | Tag `v0.4.0` on `1f2e3be`; Release run `46276300033` succeeded; release ID `RE_kwDOV_q_Cs4bkDTe` contains exactly the ZIP and sidecar, API and downloaded digests match the deterministic local build, English notes are applied, and the public one-liner installed `0.4.0` in isolation with checksum verification, shim, completion and user `PATH` unchanged |
| Published v0.4.1 | Tag `v0.4.1` on `abdf1dc`; Release run `46280470524` succeeded; release ID `RE_kwDOV_q_Cs4bkKoP` contains exactly the ZIP and sidecar, API and downloaded digests match the deterministic local build, curated English notes are applied, and the public one-liner installed `0.4.1` in isolation with checksum verification, shim, completion, path diagnostics, unchanged user `PATH` and unchanged real data/shim |
| Published v0.4.2 | Tag `v0.4.2` on `5f12da6`; Release run `46284432131` succeeded; release ID `RE_kwDOV_q_Cs4bkRjC` contains exactly the ZIP and sidecar, API and downloaded digests match the deterministic local build, curated English notes are applied, and the downloaded archive installed `0.4.2` in isolation with checksum verification, shim, completion, path diagnostics, unchanged user `PATH` and no use of the real install root |
| Default community addon library | 12 projects under `community-addons/`: 7 CSS-only themes and 5 widget extensions, all included in the built-in signed catalog and pinned to exact repository bytes. All 12 passed `marketplace publish validate`, and `pnpm validate:catalog` verified every entry, hash and manifest |

Current totals after all phases: `pnpm test` → **144 tests, 141 passed, 3 skipped** (core 5, detector 14, themes 11, extensions 14, backup 12 pass + 2 skip, marketplace 41 pass + 1 skip, overlay 15, patcher 8, doctor 5, cli 16). All three skips are Windows `EPERM` on file-symlink creation in tests; junction/hardlink cases are covered and rejected. These totals are engineering checks only; the product remains beta and not functional for everyday use.

Version `0.4.2` is published at https://github.com/Zxldrok/StremioX/releases/tag/v0.4.2. Its archive SHA-256 is `7e9ef270edc509977788acf2028172ef6b0762e446baa6953104d458cef486f2` and its sidecar SHA-256 is `10c37a8b9ca7231456ed95d7aaab3e436eac4ff68196caa2faaa92ca61632f19`; the GitHub API digests and freshly downloaded asset digests both match the deterministic local build. Two consecutive `pnpm release:pack` runs produced the same digest, `pnpm validate:release --tag v0.4.2` passed for both the local and downloaded archives, Release run `46284432131` succeeded, and curated English release notes are applied. The downloaded public archive installed `0.4.2` in an isolated `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, bin, temp and install root with checksum verification, shim creation, `completion powershell` available, `marketplace sources paths` resolving inside the isolated appdata, and user/process `PATH` and the real install root untouched. This release ships the centralized Stremio Shell runtime detection fix. The `v0.4.1` checksums below remain the evidence for the previous release.

Version `0.4.1` is published at https://github.com/Zxldrok/StremioX/releases/tag/v0.4.1. Its archive SHA-256 is `901cdbf9b1f792642986fdac279cc510c55dfb136164f967ff985f1a441fb614` and its sidecar SHA-256 is `bb7391c871423085dc265786d24fff59468269953333ce9561edc5ca193254ec`; the GitHub API digests and freshly downloaded asset digests both match the deterministic local build. Two consecutive `pnpm release:pack` runs produced the same digest, `pnpm validate:release --tag v0.4.1` passed, Release run `46280470524` succeeded, and curated English release notes are applied. The public one-liner installed `0.4.1` in an isolated `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, bin, temp and install root with checksum verification, shim creation, `completion powershell` available, `marketplace sources paths` resolving inside the isolated appdata, and user/process `PATH`, real marketplace sources and the real `0.4.0` shim unchanged. This release ships the marketplace source persistence diagnostics fix. The `v0.4.0` checksums below remain the evidence for the previous release.

Version `0.4.0` is published at https://github.com/Zxldrok/StremioX/releases/tag/v0.4.0. Its archive SHA-256 is `b6d4c8cd4fb81e5111ed5c1b63ebb1f4d459f51bd308f2cb67e099ca3d8bd011` and its sidecar SHA-256 is `e0e95ecbb68cb3903743010f6a466bedf1bad003e1c181aad4b6e60b453928e0`; the GitHub API digests and freshly downloaded asset digests both match the deterministic local build. Two consecutive `pnpm release:pack` runs produced the same digest, `pnpm validate:release --tag v0.4.0` passed, Release run `46276300033` succeeded, and curated English release notes are applied. The public one-liner installed `0.4.0` in an isolated `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, bin, temp and install root with checksum verification, shim creation, `completion powershell` available, and user/process `PATH` and real StremioX local data unchanged after uninstall. This release bundles the 12 default community addons in the signed catalog. The `v0.3.0` checksums below remain the evidence for the previous release.

Version `0.3.0` is published at https://github.com/Zxldrok/StremioX/releases/tag/v0.3.0. Its archive SHA-256 is `8b6f5f2e0466d68d3006221d0533238262eb72e170d03ae4c7d8cfd998bac7f5` and its sidecar SHA-256 is `8d54da8e40191894dbe7757c57b9c26b19fba684db29211230a074b51bd687fb`; the GitHub API digests and the digests of freshly downloaded assets both match the deterministic local build. Two consecutive `pnpm release:pack` runs produced the same digest, `pnpm validate:release --tag v0.3.0` passed, Release run `46268380334` succeeded, and English release notes are applied. The public one-liner installed `0.3.0` in an isolated `APPDATA`, `LOCALAPPDATA`, bin, temp and install root with checksum verification, shim creation, `completion powershell` available, and user/process `PATH` and real StremioX local data unchanged after uninstall. The `v0.2.2` checksums below remain the evidence for the previous release.

Version `0.2.2` is published at https://github.com/Zxldrok/StremioX/releases/tag/v0.2.2. Its archive SHA-256 is `e04e568fd566c2242101a225c83602e6557916096fa3283cb220a6a5154b4f5f` and its sidecar SHA-256 is `5b4d656ee15f0d18b64afbdd1401f1b485accf5761fbfbbe0d9b70ceef944506`; the GitHub API digests and the digests of freshly downloaded assets both match the deterministic local build. The `v0.2.1` checksums below remain the evidence for the previous release.

Published v0.2.1 archive SHA-256: `71c68efa68403aad9293f4a16b7b4f29b20040b11b96db9f318563634bb9ed92`. Published sidecar SHA-256: `e0a5d13a02624ba3fb49a69f5937581968696b575d8e4c9b166ae63738a9db48`. The CI-built asset digest matched the deterministic local build; the release has exactly the ZIP and its `.sha256` sidecar.

## Not implemented

- Any mutation of Stremio installation files
- Ratings, download counters, in-app GitHub authentication, or external marketplace/template repositories; their local scaffolds are ready, and no fake data or credential prompt substitutes for them

## Safety status

- **No Stremio installation files or real shortcuts were modified.**
- **No Stremio user data, accounts, library, or credentials were accessed.**
- Detection and backup creation are read-only with respect to Stremio.
- The overlay binds only `127.0.0.1`; the proxy transports official UI traffic without inspecting or persisting account, library, or credential payloads.
- Overlay control endpoints are protected by a token stored in `%APPDATA%\StremioX\overlay\overlay-state.json`.
- Themes are CSS-only; manifests reject path traversal, JavaScript files, missing compatibility declarations, and hash mismatches.
- Theme enable/disable writes only `%APPDATA%\StremioX\state.json`; theme uninstall requires `--confirm` and keeps the package in `.trash`.
- Extensions may request only `badge`, `notice`, or `style-css`; unknown permissions are rejected.
- Extension source cannot use network APIs, storage APIs, cookies, `eval`, `Function`, `importScripts`, direct `postMessage`, or parent/top/window document and location access.
- Extension code runs in a hidden iframe with `allow-scripts` only and a CSP that blocks connections, images, forms, navigation targets, plugins, nested frames, and external scripts.
- Extension enable/disable writes only `%APPDATA%\StremioX\state.json`; uninstall requires `--confirm` and keeps the package in `.trash`.
- No real `%APPDATA%\StremioX\extensions` directory or `%APPDATA%\StremioX\state.json` was created by extension testing.
- Restore is guarded by: backup verification, explicit `--confirm`, a running-process check repeated before every write, hash checks, a managed-target allowlist, and an automatic pre-restore safety backup. Non-Windows hosts refuse restore/patching instead of assuming Stremio is closed.
- Backup allowlist entries are canonicalised with `realpath` before comparison with `realpath`-resolved targets, so Windows 8.3 short paths (`RUNNER~1`) and long paths do not produce false rejections. This was verified after GitHub Actions failed on the runner's short `TEMP` path.
- The isolated CLI restore test used a temporary `APPDATA` and a temporary target file. It did not touch Stremio or real shortcuts.
- The overlay proxy forwards only an allowlist of headers, strips credentials/cookies/forwarding headers, enforces request/response timeouts, and rejects a self-loop only when host **and** port match the listener (the legitimate `127.0.0.1:11470` → `127.0.0.2:11470` path remains available).
- Overlay source URLs are HTTPS-only by default, redirects are not followed, and cached assets are byte/quota limited, hash-verified, and single-flight.
- Theme/extension install rejects symlinks, junctions, and hardlinks; a single invalid enabled package is skipped without dropping the other packages' CSS/JS. Composed CSS neutralizes `@import` and network `url()` values.
- Extension frames require `event.origin === "null"`, a per-frame nonce, an exact `event.source`, and a transferred `MessagePort`; they are destroyed on any navigation or protocol violation.
- The marketplace fetches catalog documents only on explicit `sources refresh` (HTTPS-only, redirect-revalidated, timeout and byte limited); browsing uses verified cached snapshots and `catalogs/local.json` remains authoritative. Install/update may download package bytes from a cached entry's verified `files` map. Every package requires complete SHA-256 hashes, remote bytes are verified before staging and commit, decisions are appended to an append-only JSONL audit log, and installation/removal is delegated to the existing theme/extension APIs.
- Remote trust is pinned locally in `catalogs/sources.json`; catalogs cannot self-declare `verified`, and a signature threshold of distinct pinned Ed25519 keys is enforced.
- A failed refresh leaves cached snapshots unchanged. Removing or disabling a source removes its catalog from the effective view; source removal purges its cached snapshot. Default install/update remain local-only unless `--source` is supplied.
- Phase 13 CLI smoke tests used isolated environment variables and did not contact a catalog URL; deterministic marketplace tests inject a fetcher.
- Release assets are strictly name-matched (`stremiox-<version>-windows-x64.zip` plus `.sha256`); a missing or mismatched sidecar stops installation or update before any extraction.
- The installer uninstaller refuses non-StremioX directories and protected Windows paths, and honors `-SkipPath` so isolated tests never touch the real user `PATH`.
- Applied self-update verifies both the sidecar filename and the archive SHA-256, re-runs the bundled installer with `-SkipPath -SkipStremioDetection -SkipApply`, and preserves the portable runtime.
- The integrated panel is generated into the trusted `/stremiox/inject.css` and `/stremiox/inject.js` assets; its API requires `x-stremiox-token`, and media/theme previews are isolated (blob URLs and `sandbox=""` iframe).
- Isolated Phase 14 validation used temporary install, bin, temp, `APPDATA` and `LOCALAPPDATA` directories. No real Stremio installation file, shortcut, account, library, credential, user `PATH` or user StremioX state was modified.
- `doctor` and source audits are strictly read-only, use injected state, never open sockets or fetch by themselves, and emit no tokens, credentials, key material or file contents. The panel doctor route is offline-only and never returns the loopback token.
- The `featured` badge exists only inside the signed catalog document; no unsigned local override can mark a package as featured. Marketplace installs and updates remain local unless `--source` is explicitly supplied.
- Release archives are deterministic and include `MANIFEST.json`; signed marketplace bytes are excluded from text normalization, and validation checks exact coverage, sizes and digests before publication.
- Phase 15 tests used temporary `APPDATA`, `LOCALAPPDATA`, install, bin and temp directories. A briefly misordered test-helper argument wrote a diagnostic catalog into the real `%APPDATA%\StremioX\marketplace`; the directory was inspected, removed, and the helper fixed before re-running tests. Subsequent runs confirmed it remains absent; no Stremio file, shortcut, account, library or credential was touched.
- The generated PowerShell completer is static and offline: it never invokes `stremiox`, opens a socket, reads StremioX state, writes `$PROFILE` or emits URLs, tokens, credentials or key material. Users opt in explicitly by saving and dot-sourcing the script; the CLI never writes it automatically. Phase 16 parser and `TabExpansion2` tests used temporary files and did not modify a real profile.
- The published `v0.2.2` one-liner was verified with isolated `APPDATA`, `LOCALAPPDATA`, install, bin and temp directories: release `v0.2.2`, checksum verified, shim created, CLI reported `0.2.2`, `completion powershell` was available, and user/process `PATH` and real StremioX local data were unchanged after uninstall.
- The published `v0.3.0` one-liner was verified with isolated `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, install, bin and temp directories: release `v0.3.0` selected from the public API, checksum verified, shim created, CLI reported `0.3.0`, `completion powershell` emitted the offline completer, and user/process `PATH` and real StremioX local data were unchanged after uninstall.
- The published `v0.4.0` one-liner was verified with the same isolation: release `v0.4.0` selected from the public API, checksum verified, shim created, CLI reported `0.4.0`, `completion powershell` emitted the offline completer, bundled uninstaller removed the isolated install and shim, and user/process `PATH` and real StremioX local data were unchanged.
- The 12 default community addons use only CSS or the existing `badge`, `notice` and `style-css` permissions. Their 62 files are byte-pinned with `-text` and SHA-256, all 12 local validator runs passed, and all 12 entries are now in the Ed25519-signed built-in catalog. They are available to install explicitly; none is auto-installed or auto-enabled.
- Community submission validation accepts only four descriptor fields and requires an immutable GitHub commit SHA or matching version tag. The same strict raw-URL parser now governs local CLI validation and GitHub PR validation; ports, credentials, query strings, fragments, encoded segments and mutable refs are rejected. Redirects are revalidated against the same base, every file is SHA-256 checked with a streaming byte cap before staging, uppercase digests are normalized, and duplicate or older versions are rejected against the last signed catalog. Cross-submission conflicts are rejected in one run. Generated catalog entries carry the public workflow URL when publication runs in Actions. No GitHub token, password, private key or user path is requested or accepted by the application. The signing key used by the central repository's published workflow exists only as an Actions secret; publication verifies against the committed public key.
- Generated creator templates and the seeded signed catalog are marked `-text` in `.gitattributes` so Windows checkouts preserve the exact bytes and SHA-256 hashes. `git check-attr` confirms text conversion is disabled for both; both official templates revalidate at `v1.0.0` after the change.
- Community submission tests inject deterministic fetchers and use temporary directories; the `v1.0.0` template projects validate at `theme/template-theme` and `extension/template-extension` with real bytes and hashes. No external marketplace or template repository was created and no submission was opened; the validated work itself was released as `v0.3.0` and the default addon catalog as `v0.4.0` only after these checks passed.

## Commands used for verification

```powershell
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm cli -- --help
pnpm cli -- --version
pnpm cli -- detect
pnpm cli -- detect --json
node --import tsx packages\cli\src\index.ts backup create --label smoke --json
node --import tsx packages\cli\src\index.ts backup list
node --import tsx packages\cli\src\index.ts backup verify <id>
node --import tsx packages\cli\src\index.ts backup create --path <temp-file> --json
node --import tsx packages\cli\src\index.ts backup restore <id> --confirm --json
node tools\validate-webui.mjs
pnpm validate:overlay
node --import tsx packages\cli\src\index.ts apply --strategy managed-launcher --webui-url http://127.0.0.1:43170/ --confirm --json
node --import tsx packages\cli\src\index.ts status --json
node --import tsx packages\cli\src\index.ts remove --confirm --json
node --import tsx packages\cli\src\index.ts overlay start --port 11479 --backend-port 11471 --json
node --import tsx packages\cli\src\index.ts overlay status --json
node --import tsx packages\cli\src\index.ts overlay stop --json
node --import tsx packages\cli\src\index.ts themes list --json
node --import tsx packages\cli\src\index.ts themes install examples\themes\violet-accent --json
node --import tsx packages\cli\src\index.ts themes enable violet-accent --json
node --import tsx packages\cli\src\index.ts themes disable violet-accent --json
node --import tsx packages\cli\src\index.ts themes uninstall violet-accent --confirm --json
node --import tsx packages\cli\src\index.ts extensions list --json
node --import tsx packages\cli\src\index.ts extensions install examples\extensions\badge-note --desktop-version 4.4.181 --shell-version 4.4.183 --ui-build d81e11 --json
node --import tsx packages\cli\src\index.ts extensions enable badge-note --json
node --import tsx packages\cli\src\index.ts extensions list --json
node --import tsx packages\cli\src\index.ts extensions disable badge-note --json
node --import tsx packages\cli\src\index.ts extensions uninstall badge-note --confirm --json
node --import tsx packages\cli\src\index.ts extensions list --json
node tools\smoke-marketplace.mjs
node --import tsx packages\cli\src\index.ts marketplace browse --json
node --import tsx packages\cli\src\index.ts marketplace show violet-accent --json
node --import tsx packages\cli\src\index.ts marketplace sources list --json
node --import tsx packages\cli\src\index.ts marketplace sources add-default --confirm --json
node --import tsx packages\cli\src\index.ts marketplace sources list --json
node --import tsx packages\cli\src\index.ts marketplace overview --json
node --import tsx packages\cli\src\index.ts marketplace browse --scope local --json
node --import tsx packages\cli\src\index.ts marketplace install violet-accent --confirm --desktop-version 4.4.181 --shell-version 4.4.183 --ui-build d81e11 --json
node --import tsx packages\cli\src\index.ts marketplace update violet-accent --check --json
node --import tsx packages\cli\src\index.ts marketplace update violet-accent --confirm --json
node --import tsx packages\cli\src\index.ts marketplace remove violet-accent --confirm --json
pnpm release:pack
powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File install.ps1 -Uninstall
node --import tsx packages\cli\src\index.ts install --strategy managed-launcher --no-overlay --confirm --json
node --import tsx packages\cli\src\index.ts uninstall --confirm --json
node --import tsx packages\cli\src\index.ts update --check --json
pnpm validate:catalog
pnpm release:pack
pnpm validate:release
pnpm validate:release --tag v0.4.0
pnpm cli -- doctor --offline --json
pnpm cli -- marketplace sources audit --json
pnpm cli -- completion powershell
pnpm cli -- completion pwsh
pnpm cli -- completion --help
powershell -NoProfile -ExecutionPolicy Bypass -File %TEMP%\opencode\stremiox-completion-qa.ps1
pnpm cli -- marketplace publish info --json
pnpm cli -- marketplace publish template <directory> --kind theme --id <id> --name <name> --author <author> --author-url https://github.com/<owner> --repository https://github.com/<owner>/<repo>
pnpm cli -- marketplace publish validate <directory> --raw-base https://raw.githubusercontent.com/<owner>/<repo>/v1.0.0/ --json
pnpm validate:catalog:signature
pnpm validate:submission --all
node tools\validate-creator-submission.mjs --all --json
node tools\build-community-catalog.mjs --root templates\stremiox-marketplace --output <temp-file> --json
node tools\verify-catalog-signature.mjs templates\stremiox-marketplace\catalog\catalog.json templates\stremiox-marketplace\catalog\public-key.pem community-2026
pnpm --filter @stremiox/overlay test
node %TEMP%\opencode\stremiox-selfupdate-test.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File %TEMP%\opencode\stremiox-isolated-install-test.ps1
```

All CLI smoke commands used a temporary `APPDATA` / `LOCALAPPDATA` / `USERPROFILE` / `TEMP` / `TMP`. `tools/smoke-marketplace.mjs` creates the local fixture inside that isolated root before the marketplace commands run.
