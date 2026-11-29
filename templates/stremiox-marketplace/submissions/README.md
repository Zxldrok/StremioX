# Creator submissions

Each pull request adds exactly one file named `<id>@<version>.json` to this directory. The name, `id` and `version` must agree with the creator's `stremiox.json`.

```json
{
  "schemaVersion": 1,
  "id": "my-theme",
  "version": "1.0.0",
  "rawBaseUrl": "https://raw.githubusercontent.com/OWNER/REPO/v1.0.0/"
}
```

Rules enforced by `tools/validate-creator-submission.mjs`:

- `rawBaseUrl` must be HTTPS on `raw.githubusercontent.com`, with an owner, repository and either a 40-character commit SHA or a tag equal to `v<version>` / `<version>`. Branches such as `main` are rejected.
- The `repository` in the creator's `stremiox.json` must be the same GitHub repository as `rawBaseUrl`.
- Both manifests must agree on id, version, compatibility and dependencies. Themes are CSS-only; extensions use only `badge`, `notice` and `style-css` and pass the sandbox source scan.
- Every file URL is generated from the pinned base. Every byte is fetched over HTTPS and checked against the creator's SHA-256 map before the package is considered valid.
- Submission files may contain only `schemaVersion`, `id`, `version` and `rawBaseUrl`. Trust, validation state, provenance, `featured`, file URLs and hashes are never accepted from a submission.
- A version equal to or older than the version in the last signed `catalog/catalog.json` is rejected; multiple submissions for the same id in one pull request are also rejected.
- Entries are generated into `catalog/catalog.unsigned.json` by the publish workflow. Do not hand-edit that file; curation belongs only in `catalog/curation.json`.

No GitHub token, password, private key or user path belongs in a submission. GitHub Actions performs all network access; the StremioX application never asks for credentials.
