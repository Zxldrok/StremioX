import assert from "node:assert/strict";
import test from "node:test";
import {
  compareVersions,
  parseVersion,
  parseVersionRange,
  satisfiesRange,
  versionToString,
} from "../src/version.js";

test("parses and prints stable versions", () => {
  const version = parseVersion("4.4.181");
  assert.deepEqual(version, { major: 4, minor: 4, patch: 181 });
  assert.equal(version && versionToString(version), "4.4.181");
});

test("rejects non-stable versions", () => {
  assert.equal(parseVersion("4.4"), undefined);
  assert.equal(parseVersion("v4.4.181-beta"), undefined);
});

test("compares versions in order", () => {
  const older = parseVersion("4.4.180");
  const newer = parseVersion("4.4.181");
  assert.ok(older && newer);
  assert.ok(compareVersions(older, newer) < 0);
});

test("supports exact and bounded compatibility ranges", () => {
  const exact = parseVersionRange("4.4.181");
  const bounded = parseVersionRange(">=4.4.0 <=4.4.181");
  const version = parseVersion("4.4.181");
  assert.ok(exact && bounded && version);
  assert.equal(satisfiesRange(version, exact), true);
  assert.equal(satisfiesRange(version, bounded), true);
  assert.equal(satisfiesRange(version, parseVersionRange("4.4.180")!), false);
});

test("rejects unsupported exclusive upper bounds", () => {
  assert.equal(parseVersionRange("<4.4.181"), undefined);
});
