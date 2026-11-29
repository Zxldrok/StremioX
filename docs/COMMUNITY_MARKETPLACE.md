# Community Marketplace

Last updated: 2026-11-29

This document describes the GitHub-driven community marketplace: creator-owned repositories, a central signed catalog, pull request validation, signed publication, and the in-app storefront. It extends the existing local catalog, Ed25519 source pinning, SHA-256 verification, explicit extension permissions, backup/restore, patcher and installer. It does not replace them.

## 1. Flow

```text
creator repository (owner-owned)
  └─ tagged release: manifest.json + stremiox.json + hashed files
       └─ submission PR in StremioX-Marketplace
            └─ GitHub Actions validates real GitHub bytes
                 └─ maintainer merges the submission and optional curation
                      └─ Actions rebuilds catalog.unsigned.json from the signed baseline
                           └─ Actions signs catalog.json with Ed25519
                                └─ StremioX panel / CLI install and update
```

Creators authenticate with GitHub, not with StremioX. The application never asks for a token, password, OAuth client secret, private key or user path.

Repositories:

- `Zxldrok/StremioX` — tooling, CLI, panel, pinned public key, official template and documentation.
- `Zxldrok/StremioX-Marketplace` — central catalog and submission pull requests.
- `Zxldrok/StremioX-Addon-Template` — official creator template.

The external marketplace and template repositories may not exist yet. Their complete local scaffolds are in `templates/stremiox-marketplace/` and `templates/stremiox-addon-template/`. The signed catalog currently shipped in StremioX remains authoritative until the central repository is created, its first catalog is signed, and the built-in source URL is switched in a reviewed change.

The central repository keeps `catalog/catalog.json` as the last signed publication, `submissions/` as the reviewed creator releases, `catalog/curation.json` as the maintainer-controlled `featured` list, and `catalog/public-key.pem` as the verification key. `catalog/catalog.unsigned.json` is generated from those inputs; it is not a hand-edited source of entries. Set the `STREMIOX_TOOLING_REF` repository variable to a reviewed StremioX tag or commit before enabling publication.

## 2. Creator project

The official template contains a real, hash-correct starter project:

```text
manifest.json          # existing theme/extension package manifest
stremiox.json          # creator-owned marketplace descriptor
theme.css or main.js   # CSS-only theme or sandboxed extension entrypoint
screenshots/           # one to eight images, each hashed
README.md              # publication checklist
```

`stremiox.json` uses `schemaVersion: 1` and declares:

- `kind` (`theme` or `extension`), safe `id`, semantic `version`.
- `name`, `author`, `authorUrl`, `repository`, `description`, `license`, `category`.
- Optional `publisher`, `homepage`, `creationType` (including `widget`), `features`, `changelog`.
- `publishedAt`, `compatibility` with a supported Stremio shell range.
- `permissions`: empty for themes; for extensions only `badge`, `notice` or `style-css`.
- `dependencies` matching `manifest.json` `requires`.
- `screenshots` and `integrity`: lowercase SHA-256 for `manifest.json`, every package file and every screenshot.

Themes cannot contain JavaScript. Extension source is scanned for network, storage, dynamic-code, direct messaging and parent/top/window access. The validator compares both manifests so a creator cannot advertise a different id, version, compatibility, dependency set or permission set in the two documents.

## 3. Local CLI workflow

Generate a real project, then validate it against the GitHub tag you intend to publish:

```powershell
pnpm cli marketplace publish info --json

pnpm cli marketplace publish template .\my-theme `
  --kind theme `
  --id my-theme `
  --name "My Theme" `
  --author "Your Name" `
  --author-url https://github.com/YOU `
  --repository https://github.com/YOU/my-stremiox-theme

pnpm cli marketplace publish validate .\my-theme `
  --raw-base https://raw.githubusercontent.com/YOU/my-stremiox-theme/v1.0.0/
```

`--force` overwrites an existing generated template. `--json` emits a structured result suitable for scripts. The manifest file name is always `stremiox.json`. The raw base must be a GitHub raw URL pinned to a commit SHA or a tag matching the manifest version; credentials, ports, query strings, fragments, encoded segments, non-GitHub hosts and mutable refs such as `main` are rejected.

The CLI validates local bytes only. It does not upload a repository, open a pull request or publish a catalog.

## 4. Submission pull request

Add one file named `<id>@<version>.json` under `submissions/` in `StremioX-Marketplace`:

```json
{
  "schemaVersion": 1,
  "id": "my-theme",
  "version": "1.0.0",
  "rawBaseUrl": "https://raw.githubusercontent.com/YOU/my-stremiox-theme/v1.0.0/"
}
```

Only those four fields are accepted. A submission cannot set `trust`, `featured`, `validation`, `provenance`, `files` or `integrity`; those values come from validation, maintainer curation and signing. `rawBaseUrl` must pin a 40-character commit SHA or a `v1.0.0` / `1.0.0` tag matching the submitted version. Branch URLs such as `main` are rejected because later commits would change reviewed bytes.

## 5. GitHub Actions validation

`validate-submission.yml` checks out the marketplace pull request and the StremioX tooling, then runs the catalog builder against the last **signed** catalog:

```powershell
node tools/build-community-catalog.mjs `
  --root ../marketplace `
  --baseline ../marketplace/catalog/catalog.json `
  --curation ../marketplace/catalog/curation.json `
  --output "$env:RUNNER_TEMP\catalog.unsigned.json" `
  --json
```

The builder first validates every submission and then checks that curation only references real entries. For each submission the validator:

1. Parses the strict four-field submission and matches its filename, id and version.
2. Parses the immutable GitHub raw base and confirms it belongs to the repository declared in `stremiox.json`.
3. Fetches `stremiox.json` and every hashed file over HTTPS with byte, file-count and timeout limits. Redirects are manually revalidated against the same pinned GitHub base.
4. Checks every byte against the creator's SHA-256 map before staging it in a temporary directory.
5. Runs the same manifest, permission, sandbox-source and catalog-schema validators used by StremioX.
6. Rejects duplicate or older versions of an existing id, plus conflicting submissions in the same pull request.
7. Emits a catalog entry with a `validation` object containing real check names, a timestamp and the public workflow URL.

The pull request step writes only to the runner temporary directory; it never writes to the central catalog and never receives a secret.

## 6. Signed publication

After merge, `publish.yml` runs when submissions or curation change:

1. Rebuild `catalog/catalog.unsigned.json` from the signed baseline, every validated submission and the maintainer curation list.
2. Read the Ed25519 private key from the `MARKETPLACE_SIGNING_KEY` Actions secret into the runner temporary directory only.
3. Run `tools/sign-catalog.mjs` with key ID `community-2026` to create `catalog/catalog.json`.
4. Verify that signature with the public key committed at `catalog/public-key.pem`.
5. Delete the temporary key and commit the generated unsigned catalog and the signed catalog together.

The bot-authored commit is skipped by the workflow condition so publication cannot loop. The private key is never committed. `catalog.json` is canonical signed bytes: do not reformat it. Maintainers may set `featured` only in `catalog/curation.json`, after reviewing the submission; the builder copies that flag into the signed entry. Ratings and download counts are not implemented and are not shown anywhere.

`tools/verify-catalog-signature.mjs` can verify a signed catalog offline against the built-in pinned source, or against an explicit public key and key ID. `pnpm validate:catalog` additionally stages the published bytes and runs the real theme/extension validators.

## 7. In-app experience

The integrated panel opens as a dark storefront:

- Header `Marketplace`, subtitle `La communauté StremioX` and instant search over names, ids, authors, categories and features.
- Categories `Tout`, `Thèmes`, `Extensions`, `Widgets`, `Populaires`, `Nouveautés` and `Installés`.
- Large cards with real screenshots, trust and signature badges, version and publication date, plus Install, Update and Uninstall actions backed by the existing marketplace APIs.
- Detail view with gallery, features, permissions, dependencies, changelog, license, compatibility and provenance including the manifest digest.
- Creator space backed by `/stremiox/api/marketplace/creator`, showing the real manifest rules, permission allowlist and credential-free CLI commands.

`Populaires` is the signed `featured` curation, not a simulated popularity score. `Nouveautés` sorts by the signed `publishedAt` value. `Widgets` filters real `creationType: "widget"` or `category: "widget"` entries. No rating or download counter is fabricated.

## 8. Updates and safety

To publish an update, the creator changes the code, updates `stremiox.json` and `manifest.json`, fixes every SHA-256 hash, pushes a new immutable tag, and opens a new submission with a higher version. The old tag's bytes stay as they were. Install and update continue to verify every byte against the signed SHA-256 map before touching StremioX state, and provenance records the source, trust, key IDs and catalog digest.

Safety rules:

- HTTPS GitHub raw content only; no credentials, private keys or user paths in manifests, submissions, catalogs or generated resources.
- Explicit extension permissions and sandboxed runtime are unchanged.
- Themes remain CSS-only and network CSS URLs are neutralized by the existing composer.
- Network access happens in GitHub Actions for validation and in StremioX only for explicit source refresh/install/update, never for browsing cached catalogs.
- No mock catalog entries, decorative buttons, ratings or download counts are used.

See `docs/MARKETPLACE_PUBLISHERS.md` for catalog signing and source registration details.
