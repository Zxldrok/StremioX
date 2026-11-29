# Phase 11 — local marketplace

Status: **implemented (offline/local catalog only)**. This phase adds a verification-first marketplace layer without touching the real Stremio installation, fetching remote catalogs, or bypassing the existing theme/extension APIs.

## 1. Scope

- New package: `@stremiox/marketplace` (depends on `core`, `themes`, `extensions`, `detector`; never on `cli`, `overlay` or `patcher`).
- All state lives under `%APPDATA%\StremioX\marketplace\`.
- Remote sources are representable as metadata only. `sources refresh` is an explicit offline no-op; no URL is ever fetched, including loopback URLs.
- Installed packages are still installed with `installTheme` / `installExtension` and removed with `uninstallTheme` / `uninstallExtension`. The marketplace never writes theme/extension state directly.

## 2. State layout

```text
%APPDATA%\StremioX\marketplace\
  catalogs\local.json          # local catalog (version 1)
  catalogs\sources.json        # recorded remote source metadata, never fetched
  installed.json               # installed records + detector-shaped compatibility context
  audit-log.jsonl              # append-only JSONL audit entries
  packages\
    theme\<id>@<version>\       # verified local package directory
    extension\<id>@<version>\
```

All JSON state is written through core `atomicWriteJson`. The audit log is opened in append mode and never rewritten.

`installed.json` stores `context.shellVersion` and `context.uiBuild` (the detector-shaped compatibility context) plus one record per installed id: `id`, `kind`, `version`, `source`, `digest`, `packagePath`, `installedAt`.

## 3. Catalog entry schema

Every entry in `catalogs/local.json` must include:

| Field | Meaning |
| --- | --- |
| `kind` | `theme` or `extension` |
| `id`, `name`, `version` | Safe lowercase slug, display name, stable `x.y.z` version |
| `author`, `description`, `publisher`, `license`, `homepage`, `category`, `changelog` | Metadata (nullable strings where optional) |
| `publishedAt` | ISO timestamp |
| `size` | Declared byte size (0–64 MiB) |
| `trust` | `local`, `community` or `verified` (metadata only; no signature is verified in phase 11) |
| `screenshots[]` | Safe relative image paths **inside the package directory**; resolved to local files by `show` |
| `integrity` | Map of relative path to `sha256:<hex>` (bare lowercase SHA-256 is also accepted); unknown algorithms are rejected |
| `compatibility` | `stremioShellRange`, `stremioUiBuild`, `serverHash`; must match the package manifest |
| `dependencies[]` | `{ id, kind, version }` references; manifest `requires` are added automatically |
| `source` **or** `localDirectory` | Exactly one. `source` is a relative POSIX path under the marketplace home; `localDirectory` may be absolute only if it stays inside that home |

The catalog rejects duplicate `(kind,id,version)` entries, duplicate ids across kinds, unsafe ids, path traversal, absolute/traversal sources, malformed dates, unknown trust levels and unknown integrity algorithms. Package validation re-parses `manifest.json` with the existing theme/extension manifest parsers, verifies every declared file and screenshot hash before copying, rejects symlinks/junctions, and runs the existing compatibility helpers.

## 4. Commands

```text
stremiox marketplace browse [--kind theme|extension] [--json]
stremiox marketplace show <id> [--json]
stremiox marketplace install <id> [--version <x.y.z>] --confirm [--shell-version <x.y.z>] [--ui-build <id>] [--json]
stremiox marketplace update <id> [--check] [--version <x.y.z>] --confirm [--shell-version <x.y.z>] [--ui-build <id>] [--json]
stremiox marketplace remove <id> --confirm [--json]
stremiox marketplace sources list [--json]
stremiox marketplace sources add <name> <url> --confirm [--json]
stremiox marketplace sources remove <name> --confirm [--json]
stremiox marketplace sources refresh [--json]
```

`market` is an alias for `marketplace`. All commands use `emitOperation`, stable exit codes (`0` ok, `2` cancelled, `3` incompatible/needs-backup, `1` error) and emit an `OperationResult` envelope in `--json` mode. Mutating commands require `--confirm`; `update --check` and `sources refresh` are strictly read-only. Source URLs must be `https:` with no embedded credentials; `http:` (including loopback), `file:` and other schemes are rejected.

Compatibility context is resolved in this order: explicit CLI options, then `installed.json`. Live Stremio detection is not performed by the marketplace; this keeps phase 11 fully offline and avoids touching the real installation.

## 5. Operation flows

- **install:** confirm → select catalog entry → resolve context → validate target and dependencies (manifest, hashes, screenshots, compatibility, safe source) → install dependency-first via existing installers → update `installed.json` → append accepted audit entry. A partial install is rolled back with the uninstall APIs.
- **update --check:** compare installed version with the newest catalog version; no writes, no audit entry.
- **update:** verify the target and all dependencies first → uninstall the old version through the package API (its `.trash` copy is retained) → install the new version → append an accepted audit entry. If installation fails, the old version is re-installed from its recovery directory, `installed.json` is restored and a `rolled-back` audit entry is appended.
- **remove:** confirm → call `uninstallTheme` / `uninstallExtension` → drop the installed record → append an accepted audit entry. `.trash` recovery is preserved by the underlying API.
- **sources refresh:** returns `{ fetched: 0, updated: 0, offline: true, reason }`; the recorded URLs are not contacted.

Every rejected mutation appends an audit entry with `decision: "rejected"` and the reason. Accepted entries record `source`, a digest of the catalog descriptor and the decision.

## 6. Tests

`pnpm --filter @stremiox/marketplace test` runs node:test suites covering:

- catalog validation (required fields, duplicate ids across kinds, unsafe ids/paths, unknown integrity algorithms, trust values);
- browse filtering and `show` metadata/local screenshot resolution;
- integrity verification and tamper rejection before mutation;
- install happy path with dependency ordering, extension install, confirmation gate;
- compatibility rejection against detector-shaped context;
- removal with `.trash` recovery;
- update `--check` immutability, successful update, and failure rollback to the old version;
- append-only audit log shape;
- sources https-only validation, confirmation gate and offline no-op refresh;
- absolute/outside-root sources, path traversal, junction/symlink package directories and symlinked file checks.

## 7. Residual risks

- Existing install APIs refuse to overwrite an installed id, so `update` must call the uninstall API before installing the new version. The old package remains in `.trash` as recovery; enabled state disabled by uninstall is not automatically re-enabled.
- Trust levels are metadata only; signed remote catalog verification is intentionally deferred. No remote content is consumed in phase 11.
- `show` reports compatibility issues without failing, so an unknown detector context does not hide local package metadata.
- Windows file-symlink creation requires elevated privileges; that test is skipped on hosts where `symlink(..., "file")` returns `EPERM`. Directory junctions (the common Windows case) are tested and rejected.
- Audit entries are appended after a successful mutation; an audit write failure after install is reported but cannot undo the completed install.
