# Panel Accent — Mint

Status: unpublished, creator-ready project. It is **not** in the signed catalog.

- Kind: theme
- Category: appearance
- Permissions: none
- Target repository: https://github.com/Zxldrok/StremioX-Community-Addons

## What it does

Applique un accent vert menthe au lanceur, aux onglets et aux actions du panneau StremioX.

## Safety

- CSS-only; no JavaScript is included.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate after the target repository has a `v1.0.0` tag

```powershell
pnpm cli marketplace publish validate .\community-addons\panel-accent-pack --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX-Community-Addons/v1.0.0/panel-accent-pack
```

Nothing is published automatically: a maintainer must validate the submission and sign the catalog.
