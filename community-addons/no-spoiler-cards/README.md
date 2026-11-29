# No Spoiler Cards

Status: unpublished, creator-ready project. It is **not** in the signed catalog.

- Kind: theme
- Category: privacy
- Permissions: none
- Target repository: https://github.com/Zxldrok/StremioX-Community-Addons

## What it does

Floute les résumés des cartes jusqu’au survol ou au focus clavier, tout en gardant le texte accessible.

## Safety

- CSS-only; no JavaScript is included.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate after the target repository has a `v1.0.0` tag

```powershell
pnpm cli marketplace publish validate .\community-addons\no-spoiler-cards --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX-Community-Addons/v1.0.0/no-spoiler-cards
```

Nothing is published automatically: a maintainer must validate the submission and sign the catalog.
