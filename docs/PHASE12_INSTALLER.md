# Phase 12a — one-command installer and global command

Status: implemented and verified on Windows with an isolated release fixture. No real Stremio files, real shortcuts, real user data, or the real user `PATH` were modified during validation.

## What changed

- `tools/build-release.mjs` produces `release/stremiox-<version>-windows-x64.zip` plus a `.sha256` sidecar. The archive contains the compiled workspace packages under `node_modules/@stremiox/*` and a `stremiox.mjs` entrypoint. The runtime has no external npm dependencies.
- `install.ps1` is the one-command installer:
  1. detects Stremio Desktop from the HKCU uninstall registry key and validates `stremio.exe` (read-only);
  2. resolves the latest GitHub release asset, or an explicit local/remote ZIP;
  3. verifies SHA-256 when a checksum is available;
  4. bootstraps a portable Node.js 22 runtime if the machine does not already have one;
  5. preserves an existing installation as `.backup-<timestamp>` instead of deleting it;
  6. creates `%LOCALAPPDATA%\StremioX\bin\stremiox.cmd` and optionally adds that directory to the user `PATH`;
  7. verifies `stremiox --version`;
  8. optionally runs `stremiox install --confirm` when Stremio was detected.
- `tools/uninstall.ps1` and `install.ps1 -Uninstall` remove the shim, the user `PATH` entry and the installed files. `%APPDATA%\StremioX` is kept by default; `-Purge` deletes it explicitly.
- The CLI now exposes `install`, `uninstall` and `update --check`:
  - `install` detects Stremio, picks the existing Start Menu shortcut when possible (otherwise the managed launcher), applies the reversible patch and starts the local overlay;
  - `uninstall` removes the active patch, restores its backup and stops the overlay;
  - `update --check` compares the local version to a GitHub release without downloading or applying anything. Applied updates are intentionally performed by re-running the installer.
- `packages/cli/test/cli.test.ts` adds automated CLI tests.

## Install

```powershell
iwr -useb https://raw.githubusercontent.com/Zxldrok/StremioX/main/install.ps1 | iex
```

Then, from any terminal:

```powershell
stremiox
stremiox detect --json
stremiox install --confirm
stremiox status --json
stremiox uninstall --confirm
stremiox update --check --json
```

## Test overrides

These are only for isolated validation; normal users never need them.

| Variable | Purpose |
| --- | --- |
| `STREMIOX_INSTALL_DIR` | Alternate install directory |
| `STREMIOX_BIN_DIR` | Alternate directory for the `stremiox` shim |
| `STREMIOX_TEMP` | Alternate staging root |
| `STREMIOX_SKIP_PATH=1` | Do not modify the user `PATH` |
| `STREMIOX_SKIP_STREMIO_DETECTION=1` | Skip the read-only detection step |
| `STREMIOX_SKIP_APPLY=1` | Install the CLI without customizing Stremio |
| `STREMIOX_RELEASE_ZIP` | Use a local release ZIP instead of GitHub |
| `STREMIOX_RELEASE_ZIP_URL` | Use an explicit remote ZIP URL |
| `STREMIOX_FORCE_NODE_BOOTSTRAP=1` | Exercise portable Node bootstrap |
| `STREMIOX_NODE_ZIP` / `STREMIOX_NODE_SHA256` | Local Node fixture for bootstrap tests |
| `STREMIOX_VERSION_URL` | Injectable release endpoint for `update --check` |

## Verification performed

- `pnpm release:pack` created 325 archive entries; PowerShell `Expand-Archive` read them and `node stremiox.mjs --version` returned `0.1.0`.
- `install.ps1` ran with an isolated install directory, isolated `APPDATA`/`LOCALAPPDATA`, a local release ZIP and `STREMIOX_SKIP_PATH=1`. SHA-256 was verified, the shim was created and `stremiox --version` returned `0.1.0`.
- `install.ps1 -Uninstall` removed the shim and install directory and kept the isolated StremioX state.
- `stremiox install --strategy managed-launcher --no-overlay --confirm --json` succeeded against the detected real Stremio while all writes were redirected to an isolated `APPDATA`; the generated launcher existed only in that temporary directory.
- `stremiox uninstall --confirm --json` removed that temporary launcher.
- `stremiox update --check --json` against an injected release response reported `0.1.0 → 9.9.9` and `updateAvailable: true`.
- `pnpm build`, `pnpm typecheck` and `pnpm test` pass with the new CLI tests.

## Known limits

- The user `PATH` branch is implemented but was not exercised against the real registry during validation; isolated runs used `STREMIOX_SKIP_PATH=1`.
- Applied self-update is deliberately delegated to re-running the installer, not to an in-place rewrite of a running CLI.
- The remote marketplace and the in-overlay management panel remain future phases; this phase only covers distribution and command ergonomics.
