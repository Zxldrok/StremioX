# No Spoiler Cards

Status: available by default in the signed StremioX community catalog. It is not auto-installed or auto-enabled.

- Kind: theme
- Category: privacy
- Permissions: none
- Catalog source: https://github.com/Zxldrok/StremioX/tree/main/community-addons/no-spoiler-cards

## What it does

Floute les résumés des cartes jusqu’au survol ou au focus clavier, tout en gardant le texte accessible.

## Safety

- CSS-only; no JavaScript is included.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate the pinned package

```powershell
pnpm cli marketplace publish validate .\community-addons\no-spoiler-cards --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX/3a0da036f2bdb08c61115bf50279dba414e34597/community-addons/no-spoiler-cards
```

A maintainer re-signs the catalog after any hashed file changes.
