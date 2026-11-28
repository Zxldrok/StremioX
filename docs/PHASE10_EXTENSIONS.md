# Phase 10 — sandboxed extensions

Status: implemented and verified on 2026-11-29.

## Scope

This phase adds a narrow JavaScript extension system on top of the Phase 8 overlay and Phase 9 themes. Extensions are local packages only. They cannot contact the network, read Stremio data, access browser storage, evaluate generated code, or inject arbitrary DOM or script into the official UI's main world.

The supported actions are deliberately small:

- `badge` — set short text in the existing StremioX badge;
- `notice` — display a short temporary notification;
- `style-css` — contribute CSS to the generated injection stylesheet.

No Stremio installation file, real shortcut, account, library, setting, or credential is read or written by this phase.

## Implemented package

`@stremiox/extensions` lives in `packages/extensions` and exposes:

- strict manifest parsing with an explicit permission allowlist;
- shell-version and UI-build compatibility checks;
- local installation into `%APPDATA%\StremioX\extensions`;
- listing with validity, compatibility, enabled state, and permissions;
- enable/disable/uninstall with dependency-aware state updates;
- deterministic CSS and JavaScript composition in dependency order;
- a generated sandboxed iframe runtime with a narrow `StremioX` API;
- recovery storage for uninstalled packages.

## Manifest format

Example (`examples/extensions/badge-note/manifest.json`):

```json
{
  "schemaVersion": 1,
  "id": "badge-note",
  "name": "Badge Note",
  "version": "1.0.0",
  "stremioShellRange": ">=4.4.0 <=4.4.181",
  "stremioUiBuild": "d81e11",
  "permissions": ["badge"],
  "entrypoint": "main.js",
  "files": {},
  "requires": []
}
```

Rules:

- `schemaVersion` defaults to `1`; any other value is rejected.
- `id` is a lowercase slug of at most 64 characters and cannot be a reserved Windows name.
- `version` must be a stable `x.y.z` version.
- `stremioShellRange` is required and uses the existing `parseVersionRange` syntax.
- `stremioUiBuild` is optional, but when present it must exactly match the overlay UI build.
- `permissions` must be a non-empty array containing only `badge`, `notice`, or `style-css`.
- `entrypoint` must be a relative `.js` path.
- `files.css` may contain `.css` files only and requires the `style-css` permission.
- `files.assets` allows a small set of static image and font extensions; HTML and executable files are rejected.
- Paths must be relative, forward-slash separated, and cannot contain traversal segments or reserved Windows names.
- `requires` may name other extension ids. Cycles are rejected, and dependencies are always composed before dependents.
- `integrity` optionally maps declared relative paths to SHA-256 hex hashes. Installed and enabled copies are re-hashed when hashes are declared.

Install-time source scanning rejects `eval`, `Function`, `importScripts`, `fetch`, `XMLHttpRequest`, storage APIs, `document.cookie`, parent/top/window document or location access, and direct `postMessage` calls. The runtime supplies its own `postMessage` bridge, so extensions cannot forge messages for other actions.

## Runtime and composition

The overlay calls `composeEnabledExtensions()` from `packages/overlay/src/customization.ts`. Composition order is now:

1. StremioX badge CSS (unless the badge is disabled);
2. non-blocking issue comment if a theme or extension could not be composed;
3. enabled theme CSS in dependency-first order;
4. enabled extension CSS in dependency-first order;
5. `%APPDATA%\StremioX\overlay\custom.css`;
6. StremioX badge JS (unless disabled);
7. JavaScript comment listing composition issues;
8. generated extension runtime;
9. `%APPDATA%\StremioX\overlay\custom.js`.

Each extension's source is base64-encoded into a hidden sandboxed iframe with `allow-scripts` only. The iframe document uses a CSP that disallows network connections, images, forms, navigation targets, plugins, nested frames, and external scripts. Inside the frame, the overlay freezes a `StremioX` object exposing only:

- `getInfo()`;
- `on(type, handler)` for the parent's `ui-ready` event;
- `setBadgeText(text)` when the `badge` permission is present;
- `showNotice(text)` when the `notice` permission is present.

Parent-side actions are permission-gated again before any badge or notice is created.

The CLI `overlay serve` refreshes `%APPDATA%\StremioX\extensions\context.json` from the detected shell version and active UI build, alongside the theme context.

## CLI commands

```text
stremiox extensions list [--json]
stremiox extensions install <directory> [--shell-version <x.y.z>] [--ui-build <id>] [--json]
stremiox extensions enable <id> [--json]
stremiox extensions disable <id> [--json]
stremiox extensions uninstall <id> --confirm [--json]
```

`extension` is accepted as an alias for `extensions`. Installing normally detects the real Stremio shell version but never writes to the Stremio installation. `--shell-version` and `--ui-build` override detection for offline or fixture-based use. Uninstall requires explicit confirmation and moves the package to `%APPDATA%\StremioX\extensions\.trash` so the removal can be recovered manually.

Example isolated smoke sequence:

```powershell
node --import tsx packages\cli\src\index.ts extensions list --json
node --import tsx packages\cli\src\index.ts extensions install examples\extensions\badge-note --shell-version 4.4.181 --ui-build d81e11 --json
node --import tsx packages\cli\src\index.ts extensions list --json
node --import tsx packages\cli\src\index.ts extensions enable badge-note --json
node --import tsx packages\cli\src\index.ts extensions list --json
node --import tsx packages\cli\src\index.ts extensions disable badge-note --json
node --import tsx packages\cli\src\index.ts extensions uninstall badge-note --confirm --json
node --import tsx packages\cli\src\index.ts extensions list --json
```

## Safety behavior

- Installation copies files only into StremioX-managed state; the source package is not modified.
- Installation refuses to overwrite an existing extension id.
- Invalid permissions, missing compatibility declarations, forbidden source constructs, path traversal, unsupported file types, and integrity mismatches stop installation before any destination is created.
- Enable checks every dependency and rejects missing, invalid, cyclic, or incompatible extensions.
- Disabling an extension also disables enabled extensions that depend on it; enabling an extension activates missing dependencies in dependency-first order.
- State is written atomically through `@stremiox/core`. Uninstall rolls the state back if the managed package cannot be moved to recovery storage.
- Composition never mutates package files. If an enabled extension is invalid, no extension CSS or JavaScript is emitted and the issue is reported in the generated assets and CLI list output.
- Extension source runs only in a hidden sandboxed iframe. The generated parent-side runtime is the only component allowed to update the badge or create notices.

## Verification

Repository checks:

- `pnpm build` — passed for all 8 buildable workspace packages.
- `pnpm typecheck` — passed.
- `pnpm test` — 33/33 tests passed. Extension tests cover parsing, permission rejection, forbidden source rejection, dependency ordering, install/list/enable/compose/disable/uninstall/recovery, and dangerous JavaScript refusal.
- Overlay tests are 5/5. The new integration test verifies that an enabled extension produces a sandboxed runtime in `/stremiox/inject.js`, including CSP text, extension id, badge action, and valid JavaScript syntax.
- `pnpm validate:overlay` — passed with real `stremio.exe` `4.4.181`; official assets, both injection assets, loopback proxy, `/settings` 200 response, and window title were verified.

CLI smoke test used an isolated `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, `TEMP`, and `TMP`. It verified:

1. `extensions list --json` returns an empty list before installation.
2. `extensions install examples/extensions/badge-note --shell-version 4.4.181 --ui-build d81e11 --json` installs the example.
3. `extensions list --json` reports `valid: true`, `compatible: true`, `enabled: false`, and only the `badge` permission.
4. `extensions enable badge-note --json` updates `state.json` `enabledExtensions`.
5. Disable and `uninstall --confirm` restore an empty enabled list and keep the package in `.trash`.

No real Stremio extension state was created. `%APPDATA%\StremioX\extensions` and `%APPDATA%\StremioX\state.json` were absent after testing.

## Known limitations

- Extensions are local directories only; there is no marketplace or remote signed source.
- The API does not expose Stremio library, account, playback, add-on, or settings data.
- Static assets are declared but are not yet served through a dedicated extension asset route.
- There is no `extensions update` command; reinstalling requires uninstall first.
- CSS compatibility is declared by manifest; selector validation against a UI build is not automated.

## Next step

Implement a local marketplace catalog that verifies manifests and hashes before installation, then add `doctor` and update checks.
