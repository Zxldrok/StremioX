# Phase 13 — signed remote marketplace

Status: **implemented**. Phase 13 extends the phase 11 local marketplace with verified multi-source catalogs, locally pinned trust, immutable provenance, a local fallback, and a GUI-shaped read model. It reuses the existing `@stremiox/marketplace` package and the existing theme/extension installers; it does not rebuild or replace earlier phases.

## 1. Scope

- `@stremiox/marketplace` remains independent of `cli`, `overlay` and `patcher`.
- `%APPDATA%\StremioX\marketplace\catalogs\local.json` stays authoritative and is never overwritten by remote data.
- Remote catalogs are fetched **only** by an explicit `sources refresh`. Browsing and showing never contact the network.
- Installing or updating a remote entry may download its package bytes from that entry's verified `files` map, but only after the signed catalog has been cached and verified.
- Trust, key pins, signature threshold and priority are local configuration. A catalog cannot promote itself to `verified`.
- `marketplace overview` exposes a GUI-ready aggregate; the in-overlay management panel is **not** implemented.

## 2. Signed catalog format

A remote catalog is an envelope:

```json
{
  "kind": "stremiox-remote-catalog",
  "schemaVersion": 1,
  "catalog": {
    "version": 1,
    "name": "Example",
    "updatedAt": "2026-11-29T00:00:00.000Z",
    "entries": []
  },
  "signatures": [
    {
      "keyId": "example-2026",
      "algorithm": "ed25519",
      "value": "<64-byte lowercase hex signature>"
    }
  ]
}
```

The signature covers `canonicalBytes({ kind, schemaVersion, catalog })`. `canonicalJson` sorts object keys at every level and preserves array order; it is a compact canonical form for this schema, not a general JSON JCS implementation. `envelopeDigest` is the lowercase SHA-256 of the canonical bytes of the full envelope.

`verifyRemoteCatalog` rejects:

- a wrong `kind` or unsupported `schemaVersion`;
- zero, more than eight, or duplicate signatures;
- a non-`ed25519` algorithm, malformed key id, or malformed signature value;
- any catalog entry that fails the phase 11 fail-closed catalog parser;
- unpinned keys, invalid signatures, or fewer valid signatures than the source's `minSignatures`.

After verification, every entry receives locally derived `trust` and an immutable `provenance` object: source, URL, trust, valid key ids, signature count, priority, catalog digest, catalog timestamp and fetch time.

## 3. Locally pinned source policy

`catalogs\sources.json` stores each source with:

| Field | Meaning |
| --- | --- |
| `name` | Lowercase slug used by `--source` and snapshots |
| `url` | HTTPS catalog URL; no credentials, control characters or non-HTTPS scheme |
| `enabled` | Whether refresh and effective-catalog merging use the source |
| `label`, `homepage` | Optional GUI display metadata |
| `trust` | `community` or `verified`, chosen locally |
| `publicKeys` | `keyId` → PEM Ed25519 public key; at least one is required |
| `minSignatures` | 1–8 distinct pinned keys that must sign a catalog |
| `priority` | -1000–1000; higher priority wins for the same `kind/id/version` |

`sources add` requires `--confirm` and either `--key-id` plus `--public-key`, or `--public-keys`. Keys may be inline PEM with escaped newlines or read from a file with `@path`. Catalog-declared trust values are parsed but never used to grant trust.

`sources add-default --confirm` registers the bundled community source with its public key already pinned in code. It does not fetch anything.

## 4. State and cache layout

```text
%APPDATA%\StremioX\marketplace\
  catalogs\local.json             # authoritative local catalog
  catalogs\sources.json           # source policies and pinned keys
  catalogs\remote-snapshots.json  # verified catalog snapshots only
  installed.json                  # installed records + compatibility context
  audit-log.jsonl                 # append-only decisions
  packages\<kind>\<id>@<version>\ # local and materialized remote packages
```

`remote-snapshots.json` is written atomically and only when a refresh produces a new verified digest. A failed refresh leaves the previous file byte-for-byte unchanged. Removing or disabling a source removes its snapshots from the effective catalog; `removeSource` purges its cached snapshot immediately, and a later refresh prunes snapshots for sources that no longer exist or are disabled.

Installed remote records keep `origin` (the catalog provenance) and `files` (the HTTPS file map used to materialize the package). Local records keep the phase 11 shape.

## 5. Fetching and refresh

The production fetcher is HTTPS-only, follows at most three redirects after revalidating each target URL, uses a 15-second timeout, and caps each response at 64 MiB. `MarketplaceFetcher` is injectable so tests run against deterministic fixtures with no network.

`refreshSources` processes each source independently and returns `updated`, `unchanged`, `failed` or `disabled` outcomes. It counts `fetched` and `updated`, reports `offline: true` when no enabled source could be verified, and appends an accepted or rejected `sources-refresh` audit entry. Any fetch, parse, signature, threshold or policy failure is isolated to that source; it never overwrites that source's previous snapshot and never blocks local packages.

## 6. Effective catalog, scope and overview

`loadEffectiveCatalog` merges the local catalog with snapshots from enabled, registered sources:

- entries are keyed by `kind/id/version`;
- local entries have priority 0;
- sources are applied in ascending numeric priority, so later and higher-priority sources win for the same key;
- `--scope all|local|remote` and `--source <name>` narrow the result;
- default `install` and `update` stay on the local catalog unless `--source` is supplied.

`getMarketplaceOverview()` returns:

```text
generatedAt, sources[{...source, cachedAt, status}], entries[], installed[],
counts{local, remote, themes, extensions}
```

This is the read model intended for a future GUI. The CLI `marketplace overview` command is a consumer, not the architecture center.

## 7. Package materialization and integrity

A remote entry's `files` map keys must match `integrity` exactly. Each value must be an HTTPS URL. `ensurePackageFiles`:

1. requires verified provenance;
2. reuses an existing package directory only if every declared hash and the manifest still match;
3. otherwise downloads into a sibling staging directory, verifying each file's SHA-256 before writing it;
4. rejects path traversal, links, total bytes over the cap, and a manifest whose id, version or compatibility differs from the signed entry;
5. renames staging into `packages\<kind>\<id>@<version>` only after all checks pass.

`preparePackageFiles` does the same for declared dependencies. The resulting files go through the unchanged `validatePackage`, `buildInstallPlan`, `installTheme` / `installExtension`, `update` and `remove` paths. A tampered byte is rejected before state mutation and recorded in the audit log.

## 8. CLI surface

```text
stremiox marketplace sources add-default --confirm [--json]
stremiox marketplace sources add <name> <url> --confirm
  [--key-id <id> --public-key <pem|@file>]
  [--public-keys <json|@file>] [--trust <community|verified>]
  [--min-signatures <n>] [--priority <n>] [--label <text>] [--homepage <url>] [--json]
stremiox marketplace sources list [--json]
stremiox marketplace sources remove <name> --confirm [--json]
stremiox marketplace sources refresh [--json]
stremiox marketplace overview [--scope <all|local|remote>] [--source <name>] [--json]
stremiox marketplace browse [--kind <theme|extension>] [--scope <all|local|remote>] [--source <name>] [--json]
stremiox marketplace show <id> [--scope <all|local|remote>] [--source <name>] [--json]
stremiox marketplace install <id> [--version <x.y.z>] [--source <name|local>] --confirm [--json]
stremiox marketplace update <id> [--check] [--source <name|local>] --confirm [--json]
stremiox marketplace remove <id> --confirm [--json]
```

`market` remains an alias for `marketplace`. Mutating commands require `--confirm`. `update --check` is read-only.

## 9. Bundled community source

- Catalog: `https://raw.githubusercontent.com/Zxldrok/StremioX/main/marketplace/community/catalog.json`
- Key id: `community-2026`
- Public key: `marketplace/community/keys/community-2026.pub.pem`, also pinned in `packages/marketplace/src/default-sources.ts`
- Signed sample: `theme/aurora-accent@1.0.0`
- Envelope digest at signing time: `d8c8b1db662948ded443f3e674c43a343f84dde72af79ce27060f7a4f154cf1e`

Maintainer tools:

```powershell
pnpm catalog:key <private-key.pem> <public-key.pem>
pnpm catalog:sign marketplace\community\catalog.unsigned.json <private-key.pem> community-2026 marketplace\community\catalog.json
pnpm validate:catalog
```

The private signing key is kept outside the repository and is never committed. `catalog:sign` emits one Ed25519 signature over the canonical payload. `validate:catalog` verifies the published signature, maps every `files` URL back to its repository file, checks each SHA-256 byte-for-byte, and revalidates the manifest with the existing package parser.

## 10. Verification evidence

- `pnpm build`, `pnpm typecheck` and `pnpm test` pass; current totals are recorded in `docs/STATUS.md`.
- `pnpm validate:catalog` reports one valid `community-2026` signature, one entry and one verified remote file set.
- `.gitattributes` marks `marketplace/community/**` as `-text`, so Windows checkouts do not convert the signed artifacts to CRLF and change their hashes. CI runs `pnpm validate:catalog` on every push and pull request to catch byte drift directly.
- `packages/marketplace/test/remote.test.ts` covers key pinning, signature threshold, wrong-key rejection, tamper detection, multi-source priority, cached fallback on network failure, source removal, local-only defaults, remote install/update provenance, and the bundled catalog.
- CLI smoke tests with isolated `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`, `TEMP` and `TMP` verified `--help`, `marketplace overview --json`, `sources add-default --confirm --json`, `sources list --json` and `browse --scope local --json` without contacting a catalog URL.
- No real Stremio installation file, shortcut, credential, account, library or user `PATH` was modified.

## 11. Residual risks

- Trust is a local decision: a source the user marks `verified` is trusted to publish catalog metadata. Package code is still constrained by the existing CSS-only theme and sandboxed extension rules.
- There is no in-overlay management panel, `doctor`, or applied self-update. Re-run the installer to self-update.
- Manual edits to `sources.json` can disable or rekey a source; the next verified refresh is authoritative. Unverified snapshots are never consumed.
- Deterministic tests use an injected fetcher; live network behavior is bounded by HTTPS-only URLs, redirect revalidation, timeouts and byte caps.
