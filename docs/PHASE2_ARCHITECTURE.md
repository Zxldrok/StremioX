# Phase 2 — proposed modular architecture

Status: proposal. The modules and CLI commands described here are a design target; they are not claims of implemented functionality.

## 1. Design principles

1. **Customize the official app.** StremioX manages an overlay, launcher configuration, and optional local UI assets around the real `stremio.exe`.
2. **Reversibility first.** A mutation is not allowed until an immutable backup and restoration manifest exist.
3. **Fail closed.** Unknown versions, missing checksums, running Stremio processes, or incomplete manifests must abort the operation.
4. **No personal data.** The system detects installation files and launch configuration only. It does not read Stremio account, library, settings, or media-cache content.
5. **Version-aware.** Compatibility is pinned to detected Stremio shell/server versions and to the UI build being overlaid.
6. **Small trusted core.** Use Node.js/TypeScript with built-in modules wherever possible; third-party dependencies must be justified and reviewed.
7. **Observable.** Every state-changing operation writes a structured log entry and a machine-readable result.

## 2. Workspace layout

```text
StremioX/
  package.json                 # pnpm workspace root and scripts
  pnpm-workspace.yaml
  tsconfig.base.json
  .gitignore
  README.md
  docs/
    PHASE1_ANALYSIS.md
    PHASE2_ARCHITECTURE.md
  packages/
    core/
    detector/
    backup/
    patcher/
    themes/
    extensions/
    marketplace/
    cli/
  tests/
    fixtures/
```

Each package has its own `package.json`, `src/index.ts`, and tests. Packages communicate through exported TypeScript interfaces, not global state.

## 3. Modules

### `core`

Foundation services shared by every package.

- Typed paths and filesystem helpers using `node:fs/promises`.
- Atomic writes and directory copies with explicit collision rules.
- SHA-256 hashing and manifest verification.
- JSON schema-safe config/state loading and writing.
- Structured logger and redaction of sensitive/path-only information.
- Version comparison and compatibility range checks.
- Process checks for whether Stremio is running before mutation.
- Lockfile to prevent concurrent writes.
- Standardized result/error types such as `Ok`, `Cancelled`, `Incompatible`, `NeedsBackup`, and `RestorationRequired`.

### `detector`

Read-only discovery and validation of the official installation.

Detection order:

1. Windows uninstall registry keys:
   - `HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Stremio`
   - `HKLM` and `HKLM\SOFTWARE\WOW6432Node` uninstall enumerations.
2. Known install paths, including `%LOCALAPPDATA%\Programs\LNV\Stremio-4`.
3. Start Menu / desktop shortcut target resolution.
4. Running-process executable path, only if needed and without terminating anything.
5. Executable version metadata validation via PowerShell/Win32 version resource or a reviewed native equivalent.

Validation checks:

- `stremio.exe` exists.
- `server.js` exists.
- `stremio-runtime.exe` exists.
- Product/company metadata matches Stremio.
- Version parses as a stable `major.minor.patch`.
- Install root is not inside a StremioX-managed directory.
- Detected shell version and server version are recorded separately where possible.

Output: a `StremioInstallation` object containing paths, version, detection sources, and confidence. It must never include user library or account data.

### `backup`

Immutable snapshot and restore subsystem.

- Creates backups under `%APPDATA%\StremioX\backups\<stremio-version>-<timestamp>`.
- Backs up only files StremioX will mutate, such as shortcut targets, launcher wrapper files, and any explicitly managed overlay entrypoints.
- Records original bytes, hashes, timestamps, ACL-sensitive metadata where feasible, and a restore manifest.
- Verifies backups by rehashing before allowing apply.
- Supports `backup list`, `backup verify`, and `backup restore`.
- Never deletes the last valid backup automatically.
- Restore is idempotent and verifies the restored hash.
- Backup state is separate from user data and never includes `%APPDATA%\stremio` content.

### `patcher`

Applies and removes changes through explicit, selectable strategies.

Planned strategy interface:

```ts
interface PatchStrategy {
  id: string;
  supportedVersionRange: string;
  plan(installation, config): PatchPlan;
  apply(plan, backup): Promise<ApplyResult>;
  verify(plan): Promise<VerifyResult>;
  remove(plan, backup): Promise<RemoveResult>;
}
```

Initial strategies:

1. **`launcher-shortcut-webui-url`** — modify/replace only a StremioX-managed shortcut or launcher to pass `--webui-url=<local URL>`. Must back up the original shortcut/launcher first.
2. **`local-ui-overlay`** — host a managed local copy/generated entrypoint for the UI that is loaded by the official shell. Requires runtime validation from Phase 4 before implementation.
3. **`asset-injection`** — reserved, not implemented. Only to be considered if a verified, version-specific entrypoint is found.

A patch plan is always produced before mutation and includes exact source paths, destination paths, expected hashes, and rollback steps.

### `themes`

Theme package handling.

- Manifest fields: `id`, `name`, `version`, `author`, `stremioShellRange`, `stremioUiBuild`, `files`, `requires`, and optional `integrity`.
- CSS-only themes are preferred.
- Variable-based theming is preferred over brittle structural selectors.
- Themes must declare compatibility; unknown/missing compatibility is rejected by default.
- Multiple themes are composed in deterministic order and compiled into a single managed CSS asset.
- Selector validation should warn or reject when a required selector is absent in the known UI build.

### `extensions`

Extension package handling.

- Manifest fields: `id`, `name`, `version`, `permissions`, `entrypoint`, `stremioShellRange`, `stremioUiBuild`, `integrity`.
- Explicit permission model; initial permissions should be limited to capabilities StremioX itself can safely provide.
- No credential access, network interception of private data, arbitrary binary execution, or direct Stremio data access.
- Extensions run through a narrow API supplied by the overlay after runtime validation.
- Lifecycle: `install`, `enable`, `disable`, `update`, `uninstall`.
- Enabling/disabling changes only StremioX-managed state and does not mutate extension package files.

### `marketplace`

Catalog and installation source handling.

- Local catalog by default.
- Remote registry support is a later phase and must verify integrity before install.
- Catalog entries point to manifests and checksums, not arbitrary scripts without review.
- Offline-first operations: installed package metadata remains available without network access.
- Marketplace cannot bypass backup/compatibility checks.

### `cli`

Thin presentation layer over package APIs.

Commands are grouped by phase. Only commands listed as **implemented** in the README/status table are valid.

Planned command surface:

```text
stremiox --help
stremiox --version
stremiox doctor
stremiox detect
stremiox backup create|list|verify|restore
stremiox apply --strategy <id>
stremiox remove
stremiox status
stremiox themes list|enable|disable|install
stremiox extensions list|enable|disable|install
stremiox marketplace browse|install
stremiox update --check
```

Every command returns stable exit codes and structured `--json` output where applicable.

## 4. State and storage layout

StremioX-managed state lives under `%APPDATA%\StremioX`:

```text
%APPDATA%\StremioX\
  config.json
  state.json
  lock.json
  backups\
  cache\
  overlays\
  logs\
```

The project directory contains source code and tests only. StremioX does not write into `%APPDATA%\stremio` or the Stremio install root unless a separately approved patch strategy is implemented with a pre-flight backup.

Example state shape:

```ts
interface StremioXState {
  version: number;
  installationId: string;
  detectedStremioVersion: string;
  activeStrategyId: string | null;
  appliedAt: string | null;
  enabledThemes: string[];
  enabledExtensions: string[];
  lastBackupId: string | null;
}
```

## 5. Safety flow for any mutation

```text
detect
  -> validate version and paths
  -> check Stremio is not running
  -> read/create config and lock
  -> create/verify immutable backup
  -> build patch plan
  -> show/record plan
  -> apply to managed destinations
  -> verify hashes and launcher/URL configuration
  -> update state only on success
  -> on any failure: restore from backup and update state with failure record
```

No step may skip backup verification. A failed verification is a hard stop.

## 6. Compatibility model

Compatibility has three axes:

1. **Shell version** — detected `stremio.exe` version, e.g. `4.4.181`.
2. **Server version** — bundled `server.js` hash/version where derivable.
3. **UI build** — the exact remote or mirrored UI asset set used by the overlay.

A package that declares only `stremioShellRange` may be accepted for general CSS work, but JS extensions and selector-heavy themes must declare a UI build. This prevents a version mismatch from silently producing broken customizations.

## 7. Phased implementation map

- **Phase 3 — foundations:** workspace, TypeScript, core types, logging, paths, config/state, CLI skeleton.
- **Phase 4 — detection:** registry/path/shortcut/version detection and fixtures; `detect` and `doctor` only after tests pass.
- **Phase 5 — backup/restore:** immutable snapshots, verification, and restoration tests using temporary fixtures.
- **Phase 6 — launcher/local UI:** implement and test the least invasive apply strategy. Runtime validation is mandatory first.
- **Phase 7 — themes/extensions:** manifests, enable/disable, composition, and sandbox-safe extension API.
- **Phase 8 — marketplace:** local catalog first, signed/verified remote source later.
- **Phase 9 — documentation and release:** explicit verified/unimplemented status, installation guide, troubleshooting, and recovery guide.

## 8. Deferred or excluded designs

- Binary patching of `stremio.exe`, `server.js`, or Qt resources.
- Assumptions that Stremio is Electron or has an extractable ASAR entrypoint.
- Credential capture, account token access, library-database modification, or bypassing Stremio security.
- Automatic update of installed Stremio files by StremioX.
- Any CLI command advertised before it is implemented and tested.
