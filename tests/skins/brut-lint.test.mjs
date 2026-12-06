// The brut token lint itself (tests/scripts/brut-tokens.mjs): what it catches and what it lets by.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lint, split } from "../scripts/brut-tokens.mjs";

const rules = (t) => lint(t).map((h) => h.rule);

test("catches colours, numbers, curves and font families written in QML", () => {
  assert.deepEqual(rules('color: "#1F4BFF"'), ["colour literal"]);
  assert.deepEqual(rules('color: "red"'), ["colour name"]);
  assert.deepEqual(rules("color: Qt.rgba(0, 0, 0, 0.5)"), ["colour function", "number 0.5"]);
  assert.deepEqual(rules("radius: 10"), ["number 10"]);
  assert.deepEqual(rules("width: parent.width - 12"), ["number 12"]);
  assert.deepEqual(rules("opacity: .85"), ["number .85"]);
  assert.deepEqual(rules("NumberAnimation { duration: 85; easing.type: Easing.OutCubic }"), ["curve literal", "number 85"]);
  assert.deepEqual(rules('font.family: "IBM Plex Mono"'), ["font family string"]);
  assert.deepEqual(rules("font.family: `Germania One`"), ["font family string"]);
  assert.deepEqual(rules('color: "steelblue"'), ["colour name"]);
  assert.deepEqual(rules('color: Qt.alpha(c, 0)'), ["colour function"]);
  assert.deepEqual(rules("width: 0x20"), ["number 0x20"]);
  assert.deepEqual(rules("duration: 1e2"), ["number 1e2"]);
  assert.deepEqual(rules('font { family: "Inter" }'), ["font family string"]);
});

test("lets by 0 and 1, tokens, identifiers with digits, imports, comments, \"transparent\", and allowed lines", () => {
  for (const ok of ["width: 1", "x: 0", "y: Tokens.t.space.row.height", "property real x1: 0", "anchors.margins: root.pad2",
    "import QtQuick 2.15", "pragma Singleton", "// radius: 10", 'color: "transparent"', "text: `${root.dir}tokens.json`",
    "width: 5 * 2   // token-lint: allow (because)"]) assert.deepEqual(lint(ok), [], ok);
  assert.deepEqual(rules("width: 5   // token-lint: allow"), ["number 5"]);   // a reason is required
  assert.deepEqual(rules("width: 5   // token-lint: allow (   )"), ["number 5"]);
  assert.deepEqual(rules('text: "// token-lint: allow (fake)"; width: 5'), ["number 5"]);
});

test("split: strings apart from code, ${…} counted as code, a trailing comment dropped", () => {
  const r = split('a: "x" + `y${n + 2}z` // c');
  assert.equal(r.code.replace(/\s+/g, " ").trim(), "a: + n + 2");
  assert.deepEqual(r.strings, ["x", "yz"]);
});
