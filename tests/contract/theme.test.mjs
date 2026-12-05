import { test } from "node:test";
import assert from "node:assert/strict";
import { derive } from "../../contract/theme.mjs";
import { validate } from "../../contract/shape.mjs";

test("theme contract: light and dark states, toggle primary action, set actions", () => {
  const light = derive({ scheme: "light", lastError: "", last: null, dryRun: false });
  assert.equal(light.state, "light");
  assert.equal(light.level, "normal");
  assert.equal(light.label, "light");
  assert.equal(light.detail.scheme, "light");
  assert.equal(validate("theme", light, "toggle", {}), "");
  assert.equal(validate("theme", light, "set", { scheme: "dark" }), "");
  assert.notEqual(validate("theme", light, "set", { scheme: "light" }), "");

  const dark = derive({ scheme: "dark", lastError: "gsettings failed", last: null, dryRun: true });
  assert.equal(dark.state, "dark");
  assert.equal(dark.level, "notice");
  assert.equal(dark.detail.lastError, "gsettings failed");
  assert.equal(validate("theme", dark, "set", { scheme: "light" }), "");
  assert.notEqual(validate("theme", dark, "set", { scheme: "dark" }), "");
});
