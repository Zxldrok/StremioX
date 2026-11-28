# StremioX implementation status

Last updated: 2026-11-29

## Implemented and verified

| Feature | Evidence |
| --- | --- |
| pnpm TypeScript workspace with `core`, `detector`, `backup`, `overlay`, and `cli` packages | `pnpm install`, `pnpm build`, `pnpm typecheck` succeed |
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
| Local overlay server with HTML patching, asset allowlist, and SHA-256 cache | Overlay unit/integration tests pass; 33/33 repository tests pass after extensions |
| Loopback proxy with Stremio backend verification | End-to-end validation reports `/settings` → `200` via `127.0.0.2:11470` |
| Overlay CLI `start` / `status` / `stop` | Isolated CLI smoke test on port `11479` passed |
| Official shell end-to-end overlay validation | `pnpm validate:overlay` passed with real `stremio.exe` `4.4.181` |
| Token-protected overlay control endpoints | Health/shutdown requests require the generated state token |
| Optional `custom.css` / `custom.js` injection hooks | Unit/integration test confirms generated injection assets |
| `@stremiox/themes` package with validated CSS-only manifests | Theme unit tests pass; unsafe paths, missing compatibility, and bad hashes are rejected |
| Version/UI-build compatibility context | `overlay serve` refreshes shell `4.4.181` / UI build `d81e11`; isolated CLI smoke test verified `context.json` |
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
| Full repository validation after extensions | `pnpm build`, `pnpm typecheck`, `pnpm test` 33/33, and `pnpm validate:overlay` all pass |

## Not implemented

- `doctor`
- Marketplace commands
- Update checks
- Any mutation of Stremio installation files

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
- Restore is guarded by: backup verification, explicit `--confirm`, a running-process check, and an automatic pre-restore safety backup.
- The isolated CLI restore test used a temporary `APPDATA` and a temporary target file. It did not touch Stremio or real shortcuts.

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
node --import tsx packages\cli\src\index.ts extensions install examples\extensions\badge-note --shell-version 4.4.181 --ui-build d81e11 --json
node --import tsx packages\cli\src\index.ts extensions enable badge-note --json
node --import tsx packages\cli\src\index.ts extensions list --json
node --import tsx packages\cli\src\index.ts extensions disable badge-note --json
node --import tsx packages\cli\src\index.ts extensions uninstall badge-note --confirm --json
node --import tsx packages\cli\src\index.ts extensions list --json
```
