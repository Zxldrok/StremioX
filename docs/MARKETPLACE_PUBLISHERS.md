# Publishing a StremioX catalog

Last updated: 2026-11-29

This guide covers the signed remote catalog format used by the built-in `community` source. It does not change the local-first rule: browsing uses the authoritative local catalog plus verified cached snapshots, and installing from a remote source requires an explicit `--source`.

## 1. Key material

- Catalogs are signed with Ed25519. Generate a key pair once with `pnpm catalog:key -- <private-key.pem> <public-key.pem>` and keep the private key **outside the repository**. The key ID is a label you choose when pinning the public key.
- The public key and key ID are pinned in `packages/marketplace/src/default-sources.ts` for the built-in source, or supplied to `stremiox marketplace sources add` for third parties.
- The built-in publisher key is stored locally at `%LOCALAPPDATA%\StremioX-community-catalog-key.pem` on the publisher machine. Never commit it.
- Rotating a key requires updating the pinned public key before publishing a catalog signed by the new key. A threshold of distinct pinned keys can be configured for higher-trust sources.

## 2. Catalog document

Edit `marketplace/community/catalog.unsigned.json`. The catalog is a JSON object with `version: 1`, `name`, `updatedAt` and `entries`. Each entry must include:

- `kind` (`theme` or `extension`), safe `id` and semantic `version`.
- `publisher`, `license`, `homepage`, `category`, `changelog`, `publishedAt` and `size`.
- `trust`: the trust requested by the publisher. Effective trust is still capped by local source policy.
- `integrity`: SHA-256 for **every** published file, including `manifest.json`.
- `files`: HTTPS URL for every file listed in `integrity`. Paths must match exactly.
- `compatibility`: supported shell range, optional UI build and server hash.
- `dependencies` and `screenshots`, when applicable.
- Optional `featured: true`: puts the package in the signed "Selection" section of the in-app marketplace. It is part of the signed document, so an unsigned local override cannot fake it. Use it sparingly and only for packages you vouch for.

Package contents are validated by the existing theme/extension APIs after the bytes are checked against `integrity`. A remote entry cannot install a local directory.

## 3. Sign and validate

With `@stremiox/marketplace` built:

```powershell
pnpm catalog:sign -- marketplace/community/catalog.unsigned.json "$env:LOCALAPPDATA\StremioX-community-catalog-key.pem" community-2026 marketplace/community/catalog.json
pnpm validate:catalog
```

`tools/sign-catalog.mjs` signs the canonical `{ kind, schemaVersion, catalog }` payload and writes an envelope with `kind: "stremiox-remote-catalog"`, `schemaVersion: 1`, the embedded catalog and a signature array. `pnpm validate:catalog`:

- verifies each signature against the pinned public key;
- checks the canonical envelope digest;
- resolves each signed `files` URL to the local repository copy in CI;
- stages package bytes in an isolated temporary `APPDATA` and validates them with the real package validator.

The envelope digest is reported by the validator and should be recorded in release notes. Signed bytes are kept byte-stable by `.gitattributes`; do not rewrite `catalog.json` with an editor that changes line endings or whitespace semantics.

## 4. Publishing and auditing

1. Commit both `catalog.unsigned.json` and the regenerated `catalog.json` together.
2. CI runs `pnpm validate:catalog` on every build.
3. Users register the source explicitly: `stremiox marketplace sources add-default --confirm` (or `sources add` with pinned keys for a third party).
4. Users refresh only on demand: `stremiox marketplace sources refresh`. Refresh is HTTPS-only, redirect-revalidated, timeout- and size-limited, and a failed refresh leaves cached snapshots unchanged.
5. `stremiox marketplace sources audit --json` reports trust, key IDs, signature threshold, cache timestamps and signed entry counts. It is read-only: it never fetches, writes state, or exposes key material.

## 5. Safety rules for publishers

- Never put credentials, tokens, private keys or user paths in a catalog.
- Never point `files` at a URL outside the published repository mirror used by validation.
- Never change a published version's bytes under the same URL; publish a new version instead.
- A `featured` flag is a publisher statement inside the signed catalog, not a local GUI preference.
- Keep the published ZIP and SHA-256 sidecar rules intact for release assets; marketplace packages are separate artifacts and cannot replace them.

## 6. Community submissions

Community creators do not edit this catalog directly. They publish a tagged GitHub repository containing `manifest.json`, `stremiox.json` and the hashed files, then open a pull request in `Zxldrok/StremioX-Marketplace` with `submissions/<id>@<version>.json`. That submission contains only `schemaVersion`, `id`, `version` and `rawBaseUrl`; trust, validation, provenance, file URLs, hashes and `featured` are never accepted from a creator.

GitHub Actions uses `tools/build-community-catalog.mjs` and `tools/validate-creator-submission.mjs` to fetch the raw GitHub bytes, verify every SHA-256 hash, revalidate both manifests and the extension sandbox rules, and reject duplicate or older versions against the last **signed** catalog. The publish workflow rebuilds `catalog.unsigned.json` from that baseline, every validated submission and maintainer-controlled `catalog/curation.json`, then signs the result with the `MARKETPLACE_SIGNING_KEY` Actions secret and commits both catalog files. The private key is never stored in a repository or exposed to StremioX; verification uses the committed `catalog/public-key.pem`.

The local scaffolds are `templates/stremiox-marketplace/` and `templates/stremiox-addon-template/`. The full creator flow, in-app storefront behavior and update rules are in `docs/COMMUNITY_MARKETPLACE.md`. Ratings and download counts remain unimplemented; `featured` is the only curation signal and it is part of the signed document.
