# StremioX Extension Template

Official StremioX creator template. Replace the placeholder values, keep the SHA-256 map in sync, and publish the repository on GitHub.

1. Replace this README and the placeholder ids, names and URLs.
2. Commit, tag the release (`v1.0.0`) and push it to your own GitHub repository.
3. Validate the tagged bytes locally:

```powershell
stremiox marketplace publish validate . --raw-base https://raw.githubusercontent.com/OWNER/REPO/v1.0.0/
```

4. Add `submissions/<id>@<version>.json` to the central marketplace repository and open a pull request:

```json
{ "schemaVersion": 1, "id": "template-extension", "version": "1.0.0",
  "rawBaseUrl": "https://raw.githubusercontent.com/OWNER/REPO/v1.0.0/" }
```

Full guide: https://github.com/Zxldrok/StremioX/blob/main/docs/COMMUNITY_MARKETPLACE.md. StremioX never asks for GitHub credentials.
