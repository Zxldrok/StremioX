import type { CatalogSource } from "./types.js";

/** Signed catalog published from this repository. Keys are pinned here, not in the catalog. */
export const DEFAULT_COMMUNITY_SOURCE_URL =
  "https://raw.githubusercontent.com/Zxldrok/StremioX/main/marketplace/community/catalog.json";

export const DEFAULT_COMMUNITY_KEY_ID = "community-2026";

export const DEFAULT_COMMUNITY_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAM0Q0GiIZuU6aHeabhazs4t6LGzAFdn8tk750fpeNMQo=
-----END PUBLIC KEY-----`;

export function getDefaultSources(): CatalogSource[] {
  return [{
    name: "community",
    url: DEFAULT_COMMUNITY_SOURCE_URL,
    enabled: true,
    addedAt: "2026-11-29T00:00:00.000Z",
    label: "StremioX Community",
    homepage: "https://github.com/Zxldrok/StremioX",
    trust: "verified",
    publicKeys: { [DEFAULT_COMMUNITY_KEY_ID]: DEFAULT_COMMUNITY_PUBLIC_KEY },
    minSignatures: 1,
    priority: 10,
  }];
}
