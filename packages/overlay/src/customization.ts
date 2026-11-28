import { isFile, readTextFile } from "@stremiox/core";
import { composeEnabledExtensions } from "@stremiox/extensions";
import { composeEnabledThemeCss } from "@stremiox/themes";
import { getCustomCssPath, getCustomJsPath } from "./paths.js";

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

const BADGE_JS = `
(function () {
  document.documentElement.setAttribute('data-stremiox-overlay', '1');
  try {
    fetch('/stremiox/rendered?marker=overlay-js', { cache: 'no-store' });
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

async function readOptionalFile(target: string): Promise<string> {
  if (!(await isFile(target))) return "";
  const contents = await readTextFile(target);
  if (contents.length > 1024 * 1024) {
    throw new Error(`StremioX customization file is too large: ${target}`);
  }
  return `\n/* ${target} */\n${contents}\n`;
}

export interface CustomizationAssets {
  css: string;
  js: string;
}

function cssComment(text: string): string {
  return `\n/* StremioX customization issues: ${text.replace(/\*\//g, "* /")} */\n`;
}

function jsComment(text: string): string {
  return `\n// StremioX customization issues: ${text.replace(/[\r\n]+/g, " ").replace(/\*\//g, "* /")}\n`;
}

export async function loadCustomization(
  env: NodeJS.ProcessEnv,
  showBadge: boolean,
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
    css: `/* StremioX generated overlay CSS */\n${showBadge ? BADGE_CSS : ""}${issueComment}${themes.css}${extensions.css}${customCss}`,
    js: `/* StremioX generated overlay JS */\n${showBadge ? BADGE_JS : ""}${jsIssueComment}${extensions.js}${customJs}`,
  };
}
