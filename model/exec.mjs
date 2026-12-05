// Pure: a desktop entry's Exec value → argv, per the Desktop Entry Specification 1.5,
// "The Exec key" (Stage 10e). Quickshell's DesktopEntry.command was measured on 0.3.2: it
// drops %c and %k instead of filling them, and doesn't apply the string-value escapes, so
// `a\sb` became one argument "asb" (it is "a" and "b"). execString is the raw value, so
// parsing starts there. No Qt.
//
// Order, as the spec says: (1) the general string escapes of the key file (\s \n \t \r \\),
// then (2) quoting (double quotes; inside them \" \` \$ \\ stand for the character), then
// (3) field codes, per argument:
//   %% → %          %c → the Name            %k → the desktop file's path ("" if unknown)
//   %i → "--icon" "<Icon>" as two arguments, or nothing when there is no Icon
//   %f %F %u %U → nothing (the launcher opens no files or URLs); an argument that was only
//                 that code is dropped
//   %d %D %n %N %v %m (deprecated) → nothing
// Anything else after % is invalid; the entry is reported, not guessed at.
// → { argv: [string], error: "" } or { argv: [], error: "<why>" }

const DROP = new Set(["f", "F", "u", "U", "d", "D", "n", "N", "v", "m"]);

// (1) The key file's string escapes. Other backslash pairs are left as they are, for step 2.
export function unescapeValue(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== "\\" || i + 1 >= s.length) { out += c; continue; }
    const n = s[++i];
    if (n === "s") out += " ";
    else if (n === "n") out += "\n";
    else if (n === "t") out += "\t";
    else if (n === "r") out += "\r";
    else if (n === "\\") out += "\\";
    else out += "\\" + n;
  }
  return out;
}

// (2) Split into words. → [{ text, quoted }] or a string error.
export function splitWords(s) {
  const words = [];
  let cur = null, i = 0;
  const push = () => { if (cur !== null) words.push(cur); cur = null; };
  while (i < s.length) {
    const c = s[i];
    if (c === " " || c === "\t" || c === "\n") { push(); i++; continue; }
    if (c === "\"") {
      if (cur === null) cur = { text: "", quoted: true };
      else cur.quoted = true;
      i++;
      let closed = false;
      while (i < s.length) {
        const q = s[i];
        if (q === "\\" && i + 1 < s.length && "\"`$\\".includes(s[i + 1])) { cur.text += s[i + 1]; i += 2; continue; }
        if (q === "\"") { closed = true; i++; break; }
        cur.text += q; i++;
      }
      if (!closed) return "an unterminated quote";
      continue;
    }
    if (cur === null) cur = { text: "", quoted: false };
    cur.text += c; i++;
  }
  push();
  return words;
}

// (3) Field codes in one word. → [args] (0, 1 or 2) or a string error.
function expandWord(word, ctx) {
  const t = word.text;
  if (!t.includes("%")) return [t];
  // Exactly one code on its own: the multi-argument and drop-the-argument forms.
  if (!word.quoted && /^%[a-zA-Z]$/.test(t)) {
    const k = t[1];
    if (k === "i") return ctx.icon ? ["--icon", ctx.icon] : [];
    if (DROP.has(k)) return [];
  }
  let out = "";
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== "%") { out += t[i]; continue; }
    const k = t[++i];
    if (k === "%") out += "%";
    else if (k === "c") out += ctx.name ?? "";
    else if (k === "k") out += ctx.file ?? "";
    else if (k === "i") out += ctx.icon ? `--icon ${ctx.icon}` : "";   // inside a word: spec gives no form; kept as text
    else if (DROP.has(k)) { /* nothing */ }
    else return `an unknown field code %${k ?? ""}`;
  }
  return [out];
}

// ctx: { name, icon, file }
export function parseExec(raw, ctx = {}) {
  if (typeof raw !== "string" || raw.trim() === "") return { argv: [], error: "no Exec" };
  const words = splitWords(unescapeValue(raw));
  if (typeof words === "string") return { argv: [], error: `Exec has ${words}` };
  const argv = [];
  for (const w of words) {
    const r = expandWord(w, ctx);
    if (typeof r === "string") return { argv: [], error: `Exec has ${r}` };
    argv.push(...r);
  }
  if (argv.length === 0) return { argv: [], error: "Exec has no program" };
  return { argv, error: "" };
}
