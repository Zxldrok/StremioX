# StremioX

Customization toolkit for the **official Stremio Desktop application on Windows**.

> Phases 3–10 are complete: foundations, detection, backup/restore, `--webui-url` runtime validation, reversible launcher/shortcut patch strategies, a local UI overlay with asset cache and loopback proxy, version-aware CSS themes, and sandboxed local extensions. Marketplace, `doctor`, and update checks are **not implemented**. Only commands explicitly marked implemented below are safe to use.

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

See `docs/PHASE1_ANALYSIS.md` for evidence, `docs/PHASE2_ARCHITECTURE.md` for the proposed module layout, `docs/PHASE8_LOCAL_UI_OVERLAY.md` for overlay design and validation evidence, `docs/PHASE9_THEMES.md` for themes, and `docs/PHASE10_EXTENSIONS.md` for the sandboxed extension system.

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
| `status` | Implemented |
| `overlay start` / `overlay status` / `overlay stop` | Implemented |
| `overlay serve` | Internal (foreground server used by `start`) |
| `themes list\|install\|enable\|disable\|uninstall` | Implemented (CSS themes only) |
| `extensions list\|install\|enable\|disable\|uninstall` | Implemented (local sandboxed extensions) |
| `marketplace *` | Planned |
| `update --check` | Planned |

Do not rely on any command marked **Planned**.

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

## Safety

StremioX must create and verify a backup before any mutation. The detector reads installation metadata only. It does not read Stremio user data.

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
11. Marketplace.
12. Documentation and release.

## License

MIT
