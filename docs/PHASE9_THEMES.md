# Phase 9 — version-aware CSS themes

Status: implemented and verified on 2026-11-29.

## Scope

This phase adds a CSS-only theme system on top of the Phase 8 overlay. It does not add JavaScript themes or remote theme sources; the local/offline marketplace is added in `docs/PHASE11_MARKETPLACE.md`. Themes change presentation only; they never alter Stremio installation files, account data, library data, or credentials.

## Implemented package

`@stremiox/themes` lives in `packages/themes` and exposes:

- strict manifest parsing (`schemaVersion`, identity, version, compatibility, files, dependencies, integrity);
- shell-version and UI-build compatibility checks;
- local installation into `%APPDATA%\StremioX\themes`;
- listing with validity, compatibility, and enabled state;
- enable/disable/uninstall with dependency-aware state updates;
- deterministic CSS composition in dependency order;
- recovery storage for uninstalled packages.

The overlay calls `composeEnabledThemeCss()` from `packages/overlay/src/customization.ts`. Composition order is:

1. StremioX badge CSS (unless the badge is disabled);
2. non-blocking issue comment, if any theme could not be composed;
3. enabled theme CSS in dependency-first order;
4. `%APPDATA%\StremioX\overlay\custom.css`;
5. `custom.js` remains a separate injection asset and is unchanged.

The CLI `overlay serve` refreshes `%APPDATA%\StremioX\themes\context.json` from the detected shell version and the active UI build. This keeps compatibility checks aligned with a Stremio update without touching Stremio itself.

## Manifest format

Example (`examples/themes/violet-accent/manifest.json`):

```json
{
  "schemaVersion": 1,
  "id": "violet-accent",
  "name": "Violet Accent",
  "version": "1.0.0",
  "author": "StremioX example",
  "description": "Presentation-only demo theme for the verified Stremio 4.4.181 UI build.",
  "stremioShellRange": ">=4.4.0 <=4.4.181",
  "stremioUiBuild": "d81e11",
  "files": {
    "css": ["theme.css"]
  },
  "requires": []
}
```

Rules:

- `schemaVersion` defaults to `1`; any other value is rejected.
- `id` is a lowercase slug of at most 64 characters and cannot be a reserved Windows name.
- `version` must be a stable `x.y.z` version.
- `stremioShellRange` is required and uses the existing `parseVersionRange` syntax. Missing or unknown compatibility is rejected.
- `stremioUiBuild` is optional for broad CSS tweaks, but when present it must exactly match the overlay UI build.
- `files.css` must contain at least one `.css` file. Only CSS and safe static asset extensions are allowed; JavaScript and HTML are rejected.
- Paths must be relative, forward-slash separated, and cannot contain traversal segments or reserved Windows names.
- `requires` may name other theme ids. Dependency cycles are rejected, and dependencies are composed before dependents.
- `integrity` is optional for legacy `themes install` (bare SHA-256 hex or `sha256:<hex>`). Installed copies are re-hashed when declared, and `list` marks a theme invalid if a declared hash no longer matches or no hashes exist. The Marketplace requires full integrity.
- Total enabled CSS is capped at 1 MiB. Network `@import` and `url()` values are neutralized during composition; relative and `data:` URLs still work.

## CLI commands

```text
stremiox themes list [--json]
stremiox themes install <directory> [--shell-version <x.y.z>] [--ui-build <id>] [--json]
stremiox themes enable <id> [--json]
stremiox themes disable <id> [--json]
stremiox themes uninstall <id> --confirm [--json]
```

`theme` is accepted as an alias for `themes`. Installing normally detects the real Stremio shell version but does not write to the Stremio installation. `--shell-version` and `--ui-build` override detection for offline or fixture-based use. Uninstall requires explicit confirmation and moves the package to `%APPDATA%\StremioX\themes\.trash` so a removal can be recovered manually.

Example isolated smoke sequence:

```powershell
pnpm cli -- themes list --json
pnpm cli -- themes install examples/themes/violet-accent --json
pnpm cli -- themes enable violet-accent --json
pnpm cli -- themes list --json
pnpm cli -- themes disable violet-accent --json
pnpm cli -- themes uninstall violet-accent --confirm --json
```

## Safety behavior

- Installation copies files only into StremioX-managed state; the source package is not modified.
- Installation refuses to overwrite an existing theme id.
- Compatibility failure, path traversal, unsupported file types, and integrity mismatch stop installation before any destination is created.
- Enable checks every dependency and rejects missing, invalid, cyclic, or incompatible themes.
- Disabling a theme also disables enabled themes that depend on it; enabling a theme activates missing dependencies in dependency-first order.
- State is written atomically through `@stremiox/core`. Uninstall rolls the state back if the managed package cannot be moved to recovery storage.
- Theme composition never mutates package files. If one enabled theme is invalid (or depends on an invalid theme), only that theme is skipped; the other enabled themes still compose in dependency order. The issue is reported in the generated CSS comment and CLI list output.
- No Stremio installation file, real shortcut, account, library, setting, or credential was read or written in this phase.

## Verification

Repository checks:

- `pnpm build` — passed for all 7 buildable workspace packages.
- `pnpm typecheck` — passed.
- `pnpm test` — 27/27 at this phase; final suite 85 tests (82 passed, 3 Windows symlink skips). Theme tests (9/9) cover parsing, path safety, dependency ordering/cycles, install/list/enable/compose/disable/uninstall/recovery, compatibility rejection, hash tampering, duplicate installs, id/path validation, CSS sanitization, symlink/hardlink refusal, integrity helpers, and degraded composition.
- `pnpm validate:overlay` — passed with real `stremio.exe` `4.4.181`; patched HTML, official `blob.css`/`blob.js`, both injection assets, loopback proxy, `/settings` 200 response, and window title were verified.
- Overlay integration test confirms enabled theme CSS appears before `custom.css` in `/stremiox/inject.css`.

CLI smoke test used a temporary `APPDATA`. It verified:

1. `themes list --json` returns an empty list before installation.
2. `themes install examples/themes/violet-accent --json` records shell `4.4.181` and UI build `d81e11` in `context.json`.
3. `themes enable violet-accent --json` updates `state.json` `enabledThemes`.
4. `themes list --json` reports `valid: true`, `compatible: true`, `enabled: true`.
5. Disable and `uninstall --confirm` restore an empty enabled list and place the package in `.trash`.

The temporary `APPDATA` was deleted afterward. No real Stremio state was modified.

## Known limitations

- JavaScript themes/extensions are intentionally unsupported here.
- Selector validation against the known UI build is not automated; compatibility is expressed by the manifest declaration.
- The local catalog is implemented in `docs/PHASE11_MARKETPLACE.md`; remote signed sources are still not implemented.
- There is no legacy `themes update` command; `marketplace update <id>` handles catalog packages, otherwise reinstalling requires uninstall first.
- CSS sanitization is a targeted filter, not a full CSS parser; unusual obfuscated forms may need additional hardening.

## Next step

Sandboxed local extensions are implemented in `docs/PHASE10_EXTENSIONS.md`, and the local marketplace catalog in `docs/PHASE11_MARKETPLACE.md`. The next step is `doctor` and global update checks.
