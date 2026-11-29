# StremioX Addon Template

Official local scaffold for `Zxldrok/StremioX-Addon-Template`. It contains two real starter projects:

- `theme-template/` — CSS-only theme with `manifest.json`, `stremiox.json`, `theme.css` and a hashed screenshot.
- `extension-template/` — sandboxed extension with `manifest.json`, `stremiox.json`, `main.js` and a hashed screenshot.

Both projects validate locally and have correct SHA-256 maps. They do not create catalog entries by themselves.

## Use

Replace the placeholder id, name, author and repository values, keep `integrity` in sync with the actual bytes, commit, then push a version tag to **your own** GitHub repository:

```powershell
stremiox marketplace publish validate . --raw-base https://raw.githubusercontent.com/OWNER/REPO/v1.0.0/
```

Then add `submissions/<id>@<version>.json` to `Zxldrok/StremioX-Marketplace` and open a pull request. See `../../docs/COMMUNITY_MARKETPLACE.md` for the full flow. StremioX never asks for GitHub credentials.
