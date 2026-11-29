export interface PatchHtmlOptions {
  uiBuild: string;
  streamingServer: string;
  cssUrl?: string;
  jsUrl?: string;
}

export interface PatchedHtml {
  html: string;
  markers: {
    cssTag: boolean;
    jsTag: boolean;
    streamingServer: boolean;
    title: boolean;
  };
}

const STREMIOX_TITLE = "StremioX";

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function patchShellHtml(html: string, options: PatchHtmlOptions): PatchedHtml {
  const required = [
    `blob.css?ver=${options.uiBuild}`,
    `blob.js?ver=${options.uiBuild}`,
  ];
  for (const marker of required) {
    if (!html.includes(marker)) {
      throw new Error(`Unsupported shell UI assets: expected ${marker}`);
    }
  }

  // The official shell has one real <title>; later ones can live inside Angular
  // templates, so only the first is replaced.
  const titledHtml = html.replace(
    /<title(?:\s[^>]*)?>[\s\S]*?<\/title\s*>/i,
    `<title>${STREMIOX_TITLE}</title>`,
  );

  const closeHead = /<\/head\s*>/i.exec(titledHtml);
  if (!closeHead || closeHead.index === undefined) {
    throw new Error("Shell HTML has no </head> element");
  }

  const cssUrl = options.cssUrl ?? "/stremiox/inject.css";
  const jsUrl = options.jsUrl ?? "/stremiox/inject.js";
  const injection = [
    "<!-- StremioX overlay injection -->",
    `<meta name="stremiox-overlay" content="${escapeHtmlAttribute(options.streamingServer)}">`,
    `<link rel="stylesheet" href="${escapeHtmlAttribute(cssUrl)}">`,
    `<script src="${escapeHtmlAttribute(jsUrl)}"></script>`,
    "<!-- /StremioX overlay injection -->",
    "",
  ].join("\n");

  const patched = `${titledHtml.slice(0, closeHead.index)}${injection}${titledHtml.slice(closeHead.index)}`;
  return {
    html: patched,
    markers: {
      cssTag: patched.includes(cssUrl),
      jsTag: patched.includes(jsUrl),
      streamingServer: patched.includes(options.streamingServer),
      title: titledHtml !== html,
    },
  };
}
