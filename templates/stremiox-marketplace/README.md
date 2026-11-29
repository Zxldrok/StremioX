# StremioX Community Marketplace catalog repository

This repository is the central, signed catalog for community-created StremioX themes and extensions. Creators keep their code in their **own** GitHub repositories and submit only a small descriptor here. StremioX never asks a creator for GitHub credentials.

## Layout

```text
catalog/
  catalog.json            # last published, signed catalog; validation baseline
  catalog.unsigned.json   # generated from the signed baseline + submissions
  curation.json           # maintainer-controlled featured entry keys
  public-key.pem          # committed Ed25519 public key used for verification
submissions/
  <id>@<version>.json     # one pull request file per creator release
.github/workflows/
  validate-submission.yml
  publish.yml
```

The catalog contains no fake entries. `featured` is a maintainer curation flag inside the signed document; ratings and download counts are not implemented and are never displayed.

Set the repository variable `STREMIOX_TOOLING_REF` to a reviewed StremioX tag or commit before enabling publication. The workflows default to `main` only while this scaffold is not yet live.

## Creator flow

1. Generate a project from `StremioX/templates/stremiox-addon-template` or `stremiox marketplace publish template`.
2. Replace placeholders, update `stremiox.json`, keep its SHA-256 map in sync, commit and push a version tag such as `v1.0.0` (or a 40-character commit SHA).
3. Validate locally with:
   ```powershell
   stremiox marketplace publish validate . --raw-base https://raw.githubusercontent.com/OWNER/REPO/v1.0.0/
   ```
4. Open a pull request here adding `submissions/<id>@<version>.json`. See `submissions/README.md`.

`validate-submission.yml` checks out the StremioX tooling, fetches the creator's raw GitHub files, verifies every SHA-256 hash, revalidates both manifests and the extension sandbox rules, confirms the new version is newer than the published version, and checks curation references. It writes only to the runner's temporary directory.

## Signed publication

After a submission pull request is merged, `publish.yml` runs on changes to submissions or curation:

1. Rebuilds `catalog/catalog.unsigned.json` from the signed baseline, all validated submissions and `catalog/curation.json`.
2. Loads the Ed25519 private key from the `MARKETPLACE_SIGNING_KEY` repository secret. The key is written only to the runner's temporary directory and deleted after signing.
3. Signs the canonical catalog payload with key ID `community-2026` and writes `catalog/catalog.json`.
4. Verifies the signature against the committed `catalog/public-key.pem`, independent of the tooling checkout's built-in source.
5. Commits the generated unsigned catalog and the signed catalog with the GitHub Actions bot identity. The workflow skips its own commit so it cannot loop.

The private key must never be committed. Generate a key pair with `pnpm catalog:key -- private.pem public.pem` from a StremioX checkout, keep the public key pinned in `packages/marketplace/src/default-sources.ts` and committed here as `catalog/public-key.pem`, and store the private PEM in the Actions secret.

The StremioX built-in source is switched to this repository's `catalog/catalog.json` only after the first signed catalog has been published and validated. Until that release, the signed catalog already shipped in StremioX remains authoritative.

## Links

- Creator guide: `StremioX/docs/COMMUNITY_MARKETPLACE.md`
- Publisher rules: `StremioX/docs/MARKETPLACE_PUBLISHERS.md`
- Official template: `StremioX/templates/stremiox-addon-template`
