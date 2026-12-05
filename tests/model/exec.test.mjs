// model/exec.mjs against the Desktop Entry Specification 1.5, "The Exec key". The strings
// below are the Exec values as they stand in a .desktop file (JS escapes doubled).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseExec, unescapeValue, splitWords } from "../../model/exec.mjs";

const ctx = { name: "Text Editor", icon: "accessories-text-editor", file: "/usr/share/applications/editor.desktop" };
const argv = (raw, c = ctx) => { const r = parseExec(raw, c); assert.equal(r.error, "", `${raw}: ${r.error}`); return r.argv; };

test("plain words, several spaces", () => {
  assert.deepEqual(argv("gedit  --new-window"), ["gedit", "--new-window"]);
});

test("spec: a literal backslash in a quoted argument is four backslashes in the file", () => {
  // File: Exec=sh -c "echo \\\\ done"  → general escapes: \\\\ → \\ ; quoting: \\ → \
  assert.deepEqual(argv('sh -c "echo \\\\\\\\ done"'), ["sh", "-c", "echo \\ done"]);
});

test("spec: a literal dollar sign in a quoted argument is \\\\$ in the file", () => {
  // File: Exec=sh -c "echo \\$HOME"  → \\$ → \$ → $
  assert.deepEqual(argv('sh -c "echo \\\\$HOME"'), ["sh", "-c", "echo $HOME"]);
});

test("quoting: spaces kept inside quotes; \\\" and \\` inside quotes", () => {
  assert.deepEqual(argv('"/opt/my app/run" --title "say \\\\"hi\\\\"" "\\\\`x\\\\`"'), ["/opt/my app/run", "--title", 'say "hi"', "`x`"]);
});

test("the general escapes apply before splitting: \\s is a space, so it splits unquoted words", () => {
  assert.deepEqual(argv("a\\sb"), ["a", "b"]);                         // Quickshell 0.3.2 gave "asb"
  assert.deepEqual(argv('echo "a\\sb"'), ["echo", "a b"]);
  assert.equal(unescapeValue("x\\ty\\\\z"), "x\ty\\z");
});

test("field codes: %f %F %u %U removed (with their argument when alone), %% → %", () => {
  assert.deepEqual(argv("app %f"), ["app"]);
  assert.deepEqual(argv("app %U --x"), ["app", "--x"]);
  assert.deepEqual(argv("app --open=%u"), ["app", "--open="]);
  assert.deepEqual(argv("printf 100%%"), ["printf", "100%"]);
});

test("field codes: %c → Name, %k → the file, %i → --icon <Icon> as two arguments", () => {
  assert.deepEqual(argv("app --class %c"), ["app", "--class", "Text Editor"]);    // Quickshell 0.3.2 dropped it
  assert.deepEqual(argv("app %k"), ["app", ctx.file]);                             // Quickshell 0.3.2 dropped it
  assert.deepEqual(argv("app %i %f"), ["app", "--icon", "accessories-text-editor"]);
  assert.deepEqual(argv("app %i", { name: "x" }), ["app"]);                         // no Icon: nothing
});

test("deprecated codes are removed", () => {
  assert.deepEqual(argv("app %d %D %n %N %v %m"), ["app"]);
});

test("invalid: an unknown field code, an unterminated quote, nothing to run", () => {
  assert.match(parseExec("app %z").error, /unknown field code %z/);
  assert.match(parseExec('app "oops').error, /unterminated quote/);
  assert.match(parseExec("%f").error, /no program/);
  assert.match(parseExec("").error, /no Exec/);
});

test("splitWords marks quoted words (a quoted lone %f stays an argument, empty)", () => {
  assert.deepEqual(splitWords('a "b c"'), [{ text: "a", quoted: false }, { text: "b c", quoted: true }]);
  assert.deepEqual(argv('app "%f"'), ["app", ""]);
});
