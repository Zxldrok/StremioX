import { stat } from "node:fs/promises";
import { isFile, readTextFile } from "@stremiox/core";
import { composeEnabledExtensions } from "@stremiox/extensions";
import { composeEnabledThemeCss } from "@stremiox/themes";
import { BRAND_CSS } from "./brand-css.js";
import { getCustomCssPath, getCustomJsPath } from "./paths.js";
import { PANEL_CSS, panelJs } from "./panel.js";

const MAX_CUSTOMIZATION_BYTES = 1024 * 1024;

const BADGE_CSS = `
/* StremioX overlay marker. Override with custom.css to hide or restyle. */
html[data-stremiox-overlay="1"] #stremiox-badge {
  position: fixed;
  z-index: 2147483000;
  left: 8px;
  bottom: 6px;
  padding: 2px 6px;
  border-radius: 3px;
  background: rgba(17, 17, 22, 0.78);
  color: #9a7cff;
  font: 600 10px/1.5 sans-serif;
  letter-spacing: 0.08em;
  pointer-events: none;
  opacity: 0.72;
}
`;

function badgeJs(token: string | undefined): string {
  const beacon = token
    ? `/stremiox/rendered?marker=overlay-js&stremiox_token=${encodeURIComponent(token)}`
    : "/stremiox/rendered?marker=overlay-js";
  return `
(function () {
  document.documentElement.setAttribute('data-stremiox-overlay', '1');
  try {
    fetch(${JSON.stringify(beacon)}, { cache: 'no-store' });
  } catch (error) {}
  document.addEventListener('DOMContentLoaded', function () {
    if (document.getElementById('stremiox-badge')) return;
    var badge = document.createElement('div');
    badge.id = 'stremiox-badge';
    badge.textContent = 'STREMIOX';
    document.body.appendChild(badge);
  });
})();
`;
}

/** U+2028/U+2029 terminate JS string literals in older engines. */
function escapeLineSeparators(text: string): string {
  return text.replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

async function readOptionalFile(target: string): Promise<string> {
  if (!(await isFile(target))) return "";
  // Check the on-disk byte count before loading the whole file into memory.
  const info = await stat(target);
  if (info.size > MAX_CUSTOMIZATION_BYTES) {
    throw new Error(`StremioX customization file is too large: ${target}`);
  }
  const contents = await readTextFile(target);
  if (Buffer.byteLength(contents, "utf8") > MAX_CUSTOMIZATION_BYTES) {
    throw new Error(`StremioX customization file is too large: ${target}`);
  }
  return `\n/* ${escapeLineSeparators(target)} */\n${contents}\n`;
}

export interface CustomizationAssets {
  css: string;
  js: string;
}

function cssComment(text: string): string {
  return `\n/* StremioX customization issues: ${escapeLineSeparators(text).replace(/\*\//g, "* /")} */\n`;
}

function jsComment(text: string): string {
  return `\n// StremioX customization issues: ${escapeLineSeparators(text)
    .replace(/[\r\n]+/g, " ")
    .replace(/\*\//g, "* /")}\n`;
}

export async function loadCustomization(
  env: NodeJS.ProcessEnv,
  showBadge: boolean,
  token?: string,
): Promise<CustomizationAssets> {
  const [themes, extensions, customCss, customJs] = await Promise.all([
    composeEnabledThemeCss(env),
    composeEnabledExtensions(env),
    readOptionalFile(getCustomCssPath(env)),
    readOptionalFile(getCustomJsPath(env)),
  ]);
  const issues = [...themes.issues, ...extensions.issues];
  const issueComment = issues.length > 0 ? cssComment(issues.join("; ")) : "";
  const jsIssueComment = issues.length > 0 ? jsComment(issues.join("; ")) : "";
  return {
    css: `/* StremioX generated overlay CSS */\n${showBadge ? BADGE_CSS : ""}${PANEL_CSS}${BRAND_CSS}${issueComment}${themes.css}${extensions.css}${customCss}`,
    js: `/* StremioX generated overlay JS */\n${showBadge ? badgeJs(token) : ""}${panelJs(token)}${jsIssueComment}${extensions.js}${customJs}`,
  };
}
