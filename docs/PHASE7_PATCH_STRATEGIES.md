# Phase 7 — reversible patch strategies

Status: launcher and shortcut argument strategies are implemented and tested. Local UI overlay assets are **not** implemented.

## 1. Implemented strategies

### `managed-launcher`

Creates a StremioX-owned launcher at:

```text
%APPDATA%\StremioX\launchers\StremioX.cmd
```

The launcher calls the detected official `stremio.exe` with:

```text
--webui-url=<validated local URL>
```

Safety properties:

- Only StremioX-managed state is created.
- If the launcher already exists, its bytes are backed up before replacement.
- URL validation accepts only `http://` or `https://` on `127.0.0.1` or `localhost`.
- Requires `--confirm`.
- Refuses to apply/remove while `stremio.exe` or `stremio-runtime.exe` is running.
- Writes an `active-patch.json` record.
- `remove` deletes the generated launcher or restores the backed-up original.

### `shortcut-arguments`

Modifies the `Arguments` field of a Windows `.lnk` shortcut after backing up the original file.

Safety properties:

- Requires an explicit `--shortcut <path>`.
- Reads the shortcut via PowerShell/WScript.Shell.
- Refuses shortcuts whose target is not `stremio.exe`.
- Preserves existing arguments and appends/replaces only `--webui-url=`.
- Verifies the changed arguments after applying.
- `remove` restores the exact previous argument string from the active patch record.

## 2. CLI examples

```powershell
stremiox apply --strategy managed-launcher --webui-url http://127.0.0.1:43170/ --confirm
stremiox status
stremiox remove --confirm
```

```powershell
stremiox apply --strategy shortcut-arguments --shortcut "C:\path\to\Stremio.lnk" --webui-url http://127.0.0.1:43170/ --confirm
stremiox remove --confirm
```

All apply/remove commands support `--json`.

## 3. Explicit limitation

These strategies change **launch arguments only**. They do not provide a UI at the supplied URL. A real UI server/overlay is still required.

The runtime validation in `docs/PHASE6_RUNTIME_VALIDATION.md` proved that the shell can load a local page, but a full local mirror of `shell-v4.4` must still solve:

- mirroring/proxying `blob.js`, `blob.css`, and `images/`;
- defining `window.initShellComm`;
- Stremio server CORS restrictions for the chosen origin.

Until that work is done, `apply` is a safe launch-configuration mechanism, not a complete customization layer.

## 4. Verified results

- `pnpm test`: 20/20 tests pass.
- Isolated CLI smoke test for `managed-launcher`:
  - apply: `ok`
  - status strategy: `managed-launcher`
  - remove: `ok`
  - status after remove: no active patch
- Isolated CLI smoke test for `shortcut-arguments`:
  - arguments after apply: `--existing=value --webui-url=http://127.0.0.1:43170/`
  - arguments after remove: `--existing=value`

Both CLI smoke tests used a temporary `APPDATA` and a temporary `.lnk`. No real Stremio shortcut or installation file was modified.

## 5. Files added

- `packages/patcher/`: package config, tsconfig, 10 source files, 1 test file.
- `packages/cli/src/index.ts`: `apply`, `remove`, and `status` commands.
- `packages/core/src/state.ts`: `readState` helper.
- This report.

## 6. Safety record

- No Stremio installation file was modified.
- No real Stremio shortcut was modified.
- No Stremio user data, account, library, or credential was accessed.
- Every mutation requires `--confirm`.
- Every mutation creates or uses a verified backup before changing an existing file.
- Real `%APPDATA%\StremioX\active-patch.json` was confirmed absent after the isolated tests.
