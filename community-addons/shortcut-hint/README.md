# Shortcut Hint

Status: available by default in the signed StremioX community catalog. It is not auto-installed or auto-enabled.

- Kind: extension (creationType: widget)
- Category: utility
- Permissions: notice
- Catalog source: https://github.com/Zxldrok/StremioX/tree/main/community-addons/shortcut-hint

## What it does

Rappelle brièvement que Ctrl+Shift+S ouvre le panneau StremioX, sans modifier la WebUI officielle.

## Safety

- JavaScript runs in the existing sandboxed extension iframe.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate the pinned package

```powershell
pnpm cli marketplace publish validate .\community-addons\shortcut-hint --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX/3a0da036f2bdb08c61115bf50279dba414e34597/community-addons/shortcut-hint
```

A maintainer re-signs the catalog after any hashed file changes.
