import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { hashText, readState, writeState } from "@stremiox/core";
import {
  buildExtensionRuntime,
  composeEnabledExtensions,
  installExtension,
  integrityCoverage,
  isSafeExtensionId,
  listExtensions,
  parseExtensionManifest,
  sanitizeCss,
  verifyInstalledExtensionIntegrity,
  writeExtensionContext,
  type ExtensionManifest,
} from "../src/index.js";

async function cleanup(root: string): Promise<void> {
  await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 }).catch(() => undefined);
}

function manifest(id: string): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id,
    name: `Extension ${id}`,
    version: "1.0.0",
    stremioShellRange: ">=4.4.0 <=4.4.181",
    permissions: ["badge", "style-css"],
    entrypoint: "main.js",
    files: { css: ["style.css"] },
  };
}

async function writePackage(
  root: string,
  id: string,
  source = "StremioX.on('ui-ready', function () {});\n",
  css = "body { --ok: 1; }\n",
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const directory = path.join(root, "source", id);
  await mkdir(directory, { recursive: true });
  const value = {
    ...manifest(id),
    integrity: {
      "main.js": await hashText(source),
      "style.css": await hashText(css),
    },
    ...overrides,
  };
  await writeFile(path.join(directory, "manifest.json"), JSON.stringify(value));
  await writeFile(path.join(directory, "main.js"), source);
  await writeFile(path.join(directory, "style.css"), css);
  return directory;
}

test("rejects ids with trailing dots/spaces and reserved Windows segments", () => {
  for (const id of ["ext.", "ext ", "con.ext", "ext.aux", "lpt9.ext", "nul"]) {
    assert.equal(isSafeExtensionId(id), false, id);
    assert.throws(() => parseExtensionManifest(manifest(id)), undefined, id);
  }
  for (const id of ["ext", "my.ext-1", "x_con"]) {
    assert.equal(isSafeExtensionId(id), true, id);
  }
  assert.throws(() => parseExtensionManifest({
    ...manifest("ext"),
    files: { css: ["assets/con/style.css"] },
  }));
  assert.throws(() => parseExtensionManifest({
    ...manifest("ext"),
    entrypoint: "con/main.js",
  }));
});

test("sanitizes @import and network url() while keeping local CSS and order", () => {
  const input = [
    "@import url(https://cdn.example.com/x.css);",
    ".a { background: url('https://evil.example/pixel.png'); }",
    ".b { background: url(//evil.example/pixel.png); }",
    ".c { background: url(data:image/png;base64,AAAA); }",
    ".d { background: url(assets/local.png); }",
    "/* @import url(http://comment.example/x.css); */",
  ].join("\n");
  const output = sanitizeCss(input);
  assert.match(output, /blocked @import/);
  assert.doesNotMatch(output, /evil\.example/);
  assert.match(output, /url\(data:image\/png;base64,AAAA\)/);
  assert.match(output, /url\(assets\/local\.png\)/);
  assert.match(output, /comment\.example/);
  assert.ok(output.indexOf(".a {") < output.indexOf(".d {"));
  assert.match(output, /about:invalid/);
});

test("rejects symlinked and hardlinked extension files", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-ext-links-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  try {
    await writeExtensionContext({ shellVersion: "4.4.181", uiBuild: "d81e11" }, env);
    const outside = path.join(root, "outside.js");
    await writeFile(outside, "StremioX.on('x', function () {});\n");

    const symlinkSource = await writePackage(root, "link-ext");
    let symlinkAvailable = true;
    try {
      await rm(path.join(symlinkSource, "main.js"));
      await symlink(outside, path.join(symlinkSource, "main.js"));
    } catch (error) {
      symlinkAvailable = false;
      t.diagnostic(`symlinks unavailable in this environment: ${String(error)}`);
    }
    if (symlinkAvailable) {
      const result = await installExtension({ source: symlinkSource, env });
      assert.equal(result.status, "incompatible");
      assert.match(result.message, /symbolic link/);
    }

    const hardSource = await writePackage(root, "hard-ext");
    await link(path.join(hardSource, "main.js"), path.join(hardSource, "extra.js"));
    const hardResult = await installExtension({ source: hardSource, env });
    assert.equal(hardResult.status, "incompatible");
    assert.match(hardResult.message, /hard link/);
  } finally {
    await cleanup(root);
  }
});

test("integrity helpers expose missing hashes and verify installed files", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-ext-integrity-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  try {
    await writeExtensionContext({ shellVersion: "4.4.181", uiBuild: "d81e11" }, env);
    const source = await writePackage(root, "integrity-ext");
    const parsed = parseExtensionManifest(manifest("integrity-ext")) as ExtensionManifest;
    const coverage = integrityCoverage(parsed);
    assert.equal(coverage.complete, false);
    assert.deepEqual(coverage.missingHashes, ["main.js", "style.css"]);

    const installed = await installExtension({ source, env });
    assert.equal(installed.status, "ok");
    const report = await verifyInstalledExtensionIntegrity("integrity-ext", env);
    assert.equal(report.complete, true);
    assert.equal(report.valid, true);

    await writeFile(path.join(installed.data!.path, "main.js"), "StremioX.on('x', fn);\n");
    const tampered = await verifyInstalledExtensionIntegrity("integrity-ext", env);
    assert.equal(tampered.valid, false);
    assert.match(tampered.issues.join(" "), /integrity mismatch/);

    const summaries = await listExtensions(env);
    assert.equal(summaries[0]?.valid, false);
  } finally {
    await cleanup(root);
  }
});

test("composition degrades one invalid extension without dropping valid ones", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "stremiox-ext-degrade-"));
  const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: path.join(root, "appdata") };
  try {
    await writeExtensionContext({ shellVersion: "4.4.181", uiBuild: "d81e11" }, env);
    const good = await writePackage(
      root,
      "good-ext",
      "StremioX.on('ui-ready', function () {});\n",
      "body { --good: 1; }\n",
    );
    const bad = await writePackage(
      root,
      "bad-ext",
      "StremioX.on('ui-ready', function () {});\n",
      "body { --bad: 1; }\n",
    );
    assert.equal((await installExtension({ source: good, env })).status, "ok");
    assert.equal((await installExtension({ source: bad, env })).status, "ok");
    await writeState({ enabledExtensions: ["bad-ext", "good-ext"] }, env);

    await writeFile(path.join(root, "appdata", "StremioX", "extensions", "bad-ext", "style.css"), "body {}\n");

    const composed = await composeEnabledExtensions(env);
    assert.deepEqual(composed.extensionIds, ["good-ext"]);
    assert.match(composed.css, /--good/);
    assert.doesNotMatch(composed.css, /--bad/);
    assert.match(composed.js, /setBadgeText/);
    assert.ok(composed.issues.some((issue) => issue.includes("bad-ext")));
    assert.deepEqual((await readState(env)).enabledExtensions, ["good-ext"]);
  } finally {
    await cleanup(root);
  }
});

/* ---------------------------- runtime harness ---------------------------- */

interface MockElement {
  tag: string;
  id: string;
  textContent: string;
  style: Record<string, string>;
  srcdoc: string;
  parentNode: unknown;
  contentWindow: unknown;
  attributes: Record<string, string>;
  listeners: Record<string, Array<(event: any) => void>>;
  setAttribute(name: string, value: string): void;
  addEventListener(name: string, fn: (event: any) => void): void;
}

function element(tag: string): MockElement {
  return {
    tag,
    id: "",
    textContent: "",
    style: {},
    srcdoc: "",
    parentNode: null,
    contentWindow: { tag },
    attributes: {},
    listeners: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); },
  };
}

class MockPort {
  onmessage: ((event: any) => void) | null = null;
  twin: MockPort | null = null;
  closed = false;
  postMessage(data: any): void {
    if (!this.closed) this.twin?.onmessage?.({ data });
  }
  close(): void { this.closed = true; }
}

function channel(): { port1: MockPort; port2: MockPort } {
  const port1 = new MockPort();
  const port2 = new MockPort();
  port1.twin = port2;
  port2.twin = port1;
  return { port1, port2 };
}

interface ParentHarness {
  frames: MockElement[];
  badge: MockElement;
  dispatch(source: unknown, origin: string, data: any): void;
  load(frame: MockElement): void;
}

function parentRuntime(js: string): ParentHarness {
  const listeners: Record<string, Array<(event: any) => void>> = {};
  const badge = element("div");
  badge.id = "stremiox-badge";
  const children: MockElement[] = [badge];
  const body = {
    appendChild(child: MockElement) { child.parentNode = body; children.push(child); },
    removeChild(child: MockElement) {
      const index = children.indexOf(child);
      if (index >= 0) children.splice(index, 1);
      child.parentNode = null;
    },
  };
  const document = {
    readyState: "complete",
    body,
    getElementById: (id: string) => (id === badge.id ? badge : null),
    createElement: (tag: string) => element(tag),
    addEventListener: (name: string, fn: (event: any) => void) => {
      (listeners[name] ??= []).push(fn);
    },
  };
  const win = {
    location: { origin: "http://127.0.0.1:1234", protocol: "http:", host: "127.0.0.1:1234" },
    addEventListener: (name: string, fn: (event: any) => void) => {
      (listeners[name] ??= []).push(fn);
    },
  };
  new Function("window", "document", "setTimeout", js)(win, document, () => undefined);
  return {
    get frames() { return children.filter((child) => child.tag === "iframe"); },
    badge,
    dispatch(source, origin, data) {
      for (const fn of listeners.message ?? []) fn({ source, origin, data });
    },
    load(frame) {
      for (const fn of frame.listeners.load ?? []) fn({});
    },
  };
}

interface ChildHarness {
  nonce: string;
  parent: unknown;
  ready: { data: any; origin: string; transfer: any[] };
  events: any[];
  dispatchFromParent(source: unknown, origin: string, data: any): void;
}

function childRuntime(srcdoc: string): ChildHarness {
  const bootstrap = srcdoc.match(/<body><script>([\s\S]*)<\/script><\/body>/)?.[1] ?? "";
  const nonce = srcdoc.match(/var expectedNonce = "([^"]+)";/)?.[1] ?? "";
  const listeners: Record<string, Array<(event: any) => void>> = {};
  const parentMessages: Array<{ data: any; origin: string; transfer: any[] }> = [];
  const events: any[] = [];
  const win: any = {
    __events: events,
    addEventListener: (name: string, fn: (event: any) => void) => {
      (listeners[name] ??= []).push(fn);
    },
  };
  const scripts: MockElement[] = [];
  const document = {
    body: { appendChild: (child: MockElement) => { scripts.push(child); } },
    createElement: (tag: string) => element(tag),
  };
  const parent = {
    postMessage: (data: any, origin: string, transfer: any[] = []) => {
      parentMessages.push({ data, origin, transfer });
    },
  };
  const MockChannel = function () { return channel(); };
  new Function(
    "window",
    "document",
    "parent",
    "MessageChannel",
    "atob",
    "TextDecoder",
    bootstrap,
  )(
    win,
    document,
    parent,
    MockChannel,
    (value: string) => Buffer.from(value, "base64").toString("binary"),
    TextDecoder,
  );

  // Execute the injected extension source so it registers its handlers.
  const script = scripts.find((candidate) => candidate.tag === "script");
  new Function("window", script?.textContent ?? "")(win);
  return {
    nonce,
    parent,
    ready: parentMessages[0]!,
    events,
    dispatchFromParent(source, origin, data) {
      for (const fn of listeners.message ?? []) fn({ source, origin, data });
    },
  };
}

function descriptor(name: string, source: string) {
  return {
    id: "runtime-ext",
    name,
    version: "1.0.0",
    permissions: ["badge" as const],
    source: Buffer.from(source, "utf8").toString("base64"),
  };
}

const EXT_SOURCE = "window.__events.push('ready:' + window.StremioX.getInfo().name);";
const LISTENER_SOURCE = "window.StremioX.on('ui-ready', function (payload) { window.__events.push('ui-ready:' + payload); });";

test("generated runtime uses null origin, nonces, explicit origins and no wildcard", () => {
  const js = buildExtensionRuntime([descriptor("</script><script>x</script>\u2028X\u2029Y", EXT_SOURCE)]);
  assert.doesNotMatch(js, /'\*'/);
  assert.match(js, /EXPECTED_ORIGIN = 'null'/);
  assert.match(js, /event\.origin !== EXPECTED_ORIGIN/);
  assert.match(js, /data\.nonce !== entry\.nonce/);
  assert.match(js, /data\.nonce !== expectedNonce/);
  assert.match(js, /event\.source !== entry\.frame\.contentWindow/);
  assert.match(js, /event\.source !== parent/);
  assert.match(js, /new MessageChannel\(\)/);
  assert.match(js, /Object\.freeze\(api\)/);
  assert.match(js, /Content-Security-Policy/);
  assert.match(js, /if \(entry\.loaded\)/);
  assert.match(js, /destroyFrame\(entry\)/);
  assert.equal(js.split("</script>").length - 1, 1, "descriptor must not inject a closing script tag");
  assert.equal(js.includes("\u2028") || js.includes("\u2029"), false);
  new Function(js);

  const escapeSource = js.slice(
    js.indexOf("function escapeForScript"),
    js.indexOf("function jsonForScript"),
  );
  const escapeForScript = new Function(`${escapeSource}; return escapeForScript;`)() as (value: string) => string;
  const escaped = escapeForScript(JSON.stringify("</script>\u2028\u2029"));
  assert.match(escaped, /\\u003c/);
  assert.match(escaped, /\\u2028/);
  assert.match(escaped, /\\u2029/);
  assert.doesNotMatch(escaped, /\\\\u003c/);
});

test("parent ignores forged postMessage events and destroys a navigated frame", () => {
  const js = buildExtensionRuntime([descriptor("Runtime", EXT_SOURCE)]);
  const parent = parentRuntime(js);
  assert.equal(parent.frames.length, 1);
  const frame = parent.frames[0]!;
  const child = childRuntime(frame.srcdoc);
  assert.equal(child.nonce.length, 32);

  parent.dispatch(frame.contentWindow, "null", {
    ...child.ready.data,
    port: child.ready.transfer[0],
  });
  assert.deepEqual(child.events, ["ready:Runtime"]);

  const forged = { source: "stremiox-extension", nonce: child.nonce, type: "action", action: "setBadgeText", payload: "FORGED" };
  parent.dispatch({ tag: "other-window" }, "null", forged);
  parent.dispatch(frame.contentWindow, "http://evil.example", forged);
  assert.equal(parent.badge.textContent, "");
  assert.equal(parent.frames.length, 1, "ignored messages must not destroy the frame");

  parent.dispatch(frame.contentWindow, "null", { ...forged, payload: "ACCEPTED" });
  assert.equal(parent.badge.textContent, "ACCEPTED");

  parent.dispatch(frame.contentWindow, "null", { ...forged, nonce: "wrong" });
  assert.equal(parent.frames.length, 0, "nonce mismatch must destroy the frame");
  parent.dispatch(frame.contentWindow, "null", { ...forged, payload: "AFTER" });
  assert.equal(parent.badge.textContent, "ACCEPTED");

  const navigationParent = parentRuntime(buildExtensionRuntime([descriptor("Runtime", EXT_SOURCE)]));
  const navigationFrame = navigationParent.frames[0]!;
  navigationParent.load(navigationFrame);
  assert.equal(navigationParent.frames.length, 1, "initial load must be allowed");
  navigationParent.load(navigationFrame);
  assert.equal(navigationParent.frames.length, 0, "frame must be destroyed on navigation");
});

test("child ignores forged parent messages with wrong origin or nonce", () => {
  const js = buildExtensionRuntime([descriptor("Runtime", LISTENER_SOURCE)]);
  const parent = parentRuntime(js);
  const child = childRuntime(parent.frames[0]!.srcdoc);
  const fakeParent = { tag: "parent" };
  const data = { source: "stremiox-parent", nonce: child.nonce, type: "ui-ready", payload: "PWNED" };

  child.dispatchFromParent(fakeParent, "http://evil.example", data);
  child.dispatchFromParent(fakeParent, "http://127.0.0.1:1234", { ...data, nonce: "wrong" });
  child.dispatchFromParent({ tag: "other" }, "http://127.0.0.1:1234", data);
  assert.deepEqual(child.events, []);

  child.dispatchFromParent(child.parent, "http://127.0.0.1:1234", data);
  assert.deepEqual(child.events, ["ui-ready:PWNED"]);
});
