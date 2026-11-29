# Midnight Pro

Status: unpublished, creator-ready project. It is **not** in the signed catalog.

- Kind: theme
- Category: appearance
- Permissions: none
- Target repository: https://github.com/Zxldrok/StremioX-Community-Addons

## What it does

Sombre et professionnel : contraste net, espacement maîtrisé et hiérarchie visuelle plus lisible.

## Safety

- CSS-only; no JavaScript is included.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate after the target repository has a `v1.0.0` tag

```powershell
pnpm cli marketplace publish validate .\community-addons\sx-midnight-pro --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX-Community-Addons/v1.0.0/sx-midnight-pro
```

Nothing is published automatically: a maintainer must validate the submission and sign the catalog.
