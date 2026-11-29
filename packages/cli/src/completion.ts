import { STREMIOX_VERSION } from "@stremiox/core";

/**
 * Static completion data. The generated PowerShell completer never invokes
 * StremioX, reads state, touches the network or writes a user profile: it only
 * suggests command paths, options and a small set of literal option values.
 */
const THEME_COMMANDS = ["list", "install", "enable", "disable", "uninstall"];
const EXTENSION_COMMANDS = [...THEME_COMMANDS];
const MARKETPLACE_COMMANDS = ["browse", "show", "overview", "install", "update", "remove", "sources", "publish"];
const SOURCE_COMMANDS = ["list", "paths", "audit", "add-default", "add", "remove", "refresh"];
const PUBLISH_COMMANDS = ["info", "validate", "template"];

const SUBCOMMANDS: Record<string, string[]> = {
  __root: [
    "detect", "backup", "apply", "remove", "install", "uninstall", "update", "doctor",
    "status", "overlay", "themes", "theme", "extensions", "extension", "marketplace",
    "market", "completion",
  ],
  backup: ["create", "list", "verify", "restore"],
  overlay: ["start", "status", "stop", "serve"],
  completion: ["powershell", "pwsh"],
  "marketplace.sources": SOURCE_COMMANDS,
  "marketplace.publish": PUBLISH_COMMANDS,
};
for (const alias of ["themes", "theme"]) SUBCOMMANDS[alias] = THEME_COMMANDS;
for (const alias of ["extensions", "extension"]) SUBCOMMANDS[alias] = EXTENSION_COMMANDS;
for (const alias of ["marketplace", "market"]) SUBCOMMANDS[alias] = MARKETPLACE_COMMANDS;
for (const alias of ["marketplace.sources", "market.sources"]) SUBCOMMANDS[alias] = SOURCE_COMMANDS;
for (const alias of ["marketplace.publish", "market.publish"]) SUBCOMMANDS[alias] = PUBLISH_COMMANDS;

const FLAGS: Record<string, string[]> = {
  __root: ["--help", "--version"],
  detect: ["--json"],
  "backup.create": ["--label", "--path", "--json"],
  "backup.list": ["--json"],
  "backup.verify": ["--json"],
  "backup.restore": ["--confirm", "--json"],
  apply: ["--strategy", "--webui-url", "--shortcut", "--confirm", "--json"],
  remove: ["--confirm", "--json"],
  install: ["--confirm", "--strategy", "--shortcut", "--port", "--no-overlay", "--json"],
  uninstall: ["--confirm", "--json"],
  update: ["--check", "--confirm", "--json"],
  doctor: ["--offline", "--json"],
  status: ["--json"],
  "overlay.start": ["--port", "--backend-port", "--source", "--ui-build", "--json"],
  "overlay.status": ["--json"],
  "overlay.stop": ["--json"],
  "themes.list": ["--json"],
  "themes.install": ["--shell-version", "--ui-build", "--json"],
  "themes.enable": ["--json"],
  "themes.disable": ["--json"],
  "themes.uninstall": ["--confirm", "--json"],
  "extensions.list": ["--json"],
  "extensions.install": ["--shell-version", "--ui-build", "--json"],
  "extensions.enable": ["--json"],
  "extensions.disable": ["--json"],
  "extensions.uninstall": ["--confirm", "--json"],
  "marketplace.browse": ["--kind", "--scope", "--source", "--json"],
  "marketplace.show": ["--scope", "--source", "--json"],
  "marketplace.overview": ["--scope", "--source", "--json"],
  "marketplace.install": ["--version", "--source", "--confirm", "--shell-version", "--ui-build", "--json"],
  "marketplace.update": ["--check", "--version", "--source", "--confirm", "--shell-version", "--ui-build", "--json"],
  "marketplace.remove": ["--confirm", "--json"],
  "marketplace.sources.list": ["--json"],
  "marketplace.sources.paths": ["--json"],
  "marketplace.sources.audit": ["--json"],
  "marketplace.sources.add-default": ["--confirm", "--json"],
  "marketplace.sources.add": [
    "--confirm", "--key-id", "--public-key", "--public-keys", "--trust",
    "--min-signatures", "--priority", "--label", "--homepage", "--json",
  ],
  "marketplace.sources.remove": ["--confirm", "--json"],
  "marketplace.sources.refresh": ["--json"],
  "marketplace.publish.info": ["--json"],
  "marketplace.publish.validate": ["--raw-base", "--json"],
  "marketplace.publish.template": [
    "--kind", "--id", "--name", "--author", "--author-url", "--repository", "--force", "--json",
  ],
};
for (const alias of ["theme", "themes"]) {
  for (const [suffix, flags] of Object.entries(FLAGS)) {
    if (suffix.startsWith("themes.")) FLAGS[`${alias}.${suffix.slice("themes.".length)}`] = flags;
  }
}
for (const alias of ["extension", "extensions"]) {
  for (const [suffix, flags] of Object.entries(FLAGS)) {
    if (suffix.startsWith("extensions.")) FLAGS[`${alias}.${suffix.slice("extensions.".length)}`] = flags;
  }
}
for (const alias of ["marketplace", "market"]) {
  for (const [suffix, flags] of Object.entries(FLAGS)) {
    if (suffix.startsWith("marketplace.")) FLAGS[`${alias}.${suffix.slice("marketplace.".length)}`] = flags;
  }
}

const VALUES: Record<string, string[]> = {
  "--strategy": ["managed-launcher", "shortcut-arguments"],
  "--kind": ["theme", "extension"],
  "--scope": ["all", "local", "remote"],
  "--trust": ["community", "verified"],
  "--source": ["local", "community"],
};

/** Every known command path, including leaf commands without subcommands. */
const COMMANDS: string[] = Array.from(
  new Set([
    ...Object.keys(SUBCOMMANDS),
    ...Object.entries(SUBCOMMANDS).flatMap(([key, values]) =>
      values.map((value) => (key === "__root" ? value : `${key}.${value}`)),
    ),
    ...Object.keys(FLAGS),
  ]),
).sort();

function renderArray(values: readonly string[]): string {
  return `@(${values.map((value) => `'${value}'`).join(", ")})`;
}

function renderMap(map: Record<string, string[]>): string {
  const rows = Object.entries(map)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([key, value]) => `      '${key}' = ${renderArray(value)}`);
  return `@{\n${rows.join("\n")}\n    }`;
}

/** Complete PowerShell source for `Register-ArgumentCompleter`. */
export function powershellCompletionScript(): string {
  return `# StremioX ${STREMIOX_VERSION} PowerShell completion.
# Generated by: stremiox completion powershell
# This script is static and offline. It does not modify $PROFILE.
# To enable it for the current user, save it and dot-source the saved file:
#   stremiox completion powershell | Set-Content -Encoding UTF8 (Join-Path $HOME 'Documents/WindowsPowerShell/stremiox.completion.ps1')
#   . (Join-Path $HOME 'Documents/WindowsPowerShell/stremiox.completion.ps1')

$StremioXCompletion = @{
    Commands = ${renderArray(COMMANDS)}
    Subcommands = ${renderMap(SUBCOMMANDS)}
    Flags = ${renderMap(FLAGS)}
    Values = ${renderMap(VALUES)}
  }

function Get-StremioXCompletionItems {
  param(
    [string]$Key,
    [string]$Prefix,
    [string[]]$Tokens
  )

  if ($Tokens.Count -gt 0) {
    $previous = $Tokens[$Tokens.Count - 1]
    if ($StremioXCompletion.Values.ContainsKey($previous)) {
      return @($StremioXCompletion.Values[$previous] | Where-Object { $_.StartsWith($Prefix) })
    }
  }

  if ($Prefix.StartsWith('-')) {
    $flags = @()
    if ($StremioXCompletion.Flags.ContainsKey($Key)) {
      $flags += $StremioXCompletion.Flags[$Key]
    }
    return @($flags | Sort-Object -Unique | Where-Object { $_.StartsWith($Prefix) })
  }

  $subcommands = @()
  if ($StremioXCompletion.Subcommands.ContainsKey($Key)) {
    $subcommands = $StremioXCompletion.Subcommands[$Key]
  }
  return @($subcommands | Where-Object { $_.StartsWith($Prefix) })
}

Register-ArgumentCompleter -Native -CommandName 'stremiox' -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)

  $elements = @($commandAst.CommandElements | Select-Object -Skip 1)
  if ($elements.Count -gt 0) {
    $last = $elements[$elements.Count - 1].ToString()
    if ($last -eq $wordToComplete) {
      $elements = @($elements | Select-Object -SkipLast 1)
    }
  }

  $tokens = @()
  foreach ($element in $elements) {
    $tokens += $element.ToString()
  }

  $key = '__root'
  foreach ($token in $tokens) {
    if ($token.StartsWith('-')) { continue }
    $candidate = if ($key -eq '__root') { $token } else { "$key.$token" }
    if ($StremioXCompletion.Commands -contains $candidate) {
      $key = $candidate
    } else {
      break
    }
  }

  $items = Get-StremioXCompletionItems -Key $key -Prefix $wordToComplete -Tokens $tokens
  foreach ($item in $items) {
    [System.Management.Automation.CompletionResult]::new($item, $item, 'ParameterValue', $item)
  }
}
`;
}
