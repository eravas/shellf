// The chosen bar edge (model/barEdge.mjs) and its contract.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as E from "../../model/barEdge.mjs";
import { derive } from "../../contract/bar.mjs";

test("a choice holds only over the config value it was made over", () => {
  const c = E.choose("top", "left");
  assert.equal(E.edgeOf(c, "left"), "top");
  assert.equal(E.edgeOf(c, "right"), "right");
  assert.equal(E.choose("left", "left"), null);
  assert.equal(E.edgeOf(null, "bottom"), "bottom");
});
test("saved and read again; anything else in the file is no choice", () => {
  const c = E.choose("top", "left");
  assert.deepEqual(E.parseChoice(E.choiceText(c)), c);
  for (const bad of ["", "{", "null", "{}", E.choiceText(null), '{"edge":"middle","over":"left"}', '{"edge":"top"}']) assert.equal(E.parseChoice(bad), null);
});
test("contract: the other three edges can be taken; a failed save is a notice", () => {
  const c = derive({ edge: "top", configured: "left", lastError: "" });
  assert.deepEqual(c.actions.filter((a) => a.enabled).map((a) => a.arg.edge), ["left", "right", "bottom"]);
  assert.equal(derive({ edge: "top", configured: "left", lastError: "full" }).level, "notice");
});
