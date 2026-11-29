import {
  ensureDirectory,
  hashFile,
  hashText,
  isFile,
  readJsonFile,
} from "@stremiox/core";
import {
  EXTENSION_PERMISSIONS,
  parseExtensionManifest,
  scanExtensionSource,
} from "@stremiox/extensions";
import { parseThemeManifest } from "@stremiox/themes";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { MarketplaceValidationError } from "./errors.js";
import {
  assertNoSymlinks,
  assertSafeRelativePath,
  assertSafeSourceUrl,
} from "./security.js";
import {
  assertSafeId,
  isGitHubUrl,
  parseCompatibility,
  parseCreationType,
  parseDependencies,
  parseEntryPermissions,
  parseIntegrity,
  parseOptionalEntryUrl,
  parseScreenshots,
  parseStringArray,
  readKind,
  readText,
} from "./validation.js";
import {
  CREATOR_LINKS,
  CREATOR_MANIFEST_FILE,
  CREATOR_MANIFEST_SCHEMA_VERSION,
  type CreatorInfo,
  type CreatorManifest,
  type CreatorProjectValidation,
  type CreatorRawBase,
  type CreatorTemplateOptions,
  type CreatorTemplateResult,
  type MarketplaceEntry,
  type MarketplaceTrust,
  type MarketplaceValidation,
} from "./types.js";

export interface BuildCatalogEntryOptions {
  /** HTTPS base URL for raw creator files, normally the tagged GitHub repository. */
  rawBaseUrl: string;
  trust?: MarketplaceTrust;
  size?: number;
  validation?: MarketplaceValidation;
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new MarketplaceValidationError(`${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function requireText(value: unknown, label: string, maxLength: number): string {
  return readText(value, label, maxLength, { required: true }) ?? "";
}

function assertGitHubUrl(value: string, label: string): string {
  if (!isGitHubUrl(value)) {
    throw new MarketplaceValidationError(`${label} must point to github.com`);
  }
  return value;
}

/** Parses an immutable GitHub raw base; both CLI and PR validation use these rules. */
export function parseCreatorRawBase(
  value: string,
  version: string,
  label = `${CREATOR_MANIFEST_FILE} rawBaseUrl`,
): CreatorRawBase {
  let url: URL;
  try {
    url = new URL(assertSafeSourceUrl(value, label));
  } catch {
    throw new MarketplaceValidationError(`${label} must be an absolute HTTPS URL`);
  }
  if (url.hostname.toLowerCase() !== "raw.githubusercontent.com" || url.port.length > 0) {
    throw new MarketplaceValidationError(`${label} must use https://raw.githubusercontent.com`);
  }
  if (url.username.length > 0 || url.password.length > 0 || url.search.length > 0 || url.hash.length > 0) {
    throw new MarketplaceValidationError(`${label} must not contain credentials, query strings or fragments`);
  }
  if (url.pathname.includes("%")) {
    throw new MarketplaceValidationError(`${label} must not contain encoded segments`);
  }
  const segments = url.pathname.split("/").filter((segment) => segment.length > 0);
  if (segments.length < 3 || segments.length > 10) {
    throw new MarketplaceValidationError(`${label} must contain owner, repository and an immutable ref`);
  }
  const [owner, repository, ref, ...subpath] = segments;
  if (owner === undefined || !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner)) {
    throw new MarketplaceValidationError(`${label} has an invalid owner`);
  }
  if (repository === undefined || !/^[A-Za-z0-9._-]{1,100}$/.test(repository)) {
    throw new MarketplaceValidationError(`${label} has an invalid repository`);
  }
  if (ref === undefined) throw new MarketplaceValidationError(`${label} is missing its immutable ref`);
  const commit = /^[a-f0-9]{40}$/i.test(ref);
  if (!commit && ref !== version && ref !== `v${version}`) {
    throw new MarketplaceValidationError(
      `${label} must pin a commit SHA or a version tag matching the manifest version`,
    );
  }
  for (const segment of subpath) assertSafeRelativePath(segment, `${label} path`);
  const normalizedRef = commit ? ref.toLowerCase() : ref;
  const suffix = subpath.length === 0 ? "" : `/${subpath.join("/")}`;
  return {
    owner,
    repository,
    ref: normalizedRef,
    subpath,
    baseUrl: `https://raw.githubusercontent.com/${owner}/${repository}/${normalizedRef}${suffix}/`,
    repositoryUrl: `https://github.com/${owner}/${repository}`,
  };
}

/** Parses a contributor-owned `stremiox.json` descriptor without reading any files. */
export function parseCreatorManifest(value: unknown): CreatorManifest {
  const raw = requireRecord(value, CREATOR_MANIFEST_FILE);
  if (raw.schemaVersion !== CREATOR_MANIFEST_SCHEMA_VERSION) {
    throw new MarketplaceValidationError(
      `${CREATOR_MANIFEST_FILE}.schemaVersion must be ${CREATOR_MANIFEST_SCHEMA_VERSION}`,
    );
  }
  const kind = readKind(raw.kind, `${CREATOR_MANIFEST_FILE}.kind`);
  const id = assertSafeId(
    kind,
    requireText(raw.id, `${CREATOR_MANIFEST_FILE}.id`, 64),
    `${CREATOR_MANIFEST_FILE}.id`,
  );
  const version = requireText(raw.version, `${CREATOR_MANIFEST_FILE}.version`, 32);
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new MarketplaceValidationError(`${CREATOR_MANIFEST_FILE}.version must be x.y.z`);
  }
  const authorUrl = assertGitHubUrl(
    parseOptionalEntryUrl(raw.authorUrl, `${CREATOR_MANIFEST_FILE}.authorUrl`, { required: true }) ?? "",
    `${CREATOR_MANIFEST_FILE}.authorUrl`,
  );
  const repository = assertGitHubUrl(
    parseOptionalEntryUrl(raw.repository, `${CREATOR_MANIFEST_FILE}.repository`, { required: true }) ?? "",
    `${CREATOR_MANIFEST_FILE}.repository`,
  );
  const homepage = parseOptionalEntryUrl(raw.homepage, `${CREATOR_MANIFEST_FILE}.homepage`);
  const creationType = parseCreationType(raw.creationType, `${CREATOR_MANIFEST_FILE}.creationType`);
  const screenshots = parseScreenshots(raw.screenshots);
  if (screenshots.length === 0 || screenshots.length > 8) {
    throw new MarketplaceValidationError(`${CREATOR_MANIFEST_FILE}.screenshots must contain 1 to 8 images`);
  }
  const publishedAt = requireText(raw.publishedAt, `${CREATOR_MANIFEST_FILE}.publishedAt`, 40);
  if (Number.isNaN(Date.parse(publishedAt))) {
    throw new MarketplaceValidationError(`${CREATOR_MANIFEST_FILE}.publishedAt must be an ISO date`);
  }
  const integrity = parseIntegrity(raw.integrity);
  if (integrity["manifest.json"] === undefined) {
    throw new MarketplaceValidationError(`${CREATOR_MANIFEST_FILE}.integrity must include manifest.json`);
  }
  for (const screenshot of screenshots) {
    if (integrity[screenshot] === undefined) {
      throw new MarketplaceValidationError(
        `${CREATOR_MANIFEST_FILE}.integrity is missing screenshot: ${screenshot}`,
      );
    }
  }
  const permissions = parseEntryPermissions(raw.permissions, kind, `${CREATOR_MANIFEST_FILE}.permissions`);

  return {
    schemaVersion: CREATOR_MANIFEST_SCHEMA_VERSION,
    kind,
    ...(creationType === null ? {} : { creationType }),
    id,
    name: requireText(raw.name, `${CREATOR_MANIFEST_FILE}.name`, 120),
    version,
    author: requireText(raw.author, `${CREATOR_MANIFEST_FILE}.author`, 120),
    authorUrl,
    repository,
    description: requireText(raw.description, `${CREATOR_MANIFEST_FILE}.description`, 500),
    publisher: readText(raw.publisher, `${CREATOR_MANIFEST_FILE}.publisher`, 120),
    homepage,
    license: requireText(raw.license, `${CREATOR_MANIFEST_FILE}.license`, 80),
    category: requireText(raw.category, `${CREATOR_MANIFEST_FILE}.category`, 80),
    features: parseStringArray(raw.features, `${CREATOR_MANIFEST_FILE}.features`, 12, 160),
    screenshots,
    changelog: readText(raw.changelog, `${CREATOR_MANIFEST_FILE}.changelog`, 2000),
    publishedAt,
    compatibility: parseCompatibility(raw.compatibility),
    permissions,
    dependencies: parseDependencies(raw.dependencies, kind),
    integrity,
  };
}

function sameSet(left: readonly string[], right: readonly string[]): boolean {
  const a = [...left].sort();
  const b = [...right].sort();
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

/** Validates a creator checkout: both manifests, hashes, permissions and source safety. */
export async function validateCreatorProject(
  directory: string,
  options: BuildCatalogEntryOptions = { rawBaseUrl: "" },
): Promise<CreatorProjectValidation> {
  const root = path.resolve(directory);
  const manifest = parseCreatorManifest(
    await readJsonFile<unknown>(path.join(root, CREATOR_MANIFEST_FILE)),
  );
  const rawBase = parseCreatorRawBase(options.rawBaseUrl, manifest.version);
  const rawPackageManifest = await readJsonFile<unknown>(path.join(root, "manifest.json"));
  const packageManifest = manifest.kind === "theme"
    ? parseThemeManifest(rawPackageManifest)
    : parseExtensionManifest(rawPackageManifest);

  if (packageManifest.id !== manifest.id || packageManifest.version !== manifest.version) {
    throw new MarketplaceValidationError("stremiox.json id/version does not match manifest.json");
  }
  if (
    packageManifest.stremioShellRange !== manifest.compatibility.stremioShellRange ||
    packageManifest.stremioUiBuild !== manifest.compatibility.stremioUiBuild
  ) {
    throw new MarketplaceValidationError("stremiox.json compatibility does not match manifest.json");
  }
  const manifestRequires = [...packageManifest.requires].sort();
  const declaredDependencies = manifest.dependencies.map((item) => item.id).sort();
  if (!sameSet(manifestRequires, declaredDependencies)) {
    throw new MarketplaceValidationError("stremiox.json dependencies do not match manifest.json requires");
  }
  if (manifest.kind === "extension") {
    const extensionManifest = packageManifest as ReturnType<typeof parseExtensionManifest>;
    const allowed: readonly string[] = EXTENSION_PERMISSIONS;
    if (extensionManifest.permissions.some((permission) => !allowed.includes(permission))) {
      throw new MarketplaceValidationError("manifest.json requests an unsupported permission");
    }
    if (!sameSet(extensionManifest.permissions, manifest.permissions)) {
      throw new MarketplaceValidationError("stremiox.json permissions do not match manifest.json");
    }
    const entrypoint = path.resolve(root, ...extensionManifest.entrypoint.split("/"));
    await assertNoSymlinks(root, entrypoint);
    const source = await readFile(entrypoint, "utf8");
    const issues = scanExtensionSource(source);
    if (issues.length > 0) {
      throw new MarketplaceValidationError(`unsafe extension source: ${issues.join("; ")}`);
    }
  }

  const extensionManifest = packageManifest as ReturnType<typeof parseExtensionManifest>;
  const packageFiles = manifest.kind === "theme"
    ? [...packageManifest.files.css, ...packageManifest.files.assets]
    : [extensionManifest.entrypoint, ...extensionManifest.files.css, ...extensionManifest.files.assets];
  const declaredFiles = [...new Set(["manifest.json", ...packageFiles, ...manifest.screenshots])];
  const integrityPaths = Object.keys(manifest.integrity);
  if (!sameSet(declaredFiles, integrityPaths)) {
    throw new MarketplaceValidationError(
      "stremiox.json integrity paths must match manifest.json files and screenshots exactly",
    );
  }

  let size = 0;
  for (const relativePath of declaredFiles) {
    assertSafeRelativePath(relativePath, `declared file '${relativePath}'`);
    const target = path.resolve(root, ...relativePath.split("/"));
    await assertNoSymlinks(root, target);
    const info = await lstat(target).catch(() => undefined);
    if (info === undefined || !info.isFile() || !(await isFile(target))) {
      throw new MarketplaceValidationError(`missing regular file: ${relativePath}`);
    }
    const actual = await hashFile(target);
    if (actual !== manifest.integrity[relativePath]) {
      throw new MarketplaceValidationError(`SHA-256 mismatch: ${relativePath}`);
    }
    size += info.size;
  }

  const entry = buildCatalogEntryFromCreatorManifest(manifest, {
    ...options,
    rawBaseUrl: rawBase.baseUrl,
    size,
  });
  return { manifest, entry, size, files: declaredFiles.sort() };
}

/** Converts a validated creator descriptor into a signed-catalog entry. */
export function buildCatalogEntryFromCreatorManifest(
  manifest: CreatorManifest,
  options: BuildCatalogEntryOptions,
): MarketplaceEntry {
  const base = parseCreatorRawBase(options.rawBaseUrl, manifest.version).baseUrl;
  const files: Record<string, string> = {};
  for (const relativePath of Object.keys(manifest.integrity).sort()) {
    const encoded = relativePath.split("/").map((segment) => encodeURIComponent(segment)).join("/");
    files[relativePath] = `${base}${encoded}`;
  }
  return {
    kind: manifest.kind,
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    author: manifest.author,
    authorUrl: manifest.authorUrl,
    description: manifest.description,
    publisher: manifest.publisher,
    license: manifest.license,
    homepage: manifest.homepage,
    repository: manifest.repository,
    category: manifest.category,
    ...(manifest.creationType === null || manifest.creationType === undefined
      ? {}
      : { creationType: manifest.creationType }),
    ...(manifest.features.length === 0 ? {} : { features: manifest.features }),
    ...(manifest.permissions.length === 0 ? {} : { permissions: manifest.permissions }),
    ...(options.validation === undefined ? {} : { validation: options.validation }),
    changelog: manifest.changelog,
    publishedAt: manifest.publishedAt,
    size: options.size ?? 0,
    trust: options.trust ?? "community",
    screenshots: manifest.screenshots,
    integrity: manifest.integrity,
    compatibility: manifest.compatibility,
    dependencies: manifest.dependencies,
    source: `packages/${manifest.kind}/${manifest.id}@${manifest.version}`,
    localDirectory: null,
    files,
  };
}

/** Everything the in-app creator space and the CLI need to publish without credentials. */
export function getCreatorInfo(): CreatorInfo {
  return {
    manifestFile: CREATOR_MANIFEST_FILE,
    schemaVersion: CREATOR_MANIFEST_SCHEMA_VERSION,
    kinds: ["theme", "extension"],
    extensionPermissions: [...EXTENSION_PERMISSIONS],
    rules: [
      "Host the project in your own public GitHub repository.",
      "Publish a tagged release; catalog file URLs are pinned to that immutable tag.",
      "Themes are CSS-only; extensions use explicit sandbox permissions.",
      "Do not put credentials, private keys or user paths in a manifest.",
      "Open a pull request in StremioX-Marketplace; GitHub Actions validates before publication.",
    ],
    links: { ...CREATOR_LINKS },
  };
}

const THEME_CSS = `/* Replace these variables with your own CSS-only theme. */
html[data-stremiox-overlay="1"] {
  --sx-template-accent: #9a7cff;
}
`;
const EXTENSION_JS = `export function init() {
  return "stremiox-template-extension";
}
`;
const PREVIEW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
  <rect width="640" height="360" fill="#14131c"/>
  <circle cx="320" cy="160" r="72" fill="#9a7cff"/>
  <text x="320" y="285" fill="#f2f0f7" font-family="sans-serif" font-size="28" text-anchor="middle">StremioX creator template</text>
</svg>
`;

/** Writes a real, hash-correct starter project; no catalog entry is created. */
export async function writeCreatorTemplate(
  destination: string,
  options: CreatorTemplateOptions,
): Promise<CreatorTemplateResult> {
  const root = path.resolve(destination);
  const kind = options.kind;
  const id = options.id;
  const name = options.name;
  const author = options.author;
  const authorUrl = assertGitHubUrl(
    parseOptionalEntryUrl(options.authorUrl, "template authorUrl", { required: true }) ?? "",
    "template authorUrl",
  );
  const repository = assertGitHubUrl(
    parseOptionalEntryUrl(options.repository, "template repository", { required: true }) ?? "",
    "template repository",
  );
  const rootInfo = await lstat(root).catch(() => undefined);
  if (rootInfo?.isSymbolicLink()) {
    throw new MarketplaceValidationError("template destination must not be a symbolic link");
  }
  const compileFile = async (relative: string, contents: string): Promise<void> => {
    const target = path.resolve(root, ...relative.split("/"));
    const relativeTarget = path.relative(root, target);
    if (relativeTarget.startsWith("..") || path.isAbsolute(relativeTarget)) {
      throw new MarketplaceValidationError(`template file escapes its destination: ${relative}`);
    }
    await assertNoSymlinks(root, target);
    if (!options.overwrite && await isFile(target)) {
      throw new MarketplaceValidationError(`template file already exists: ${relative}`);
    }
    await mkdir(path.dirname(target), { recursive: true });
    await assertNoSymlinks(root, target);
    await writeFile(target, contents, "utf8");
  };

  const packageFile = kind === "theme" ? "theme.css" : "main.js";
  const source = kind === "theme" ? THEME_CSS : EXTENSION_JS;
  const sourceHash = await hashText(source);
  const previewHash = await hashText(PREVIEW_SVG);
  const packageManifest: Record<string, unknown> = {
    schemaVersion: 1,
    id,
    name,
    version: "1.0.0",
    author,
    description: `Official StremioX ${kind} template.`,
    stremioShellRange: ">=4.4.0 <=4.5.0",
    stremioUiBuild: null,
    files: kind === "theme" ? { css: ["theme.css"], assets: [] } : { css: [], assets: [] },
    requires: [],
    integrity: { [packageFile]: sourceHash },
  };
  if (kind === "extension") {
    Object.assign(packageManifest, { permissions: ["notice"], entrypoint: "main.js" });
  }
  const manifestText = `${JSON.stringify(packageManifest, null, 2)}\n`;
  const manifestHash = await hashText(manifestText);
  const creatorManifest: CreatorManifest = {
    schemaVersion: CREATOR_MANIFEST_SCHEMA_VERSION,
    kind,
    id,
    name,
    version: "1.0.0",
    author,
    authorUrl,
    repository,
    description: `Official StremioX ${kind} template, ready for your changes.`,
    publisher: author,
    homepage: repository,
    license: "MIT",
    category: kind === "theme" ? "appearance" : "utility",
    ...(kind === "extension" ? { creationType: "utility" } : {}),
    features: kind === "theme"
      ? ["CSS-only customization", "Existing StremioX theme installer"]
      : ["Explicit notice permission", "Sandboxed extension runtime"],
    screenshots: ["screenshots/preview.svg"],
    changelog: "Template bootstrap.",
    publishedAt: new Date(0).toISOString(),
    compatibility: {
      stremioShellRange: ">=4.4.0 <=4.5.0",
      stremioUiBuild: null,
      serverHash: null,
    },
    permissions: kind === "extension" ? ["notice"] : [],
    dependencies: [],
    integrity: {
      "manifest.json": manifestHash,
      [packageFile]: sourceHash,
      "screenshots/preview.svg": previewHash,
    },
  };
  parseCreatorManifest(creatorManifest);
  if (kind === "theme") parseThemeManifest(packageManifest);
  else parseExtensionManifest(packageManifest);
  const creatorText = `${JSON.stringify(creatorManifest, null, 2)}\n`;
  const readme = [
    `# ${name}`,
    "",
    "Official StremioX creator template. Replace the placeholder values, keep the SHA-256 map in sync, and publish the repository on GitHub.",
    "",
    "1. Replace this README and the placeholder ids, names and URLs.",
    "2. Commit, tag the release (`v1.0.0`) and push it to your own GitHub repository.",
    "3. Validate the tagged bytes locally:",
    "",
    "```powershell",
    "stremiox marketplace publish validate . --raw-base https://raw.githubusercontent.com/OWNER/REPO/v1.0.0/",
    "```",
    "",
    "4. Add `submissions/<id>@<version>.json` to the central marketplace repository and open a pull request:",
    "",
    "```json",
    `{ "schemaVersion": 1, "id": "${id}", "version": "1.0.0",`,
    `  "rawBaseUrl": "https://raw.githubusercontent.com/OWNER/REPO/v1.0.0/" }`,
    "```",
    "",
    `Full guide: ${CREATOR_LINKS.guide}. StremioX never asks for GitHub credentials.`,
    "",
  ].join("\n");

  const files = [
    ["manifest.json", manifestText],
    [CREATOR_MANIFEST_FILE, creatorText],
    [packageFile, source],
    ["screenshots/preview.svg", PREVIEW_SVG],
    ["README.md", readme],
  ] as const;
  await ensureDirectory(root);
  for (const [relative, contents] of files) await compileFile(relative, contents);
  return { directory: root, files: files.map(([relative]) => relative) };
}
