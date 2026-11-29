

<div align="center">

![StremioX — a reversible customization layer for Stremio Desktop (dark)](docs/assets/stremiox-banner.png#gh-dark-mode-only)
![StremioX — a reversible customization layer for Stremio Desktop (light)](docs/assets/stremiox-banner-light.png#gh-light-mode-only)

[![CI](https://github.com/Zxldrok/StremioX/actions/workflows/ci.yml/badge.svg)](https://github.com/Zxldrok/StremioX/actions/workflows/ci.yml)
[![Version](https://img.shields.io/github/v/release/Zxldrok/StremioX?label=version&color=blue)](https://github.com/Zxldrok/StremioX/releases/latest)
[![Platform](https://img.shields.io/badge/platform-Windows-0078D6.svg)](docs/STATUS.md)
[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

</div>

<p align="center">
  <strong>Language:</strong> <a href="README.md"><strong>English</strong></a> · <a href="README.fr.md">Français</a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#safety-model">Safety</a> ·
  <a href="#documentation">Docs</a>
</p>

**A reversible customization layer for the official Stremio Desktop app on Windows.**

StremioX adds themes, sandboxed extensions, a signed marketplace and an integrated control panel to the real Stremio experience. It does not replace Stremio with another player, does not fork the application and does not read account, library or credential data. Every change is backed up, scoped to StremioX-managed state and reversible.

> **Beta — not functional for everyday use yet.** StremioX is experimental and still under active development. The automated checks and isolated smoke tests described below pass, but that does not mean the product is ready for regular use. Do not use it as your primary Stremio setup.

> Current release: **0.4.2** · Verified with Stremio Desktop **4.4.181** · Community Marketplace with 12 default addons, `doctor` and PowerShell completion are available. · [Project site](https://zxldrok.github.io/StremioX/)

---

## Why StremioX

| Principle | What it means in practice |
| --- | --- |
| **Official app stays official** | StremioX starts the real Stremio executable with the supported `--webui-url` argument. No ASAR patching, no replacement shell. |
| **Reversible by design** | A verified backup is created before any mutation. `stremiox uninstall` restores the managed shortcut and stops the local overlay. |
| **Local-first and private** | The overlay binds only to `127.0.0.1`. Control endpoints require a generated token. No Stremio user data is read. |
| **Extensible, but sandboxed** | Themes are CSS-only. Extensions run in a hidden iframe with an explicit permission allowlist and no network or arbitrary DOM access. |
| **Verified distribution** | Releases publish exactly one Windows x64 ZIP and its SHA-256 sidecar. Install and update fail closed on a missing or mismatched checksum. |

---

## Install

In PowerShell:

```powershell
iwr -useb https://raw.githubusercontent.com/Zxldrok/StremioX/main/install.ps1 | iex
```

The installer detects Stremio, downloads the verified `v0.4.2` release, installs a portable Node.js runtime if needed, creates the global `stremiox` command and verifies it. The published archive SHA-256 is:

```text
7e9ef270edc509977788acf2028172ef6b0762e446baa6953104d458cef486f2
```

Remove the customization with `stremiox uninstall --confirm`. Remove StremioX itself with:

```powershell
& "$env:LOCALAPPDATA\StremioX\install.ps1" -Uninstall
```

Add `-Purge` to that command only if you also want to delete StremioX state under `%APPDATA%\StremioX`.

---

## Quick start

```powershell
stremiox detect --json                 # inspect the detected Stremio installation
stremiox install --confirm             # apply the reversible patch and start the overlay
stremiox status --json                 # show the active patch and overlay state
stremiox doctor --offline --json       # read-only local diagnostics, no network
stremiox update --check --json         # read-only release check
stremiox update --confirm --json       # download, verify and apply a release update
stremiox uninstall --confirm           # restore the patch and stop the overlay
```

<details>
<summary>Complete CLI surface</summary>

| Command | Status |
| --- | --- |
| `--help`, `--version` | Implemented |
| `detect [--json]` | Implemented |
| `doctor [--offline] [--json]` | Implemented — read-only, secret-free diagnostics |
| `backup create \| list \| verify \| restore` | Implemented |
| `apply` / `remove` | Implemented — managed shortcut/launcher arguments only |
| `install` / `uninstall` | Implemented — one-step customization and removal |
| `status` | Implemented |
| `overlay start \| status \| stop` | Implemented |
| `overlay serve` | Internal foreground server used by `start` |
| `themes list \| install \| enable \| disable \| uninstall` | Implemented |
| `extensions list \| install \| enable \| disable \| uninstall` | Implemented |
| `marketplace browse \| show \| overview \| install \| update \| remove \| sources \| sources audit` | Implemented — `market` is an alias |
| `marketplace publish info \| validate \| template` | Implemented — credential-free creator project generation and validation |
| `completion powershell` / `completion pwsh` | Implemented — static offline completer |

Do not rely on commands marked **Planned**.

To enable completion:

```powershell
stremiox completion powershell | Set-Content -Encoding UTF8 (Join-Path $HOME 'Documents/WindowsPowerShell/stremiox.completion.ps1')
. (Join-Path $HOME 'Documents/WindowsPowerShell/stremiox.completion.ps1')
```

The generated script is static and offline: it never calls `stremiox`, opens a socket, reads StremioX state or writes `$PROFILE`.

</details>

---

## Features

### Integrated control panel

When the overlay is active, a small `SX` launcher appears in the official Stremio window. Press `Ctrl` + `Shift` + `S` to toggle the panel, or `Escape` to close it. It opens a namespaced drawer with eight real tabs:

- **Home** — active patch, overlay runtime and StremioX state.
- **Marketplace** — a dark storefront with instant search, category tabs, real screenshots, trust/signature badges, detail views and install/update/uninstall actions.
- **Creator space** — the real `stremiox.json` rules, extension permission allowlist and credential-free CLI commands for GitHub publication.
- **Themes** — enable, disable, remove and isolated preview, plus a thumbnail gallery rendered in sandboxed iframes.
- **Extensions** — permission-aware extension management.
- **Settings** — signed sources, read-only source audit, diagnostics and runtime status.
- **Updates** — real GitHub release check with an explicit refresh state.
- **About** — repository, version and safety information.

Every tab calls the existing backend APIs through narrow, token-protected `/stremiox/api/*` routes. There is no second installer, no simulated data and no parallel state store. Theme previews render in a `sandbox=""` iframe; marketplace screenshots are fetched with the token and shown as blob URLs. Actions show busy/success/error toasts, and `/stremiox/api/doctor` runs the same offline diagnostics as the CLI without ever returning the loopback token.

### Themes

CSS-only packages stored under `%APPDATA%\StremioX\themes`. They are validated against the detected shell version and pinned UI build, then composed in dependency order into `/stremiox/inject.css`. Themes cannot contain JavaScript. Removed packages move to `.trash` for recovery.

```powershell
pnpm cli -- themes install examples/themes/violet-accent
pnpm cli -- themes enable violet-accent
pnpm cli -- themes disable violet-accent
```

### Extensions

Local packages stored under `%APPDATA%\StremioX\extensions`. They declare explicit permissions such as `badge`, `notice` and `style-css`, and execute inside a sandboxed iframe with no network, storage or arbitrary DOM access.

```powershell
pnpm cli -- extensions install examples/extensions/badge-note
pnpm cli -- extensions enable badge-note
```

### Marketplace

The marketplace combines an authoritative local catalog with independently signed HTTPS sources. Public keys, trust and priority are pinned locally; a remote catalog cannot grant itself trust. Browsing uses verified cached snapshots, and package bytes are checked against their published SHA-256 map before installation.

The built-in signed community catalog includes **13 entries**: Aurora Accent plus 12 default addons: `sx-midnight-pro`, `compact-library`, `a11y-contrast-focus`, `reduce-motion-low-power`, `local-clock-badge`, `version-badge`, `shortcut-hint`, `offline-notice`, `panel-accent-pack`, `french-polish`, `poster-frame-fix` and `no-spoiler-cards`. Seven are CSS-only themes and five are sandboxed widget extensions using only `badge`, `notice` or `style-css`. They are available through the bundled community source; register and refresh that source once if it is not already present. Nothing is auto-installed or auto-enabled.

```powershell
pnpm cli -- marketplace sources add-default --confirm
pnpm cli -- marketplace sources refresh
pnpm cli -- marketplace sources audit --json
pnpm cli -- marketplace browse --scope all --json
pnpm cli -- marketplace install violet-accent --confirm
```

Without `--source`, installs and updates stay local. Community creators publish from their own GitHub repositories through signed submissions and GitHub Actions; no GitHub credentials are requested inside StremioX. Signing rules, the signed `featured` field and the read-only source audit are documented in `docs/MARKETPLACE_PUBLISHERS.md`; the full creator flow and storefront behavior are in `docs/COMMUNITY_MARKETPLACE.md`; provenance and source registration are in `docs/PHASE13_REMOTE_MARKETPLACE.md`.

---

## Architecture

```text
official Stremio Desktop
        │  --webui-url=http://127.0.0.1:11470/
        ▼
loopback overlay (127.0.0.1:11470)
        │  token-protected /stremiox/api/*
        ▼
existing StremioX packages
   core · detector · backup · patcher · overlay
   themes · extensions · marketplace · doctor · CLI
```

Workspace packages:

| Package | Responsibility |
| --- | --- |
| `@stremiox/core` | Version, filesystem, hashing and config helpers |
| `@stremiox/detector` | Windows Stremio detection and validation |
| `@stremiox/backup` | Immutable backups, verification and restore |
| `@stremiox/patcher` | Reversible shortcut/launcher patch strategies |
| `@stremiox/overlay` | Local server, proxy, asset cache and control panel |
| `@stremiox/themes` | Version-aware CSS composition |
| `@stremiox/extensions` | Sandboxed extension runtime |
| `@stremiox/marketplace` | Local catalog, signed sources and integrity checks |
| `@stremiox/doctor` | Read-only diagnostics shared by the CLI and panel |
| `@stremiox/cli` | Public command-line interface |

---

## Safety model

- Detection reads installation metadata only; it never reads Stremio user data.
- Backup verification and a running-process check are repeated immediately before each write.
- Backup/restore targets are restricted to StremioX-managed shortcuts and launchers. Links are rejected.
- Overlay control endpoints require a generated token. Headers are allowlisted and requests have timeouts.
- Self-loops are rejected by host **and** port; the proxy verifies the local Stremio server before forwarding.
- Extension messages require an opaque origin, a per-frame nonce, an exact source and a transferred `MessagePort`.
- Install and update accept only the exact `stremiox-<version>-windows-x64.zip` asset plus its `.sha256` sidecar.
- Release archives are deterministic: recognized text files are normalized to LF, entries are sorted and `MANIFEST.json` records every embedded digest. Signed marketplace bytes are never rewritten.
- Diagnostics never repair state, fetch artifacts or emit tokens, credentials or file contents.
- PowerShell completion is generated locally from literal CLI metadata; it never calls the network, reads state or modifies a shell profile.

The full validation record is in `docs/STATUS.md`, `docs/PHASE14_STABILITY.md`, `docs/PHASE15_PRODUCT_POLISH.md` and `docs/PHASE16_POWERSHELL_COMPLETION.md`.

---

## Development

Requirements: Windows for full detection/apply support, Node.js `>=22` and pnpm `11.29.0`.

```powershell
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm test
pnpm validate:catalog
pnpm release:pack
pnpm validate:release
```

`test.bat` provides a menu for the same checks, plus runtime and isolated CLI smoke tests. Runtime validation briefly launches Stremio in isolation and never patches the installation.

Development CLI entrypoint:

```powershell
pnpm cli -- --help
```

---

## Documentation

| Document | Contents |
| --- | --- |
| [Project description](docs/PROJECT_DESCRIPTION.md) | Canonical short, medium and long descriptions |
| [Status](docs/STATUS.md) | Implemented features, test totals and safety checks |
| [Phase 14 stability](docs/PHASE14_STABILITY.md) | Release, self-update and control panel verification |
| [Phase 15 product polish](docs/PHASE15_PRODUCT_POLISH.md) | Doctor, deterministic release, panel polish, site and marketplace curation |
| [Phase 16 PowerShell completion](docs/PHASE16_POWERSHELL_COMPLETION.md) | Static offline command/flag/value completion and validation |
| [Community Marketplace](docs/COMMUNITY_MARKETPLACE.md) | Creator repositories, PR validation, signed publication and storefront |
| [Marketplace publishers](docs/MARKETPLACE_PUBLISHERS.md) | Catalog signing, `featured` and source auditing |
| [Local UI overlay](docs/PHASE8_LOCAL_UI_OVERLAY.md) | Overlay and proxy design |
| [Themes](docs/PHASE9_THEMES.md) | Manifest format and composition |
| [Extensions](docs/PHASE10_EXTENSIONS.md) | Sandbox and permission model |
| [Local marketplace](docs/PHASE11_MARKETPLACE.md) | Catalog foundation |
| [Signed sources](docs/PHASE13_REMOTE_MARKETPLACE.md) | Provenance and integrity rules |
| [Installer](docs/PHASE12_INSTALLER.md) | Distribution and isolated test overrides |
| [Architecture](docs/PHASE2_ARCHITECTURE.md) | Module layout and design decisions |

---

## Status

Phases 1–16 and the Community Marketplace are implemented and verified, including `doctor`, static PowerShell completion and GitHub-driven creator publication. StremioX currently targets Windows x64 and has been validated against Stremio Desktop `4.4.181`. It remains a **beta** and is **not functional for everyday use yet**; the passing checks are engineering evidence, not a claim of end-user readiness.

## License

MIT — see [LICENSE](LICENSE).
