import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULTS } from "../../config/defaults.mjs";
import { SCHEMA, parseConfig, stripComments } from "../../config/parse.mjs";
import { SECTIONS, KEYS } from "../../config/doc.mjs";

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const leaves = Object.entries(DEFAULTS).flatMap(([s, v]) => isObj(v) ? Object.keys(v).map((k) => `${s}.${k}`) : [s]);

test("every default has a validator and a description, and nothing else does", () => {
  assert.deepEqual([...leaves].sort(), Object.keys(SCHEMA).sort());
  assert.deepEqual([...leaves].sort(), Object.keys(KEYS).sort());
  assert.deepEqual(Object.keys(DEFAULTS).sort(), Object.keys(SECTIONS).sort());
  for (const [k, d] of Object.entries(KEYS)) assert.ok(d.text && d.allowed, k);
});

test("the commented example parses with no errors and is exactly the defaults", () => {
  const r = parseConfig(readFileSync(new URL("../../dist/config.example.json", import.meta.url), "utf8"));
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.config, DEFAULTS);
});

test("// comments: stripped outside strings, kept inside; line numbers stay", () => {
  assert.equal(stripComments('{ "a": 1 } // x'), '{ "a": 1 } ');
  assert.equal(stripComments('"http://x//y" // c\n1'), '"http://x//y" \n1');
  assert.equal(stripComments('"q\\"//" // c'), '"q\\"//" ');
  assert.equal(stripComments("// only\n{}").split("\n").length, 2);
  assert.equal(parseConfig('{\n  // a comment\n  "bar": { "edge": "right" } // tail\n}').config.bar.edge, "right");
  // A comment can't hide a syntax error: still a parse error, as before.
  assert.equal(parseConfig('{ "bar": // oops\n }').ok, false);
});
