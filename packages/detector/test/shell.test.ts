import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SHELL_SOURCE_URL,
  detectShellRuntime,
  parseShellBuildFromHtml,
  parseShellSourceUrlFromServer,
  parseShellVersionFromBundle,
  validateShellSourceUrl,
  type ShellFetcher,
} from "../src/shell.js";

const SOURCE = "https://fixture.invalid/shell-v4.4/";
const HTML = `<!doctype html><html><head><link rel="stylesheet" href="blob.css?ver=d81e11"><script src="blob.js?ver=d81e11"></script></head><body></body></html>`;
const BUNDLE = `var E={};E.exports={displayName:"Stremio",name:"stremio",version:"4.4.183",website:"https://www.stremio.com"};`;

function fixtureFetcher(bundle = BUNDLE): ShellFetcher {
  return async (url) => ({
    status: 200,
    body: url.includes("blob.js?ver=d81e11") ? bundle : HTML,
  });
}

test("parses the shell build id and semantic version from real asset shapes", () => {
  assert.equal(parseShellBuildFromHtml(HTML), "d81e11");
  assert.equal(parseShellVersionFromBundle(BUNDLE), "4.4.183");
  assert.equal(parseShellVersionFromBundle("version: 4.4.181"), null);
});

test("reads the configured shell channel from Stremio server.js", () => {
  const server = `argv = require('minimist')(process.argv.slice(2)), webUILocation = argv["webui-location"] || process.env.WEBUI_LOCATION || "https://app.strem.io/shell-v4.4/", cache = {};`;
  assert.equal(parseShellSourceUrlFromServer(server), DEFAULT_SHELL_SOURCE_URL);
  assert.equal(parseShellSourceUrlFromServer("var x = 1;"), null);
});

test("rejects insecure shell sources except explicit loopback fixtures", () => {
  assert.equal(validateShellSourceUrl("http://example.invalid/shell/"), undefined);
  assert.equal(validateShellSourceUrl("https://user:pass@example.invalid/"), undefined);
  assert.equal(validateShellSourceUrl("http://127.0.0.1:11470/"), "http://127.0.0.1:11470/");
});

test("detects the served shell version without using the Desktop version", async () => {
  const result = await detectShellRuntime({ sourceUrl: SOURCE, fetcher: fixtureFetcher() });
  assert.equal(result.status, "detected");
  assert.equal(result.shellVersion, "4.4.183");
  assert.equal(result.uiBuild, "d81e11");
  assert.equal(result.sourceUrl, SOURCE);
  assert.match(result.evidence.htmlSha256 ?? "", /^[a-f0-9]{64}$/);
  assert.match(result.evidence.bundleSha256 ?? "", /^[a-f0-9]{64}$/);
});

test("reports unknown compatibility when the bundle has no parseable version", async () => {
  const result = await detectShellRuntime({
    sourceUrl: SOURCE,
    fetcher: fixtureFetcher("window.__SHELL__ = {};"),
  });
  assert.equal(result.status, "unknown");
  assert.equal(result.shellVersion, null);
  assert.equal(result.uiBuild, "d81e11");
  assert.match(result.message, /version could not be parsed/);
});
