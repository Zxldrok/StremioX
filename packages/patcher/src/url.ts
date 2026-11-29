export function normalizeWebUiUrl(value: string): string | undefined {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "localhost") return undefined;
    if (parsed.username || parsed.password) return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

/**
 * Windows-style tokenisation: quoted values stay a single token, and a
 * backslash-escaped quote inside a quoted value is preserved literally.
 */
export function tokenizeArguments(argumentsValue: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let hasToken = false;
  let inQuotes = false;
  let backslashes = 0;

  for (const character of argumentsValue) {
    if (character === "\\") {
      backslashes += 1;
      continue;
    }
    if (character === '"') {
      current += "\\".repeat(Math.floor(backslashes / 2));
      if (backslashes % 2 === 1) current += '"';
      else inQuotes = !inQuotes;
      backslashes = 0;
      hasToken = true;
      continue;
    }
    current += "\\".repeat(backslashes);
    backslashes = 0;
    if (/\s/.test(character) && !inQuotes) {
      if (hasToken) tokens.push(current);
      current = "";
      hasToken = false;
      continue;
    }
    current += character;
    hasToken = true;
  }
  current += "\\".repeat(backslashes);
  if (hasToken) tokens.push(current);
  return tokens;
}

function quoteArgument(token: string): string {
  if (token.length === 0) return '""';
  if (!/[\s"]/.test(token)) return token;
  // Backslashes are literal except when escaping an embedded quote; only
  // double the run directly in front of a quote so parsing round-trips.
  const escaped = token.replace(/(\\*)"/g, (_match, slashes: string) =>
    `${slashes}${slashes}\\"`,
  );
  return `"${escaped}"`;
}

export function withWebUiUrl(argumentsValue: string, url: string): string {
  const tokens = tokenizeArguments(argumentsValue).filter(
    (token) => !token.startsWith("--webui-url="),
  );
  tokens.push(`--webui-url=${url}`);
  return tokens.map(quoteArgument).join(" ");
}

export function withoutWebUiUrl(argumentsValue: string): string {
  return tokenizeArguments(argumentsValue)
    .filter((token) => token.length > 0 && !token.startsWith("--webui-url="))
    .map(quoteArgument)
    .join(" ");
}
