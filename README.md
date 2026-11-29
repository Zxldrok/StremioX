# StremioX

Customization toolkit for the **official Stremio Desktop application on Windows**.

> Phases 3–14 are complete: foundations, detection, backup/restore, `--webui-url` runtime validation, reversible launcher/shortcut patch strategies, a local UI overlay with asset cache and loopback proxy, version-aware CSS themes, sandboxed local extensions, a signed multi-source marketplace, a one-command installer with a global `stremiox` command, applied self-update, an integrated in-overlay control panel, and a verified Windows x64 GitHub release. `doctor` is **not implemented**. Only commands explicitly marked implemented below are safe to use.

## Install in one command (Windows)

```powershell
iwr -useb https://raw.githubusercontent.com/Zxldrok/StremioX/main/install.ps1 | iex
```

The installer detects Stremio, downloads a verified release, installs a portable Node.js runtime if needed, creates the global `stremiox` command and verifies it. It accepts only the exact `stremiox-<version>-windows-x64.zip` release asset plus its `.sha256` sidecar; a missing or mismatched checksum fails closed. Details and isolated test overrides are in `docs/PHASE12_INSTALLER.md`; release validation is in `docs/PHASE14_STABILITY.md`.

## Goals

- Customize real Stremio Desktop without replacing it with an independent player.
- Keep all changes reversible with verified backups.
- Detect installed Stremio versions reliably on Windows.
- Support themes, UI modifications, extensions, and a marketplace through a modular architecture.
- Never touch Stremio credentials, account data, library data, or security controls.

## Verified platform facts

- Tested installation: Stremio Desktop `4.4.181`.
- Shell: Qt5 + QtWebEngine QML application, not Electron.
- Local server: bundled Node.js runtime and `server.js`, default port `11470`.
- Non-invasive UI entrypoint: official `--webui-url=<url>` shell argument.
- The overlay binds only `127.0.0.1:11470`; Stremio's server may listen on `0.0.0.0:11470` at the same time on Windows.
- The proxy reaches that server through the loopback alias `127.0.0.2` and verifies it before forwarding traffic.
- No Stremio ASAR entrypoint was found in the installed application.

See `docs/PHASE1_ANALYSIS.md` for evidence, `docs/PHASE2_ARCHITECTURE.md` for the proposed module layout, `docs/PHASE8_LOCAL_UI_OVERLAY.md` for overlay design and validation evidence, `docs/PHASE9_THEMES.md` for themes, `docs/PHASE10_EXTENSIONS.md` for the sandboxed extension system, `docs/PHASE11_MARKETPLACE.md` for the local marketplace foundation, `docs/PHASE12_INSTALLER.md` for distribution, `docs/PHASE13_REMOTE_MARKETPLACE.md` for signed sources, and `docs/PHASE14_STABILITY.md` for release, self-update and integrated panel validation. `docs/STATUS.md` records the currently verified commands and evidence.

## Requirements

- Node.js `>=22`
- pnpm `11.29.0` or compatible
- Windows for full detection/apply support

## Development

```powershell
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

On Windows, `test.bat` provides a menu for the same checks, plus runtime validation and an isolated CLI smoke test. Runtime validation asks you to close Stremio first and never patches the installation.

Runtime validation (each launches an isolated Stremio process briefly):

```powershell
pnpm validate:webui
pnpm validate:overlay
```

Validate the bundled signed community catalog and its published package bytes, then validate the built release archive:

```powershell
pnpm validate:catalog
pnpm release:pack
pnpm validate:release
```

Run the CLI skeleton:

```powershell
pnpm cli -- --help
```

## CLI status

| Command | Status |
| --- | --- |
| `--help` | Implemented |
| `--version` | Implemented |
| `detect [--json]` | Implemented |
| `doctor` | Planned |
| `backup create\|list\|verify\|restore` | Implemented |
| `apply` / `remove` | Implemented (launcher/shortcut arguments only) |
| `install` / `uninstall` | Implemented (one-step customization and removal) |
| `update --check` | Implemented (read-only release check) |
| `update --confirm` | Implemented (downloads, verifies SHA-256, re-runs the bundled installer) |
| `status` | Implemented |
| `overlay start` / `overlay status` / `overlay stop` | Implemented |
| `overlay serve` | Internal (foreground server used by `start`) |
| `themes list\|install\|enable\|disable\|uninstall` | Implemented (CSS themes only) |
| `extensions list\|install\|enable\|disable\|uninstall` | Implemented (local sandboxed extensions) |
| `marketplace browse\|show\|overview\|install\|update\|remove\|sources` | Implemented (local catalog plus signed cached sources; alias `market`) |

Do not rely on any command marked **Planned**.

After installation, these work from any PowerShell terminal:

```powershell
stremiox install --confirm          # detect, patch and start the overlay
stremiox status --json
stremiox uninstall --confirm        # restore the patch and stop the overlay
stremiox update --check --json
stremiox update --confirm --json    # apply a verified release update
```

`stremiox uninstall` removes the customization. Use `install.ps1 -Uninstall` to remove StremioX itself; add `-Purge` to delete StremioX state as well.

## Themes

Themes are CSS-only packages installed under `%APPDATA%\StremioX\themes`. They are validated against the detected Stremio shell version and the pinned overlay UI build before installation and again before CSS composition. Enabled themes are compiled in dependency order into `/stremiox/inject.css`; `%APPDATA%\StremioX\overlay\custom.css` is appended last.

```powershell
pnpm cli -- themes list
pnpm cli -- themes install examples/themes/violet-accent
pnpm cli -- themes enable violet-accent
pnpm cli -- themes disable violet-accent
pnpm cli -- themes uninstall violet-accent --confirm
```

`theme` is accepted as an alias for `themes`. All commands support `--json`. Themes cannot include JavaScript; JavaScript customization belongs to the sandboxed extension package below. Uninstalled packages are moved to `%APPDATA%\StremioX\themes\.trash` for recovery.

See `docs/PHASE9_THEMES.md` for the manifest format and validation evidence.

## Extensions

Extensions are local packages installed under `%APPDATA%\StremioX\extensions`. They use an explicit permission allowlist (`badge`, `notice`, `style-css`) and run inside a hidden sandboxed iframe with no network, storage, or arbitrary DOM access. Enabled extensions are compiled in dependency order into `/stremiox/inject.css` and a generated `/stremiox/inject.js` runtime.

```powershell
pnpm cli -- extensions list
pnpm cli -- extensions install examples/extensions/badge-note
pnpm cli -- extensions enable badge-note
pnpm cli -- extensions disable badge-note
pnpm cli -- extensions uninstall badge-note --confirm
```

`extension` is accepted as an alias for `extensions`. All commands support `--json`. Installation validates the manifest, compatibility, declared paths, and JavaScript source before copying into StremioX-managed state. Uninstalled packages are moved to `%APPDATA%\StremioX\extensions\.trash` for recovery.

See `docs/PHASE10_EXTENSIONS.md` for the permission model, sandbox details, and validation evidence.

## Marketplace (local catalog and signed sources)

The marketplace reads an authoritative local catalog under `%APPDATA%\StremioX\marketplace` and can merge signed catalogs from independently registered HTTPS sources. `catalogs/local.json` is never overwritten by remote data. A source's Ed25519 public keys, minimum signature count, trust and priority are pinned locally in `catalogs/sources.json`; a catalog cannot grant itself `verified` trust. `sources refresh` is the only command that fetches catalog documents; install/update may download package bytes from a cached entry's verified `files` map. Browsing and showing use the last verified cached snapshots; a failed or malicious source cannot replace them, and the local catalog stays available offline.

Every package must declare complete SHA-256 integrity hashes. Remote entries also publish a `files` map of relative paths to HTTPS URLs; those bytes are verified before staging and commit. Installation and removal still delegate to the same theme/extension APIs used by the CLI. Mutations require `--confirm` and write an append-only JSONL audit log. `marketplace overview` returns a GUI-shaped read model containing sources, cache status, merged entries, installed records and counts; the CLI is only a consumer of that API.

```powershell
pnpm cli -- marketplace sources add-default --confirm --json
pnpm cli -- marketplace sources add community-mirror https://example.invalid/catalog.json --key-id mirror-2026 --public-key @mirror.pub.pem --trust community --priority 5 --confirm --json
pnpm cli -- marketplace sources refresh --json
pnpm cli -- marketplace sources list --json
pnpm cli -- marketplace overview --json
pnpm cli -- marketplace browse --scope all --json
pnpm cli -- marketplace browse --scope remote --source community --json
pnpm cli -- marketplace show violet-accent --json
pnpm cli -- marketplace install violet-accent --confirm --shell-version 4.4.181 --ui-build d81e11 --json
pnpm cli -- marketplace install aurora-accent --source community --confirm --shell-version 4.4.181 --ui-build d81e11 --json
pnpm cli -- marketplace update violet-accent --check --json
pnpm cli -- marketplace update aurora-accent --source community --confirm --json
pnpm cli -- marketplace remove violet-accent --confirm --json
```

Replace the example source URL and key file above with a publisher's real values. `market` is an alias for `marketplace`. Without `--source`, install and update stay on the local catalog; `--scope` filters browse/show/overview to `all`, `local` or `remote`. `update --check` is read-only; the applied `update` keeps the old package in `.trash` and rolls back on failure. The bundled `community` source is signed from this repository and can be added with `sources add-default`. See `docs/PHASE11_MARKETPLACE.md` for the local foundation and `docs/PHASE13_REMOTE_MARKETPLACE.md` for signed sources.

## Integrated control panel

When the overlay is active, a small `SX` launcher appears in the official Stremio Desktop window. Opening it shows a namespaced `#stremiox-panel` drawer with seven tabs: **Home, Marketplace, Themes, Extensions, Settings, Updates, About**. Official navigation, media playback and WebUI assets are untouched.

- Every tab calls the existing backend APIs through narrow `/stremiox/api/*` routes that require the generated overlay token in an `x-stremiox-token` header. There is no second installer, no simulated data and no parallel state store.
- Marketplace details are metadata-only via `describeCatalogEntry()`; install/update still delegate to the signed marketplace installer. Screenshots are fetched with the token and displayed as blob URLs, never embedded in the official document.
- Theme activation, deactivation, removal and preview use the existing theme APIs. Previews render in a `sandbox=""` iframe so theme CSS never affects the official Stremio document.
- Source management is exposed in Settings, along with overlay/backend status and the append-only audit log; Updates reports the real release check and About reports the real repository/version metadata.
- The panel CSS/JS are generated into `/stremiox/inject.css` and `/stremiox/inject.js` after the official asset tags, alongside badge CSS/JS, enabled themes/extensions and `custom.css`/`custom.js`.

See `docs/PHASE14_STABILITY.md` for the HTTP/API and headless-browser verification evidence.

## Safety

StremioX must create and verify a backup before any mutation. The detector reads installation metadata only. It does not read Stremio user data. Backup/restore targets are restricted to StremioX-managed shortcuts and launcher, links are rejected, and the process check is repeated immediately before each write. The overlay requires a token on every control endpoint, forwards an allowlist of headers with timeouts, and rejects self-loops by host **and** port. Extension messages require an opaque origin, a per-frame nonce, an exact source, and a transferred `MessagePort`.

## Roadmap

1. Technical analysis — completed as a document.
2. Architecture proposal — completed as a document.
3. Foundations — implemented.
4. Windows detection and tests — implemented.
5. Backup/restore and tests — implemented.
6. Runtime validation of `--webui-url` — completed.
7. Reversible launcher/shortcut patch strategies — implemented.
8. Local UI overlay, asset cache, and loopback proxy — implemented.
9. Themes — implemented.
10. Sandboxed local extensions — implemented.
11. Local/offline marketplace foundation — implemented.
12. One-command installer, global command, top-level install/uninstall/update check — implemented.
13. Signed multi-source marketplace with provenance, integrity checks and GUI-shaped overview API — implemented.
14. Verified Windows x64 release, applied self-update, integrated in-overlay management panel — implemented; `doctor` remains planned.

## License

MIT — see `LICENSE`.
