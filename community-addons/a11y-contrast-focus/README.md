# Accessibility Contrast & Focus

Status: unpublished, creator-ready project. It is **not** in the signed catalog.

- Kind: theme
- Category: accessibility
- Permissions: none
- Target repository: https://github.com/Zxldrok/StremioX-Community-Addons

## What it does

Contraste renforcé, focus clavier visible et zones d’action plus grandes pour une navigation plus sûre.

## Safety

- CSS-only; no JavaScript is included.
- No network access, no storage access, no Stremio account, library or credential data.
- Every hashed file is listed in `stremiox.json`; edit any hashed file only after regenerating its SHA-256 entries.

## Validate after the target repository has a `v1.0.0` tag

```powershell
pnpm cli marketplace publish validate .\community-addons\a11y-contrast-focus --raw-base https://raw.githubusercontent.com/Zxldrok/StremioX-Community-Addons/v1.0.0/a11y-contrast-focus
```

Nothing is published automatically: a maintainer must validate the submission and sign the catalog.
