# Local Clock Badge

Status: unpublished, creator-ready project. It is **not** in the signed catalog.

- Kind: extension (creationType: widget)
- Category: utility
- Permissions: badge
- Target repository: https://github.com/Zxldrok/StremioX-Community-Addons

## What it does

Affiche l’heure locale HH:mm dans le badge StremioX, sans réseau ni lecture de données utilisateur.

## Safety

- JavaScript runs in the existing sandboxed extension iframe.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate after the target repository has a `v1.0.0` tag

```powershell
pnpm cli marketplace publish validate .\community-addons\local-clock-badge --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX-Community-Addons/v1.0.0/local-clock-badge
```

Nothing is published automatically: a maintainer must validate the submission and sign the catalog.
