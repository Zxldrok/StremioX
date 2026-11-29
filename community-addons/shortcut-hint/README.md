# Shortcut Hint

Status: unpublished, creator-ready project. It is **not** in the signed catalog.

- Kind: extension (creationType: widget)
- Category: utility
- Permissions: notice
- Target repository: https://github.com/Zxldrok/StremioX-Community-Addons

## What it does

Rappelle brièvement que Ctrl+Shift+S ouvre le panneau StremioX, sans modifier la WebUI officielle.

## Safety

- JavaScript runs in the existing sandboxed extension iframe.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate after the target repository has a `v1.0.0` tag

```powershell
pnpm cli marketplace publish validate .\community-addons\shortcut-hint --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX-Community-Addons/v1.0.0/shortcut-hint
```

Nothing is published automatically: a maintainer must validate the submission and sign the catalog.
