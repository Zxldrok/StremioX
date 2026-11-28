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

export function withWebUiUrl(argumentsValue: string, url: string): string {
  const tokens = argumentsValue.trim().length === 0 ? [] : argumentsValue.trim().split(/\s+/);
  const filtered = tokens.filter((token) => !token.startsWith("--webui-url="));
  filtered.push(`--webui-url=${url}`);
  return filtered.join(" ");
}

export function withoutWebUiUrl(argumentsValue: string): string {
  return argumentsValue
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0 && !token.startsWith("--webui-url="))
    .join(" ");
}
