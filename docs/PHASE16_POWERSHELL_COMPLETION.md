# Phase 16 — static PowerShell completion

Last updated: 2026-11-29

## Scope

Phase 16 adds a single local CLI feature: `stremiox completion powershell` (alias `pwsh`). It prints a PowerShell `Register-ArgumentCompleter` script to `stdout` for commands, subcommands, flags and literal option values. No existing component is replaced: detector, backup/restore, patcher, loopback overlay/proxy, themes, extensions, marketplace, doctor and installer keep their responsibilities.

`STREMIOX_VERSION` in `@stremiox/core` is the single source of truth and is now `0.2.2`; every workspace package is aligned with it. Version `0.2.2` adds completion on top of the previously published `v0.2.1`, whose checksums remain recorded in `docs/PHASE15_PRODUCT_POLISH.md`.

## 1. Command surface

- `stremiox completion powershell` prints the generated script.
- `stremiox completion pwsh` is an identical alias.
- `stremiox completion --help` prints usage without emitting the script.
- An unsupported shell or an extra argument exits with code `2` and a clear message.
- `--help` now lists the command and removes the stale "doctor planned" entry.

## 2. Generated completer

- The script defines static `Commands`, `Subcommands`, `Flags` and `Values` maps in `packages/cli/src/completion.ts`.
- `Register-ArgumentCompleter -Native -CommandName 'stremiox'` resolves the command path from the token list, then suggests:
  - root commands and subcommands (`back` → `backup`, `marketplace sour` → `sources`),
  - flags for the resolved command (`doctor --o` → `--offline`),
  - literal values for known flags (`apply --strategy man` → `managed-launcher`, `marketplace browse --kind ` → `theme`, `extension`).
- Aliases are complete: `themes`/`theme`, `extensions`/`extension`, `marketplace`/`market`, and `market sources`/`marketplace sources`.
- Every known command path is included in `Commands`, including leaf commands without subcommands such as `doctor`, `detect`, `apply` and `status`. This is required for their flags to complete; resolution based only on the subcommand map left those commands at the root key.
- The script is generated from the same version constant as the CLI, so its header always reports the running version.

## 3. Offline and privacy guarantees

- The generated script never invokes `stremiox`, opens a socket, reads StremioX state, writes `$PROFILE` or modifies any file. It only calls `StartsWith` on its own in-memory string tables.
- Completion data is literal CLI metadata: no account, library, credential, token, key material, URL, network command or file path is emitted.
- Enabling the completer is explicit and user-controlled: save the output to a `.ps1` file and dot-source it from a shell or profile of the user's choosing. The CLI never writes it automatically.

```powershell
stremiox completion powershell | Set-Content -Encoding UTF8 (Join-Path $HOME 'Documents/WindowsPowerShell/stremiox.completion.ps1')
. (Join-Path $HOME 'Documents/WindowsPowerShell/stremiox.completion.ps1')
```

## Validation evidence

- `pnpm build` and `pnpm typecheck` pass across all workspace packages.
- `pnpm --filter @stremiox/cli test` passes: **13 tests, 13 passed**. Six completion tests cover the command surface, static/offline output, alias equality, invalid input, help and the Windows PowerShell parser. A further regression test drives `TabExpansion2` inside `powershell.exe` and asserts real suggestions for commands, subcommands, flags and values.
- Manual Windows PowerShell `TabExpansion2` QA confirmed the same results: `stremiox back` → `backup`, `stremiox marketplace sour` → `sources`, `stremiox apply --strategy man` → `managed-launcher`, `stremiox doctor --o` → `--offline`, `stremiox completion pow` → `powershell`, `stremiox marketplace browse --kind ` → `theme`, `extension`. PowerShell 5.1 does not invoke native completers for the bare `-` or `--` token; one extra character (`--o`) is enough, and this is an engine limitation rather than a completer defect.
- Output assertions reject `Invoke-WebRequest`, `iwr `, `curl`, `https://`, GitHub token prefixes and private-key markers.
- No real `$PROFILE`, Stremio installation file, shortcut, account, library, credential or user `PATH` was modified during Phase 16. Parser and `TabExpansion2` tests use temporary directories and the generated script in memory or from a temporary file.
- Full validation for the `0.2.2` source tree passed: `pnpm build`, `pnpm typecheck`, `pnpm test` (**113 tests, 110 passed, 3 skipped**), `pnpm validate:catalog`, `pnpm release:pack` and `pnpm validate:release`. Two consecutive `pnpm release:pack` runs produced the identical SHA-256 `e04e568fd566c2242101a225c83602e6557916096fa3283cb220a6a5154b4f5f` for `stremiox-0.2.2-windows-x64.zip` (372 entries, `MANIFEST.json` covering 371 files). The release was published at https://github.com/Zxldrok/StremioX/releases/tag/v0.2.2 by workflow run `46260632385` with exactly the ZIP (sidecar SHA-256 `5b4d656ee15f0d18b64afbdd1401f1b485accf5761fbfbbe0d9b70ceef944506`) and its `.sha256` sidecar; API and downloaded digests matched the local build. English release notes were applied, and the public one-liner installed `0.2.2` in an isolated environment with completion available and user `PATH` unchanged.
