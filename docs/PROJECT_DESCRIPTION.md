# Project description

Canonical wording for the GitHub repository, release notes and package metadata.

## Short description (repository About)

```text
Reversible customization layer for official Stremio Desktop on Windows — themes, sandboxed extensions, signed marketplace, integrated control panel.
```

## Medium description

```text
StremioX customizes the official Stremio Desktop app on Windows without replacing it. It adds CSS themes, sandboxed extensions, a signed marketplace and an integrated control panel through a reversible, token-protected loopback overlay. Stremio account, library and credential data are never read.
```

## Long description

StremioX is a modular customization toolkit for the official Stremio Desktop application on Windows. It uses the supported `--webui-url` entrypoint to serve a local overlay on `127.0.0.1`, leaving the real Stremio executable, account, library and credentials untouched. A verified backup is taken before every managed mutation, and the patch can be restored with one command.

The project includes version-aware CSS themes, permission-limited extensions running in a sandboxed iframe, an offline-first marketplace with signed remote sources, strict SHA-256 release validation, applied self-update, and a seven-tab control panel built on the same backend APIs as the CLI.

## Suggested topics

```text
stremio stremio-desktop windows customization themes extensions
marketplace overlay typescript nodejs
```

## Constraints

- Do not claim Electron, ASAR patching or a replacement player.
- Do not claim support for Stremio account, library or credential customization.
- `doctor` is planned, not implemented.
- Official Stremio Desktop `4.4.181` is the verified reference version.
