# Version Badge

Status: available by default in the signed StremioX community catalog. It is not auto-installed or auto-enabled.

- Kind: extension (creationType: widget)
- Category: utility
- Permissions: badge
- Catalog source: https://github.com/Zxldrok/StremioX/tree/main/community-addons/version-badge

## What it does

Affiche la version StremioX installée dans le badge, utile pour le support et les rapports de bug.

## Safety

- JavaScript runs in the existing sandboxed extension iframe.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate the pinned package

```powershell
pnpm cli marketplace publish validate .\community-addons\version-badge --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX/3a0da036f2bdb08c61115bf50279dba414e34597/community-addons/version-badge
```

A maintainer re-signs the catalog after any hashed file changes.
