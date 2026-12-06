// Pure: GVariant text, as `gdbus call` and `gdbus monitor` print it (g_variant_print with
// type annotations), → plain JS values. No Qt; node tests load the same file.
//
// tuple (a, b,)  → array      dict {k: v, ...} → object (keys as strings)
// array [a, b]   → array      variant <v>      → v
// 'str' / "str"  → string     objectpath 'p' / signature 's' → string
// b'bytes'       → string (the bytes as Latin-1 text, a trailing NUL dropped: device paths)
// [byte 0x2f, …] → array of numbers (bytesToString() turns it into text)
// true / false   → boolean    typed numbers (uint64 12, int32 -1, 0x2f, 1.5) → number
// @type value    → value      nothing → null
// Throws on text it doesn't understand; the caller reports that, never guesses.

const TYPE_WORDS = new Set(["byte", "int16", "uint16", "int32", "uint32", "int64", "uint64", "handle", "double",
  "boolean", "string", "objectpath", "signature"]);

export function parse(text) {
  const p = { s: String(text ?? ""), i: 0 };
  const v = value(p);
  ws(p);
  if (p.i < p.s.length) throw new Error(`gvariant: trailing text at ${p.i}: ${p.s.slice(p.i, p.i + 20)}`);
  return v;
}

const BASIC_TYPES = new Set(["b", "y", "n", "q", "i", "u", "x", "t", "h", "d", "s", "o", "g", "v", "?", "*", "r"]);
const RE_WS = /\s+/y;
const RE_IDENT = /[A-Za-z_][A-Za-z0-9_]*/y;
const RE_HEX12 = /[0-9a-fA-F]{1,2}/y;
const RE_OCT13 = /[0-7]{1,3}/y;
const RE_NUM = /[-+]?(0x[0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?|inf|nan)/y;

function skipType(p) {
  const ch = p.s[p.i];
  if (!ch) return false;
  if (BASIC_TYPES.has(ch)) { p.i++; return true; }
  if (ch === "a" || ch === "m") { p.i++; return skipType(p); }
  if (ch === "(") {
    p.i++;
    while (p.i < p.s.length && p.s[p.i] !== ")") {
      if (!skipType(p)) return false;
    }
    if (p.s[p.i] !== ")") return false;
    p.i++;
    return true;
  }
  if (ch === "{") {
    p.i++;
    if (!skipType(p) || !skipType(p) || p.s[p.i] !== "}") return false;
    p.i++;
    return true;
  }
  return false;
}

function ws(p) {
  RE_WS.lastIndex = p.i;
  if (RE_WS.exec(p.s)) p.i = RE_WS.lastIndex;
}
function fail(p, what) { throw new Error(`gvariant: ${what} at ${p.i}: ${JSON.stringify(p.s.slice(p.i, p.i + 20))}`); }
function eat(p, c) { ws(p); if (p.s[p.i] !== c) fail(p, `expected ${c}`); p.i++; }

function value(p) {
  ws(p);
  const c = p.s[p.i];
  if (c === undefined) fail(p, "unexpected end");
  if (c === "(") return seq(p, "(", ")");
  if (c === "[") return seq(p, "[", "]");
  if (c === "{") return dict(p);
  if (c === "<") { p.i++; const v = value(p); eat(p, ">"); return v; }
  if (c === "'" || c === '"') return str(p);
  if (c === "@") {            // @a{sv} {} or @as[] : a GVariant type annotation, skipped
    p.i++;
    if (!skipType(p)) fail(p, "bad type annotation");
    return value(p);
  }
  if (c === "b" && (p.s[p.i + 1] === "'" || p.s[p.i + 1] === '"')) {
    p.i++;
    return bytesToString(strBytes(p));
  }
  RE_IDENT.lastIndex = p.i;
  const m = RE_IDENT.exec(p.s);
  if (m) {
    const w = m[0];
    if (w === "true" || w === "false") { p.i += w.length; return w === "true"; }
    if (w === "nothing") { p.i += w.length; return null; }
    if (w === "just") { p.i += w.length; return value(p); }
    if (TYPE_WORDS.has(w)) { p.i += w.length; return value(p); }
  }
  return number(p);
}

function seq(p, open, close) {
  eat(p, open);
  const out = [];
  ws(p);
  if (p.s[p.i] === close) { p.i++; return out; }
  for (;;) {
    out.push(value(p));
    ws(p);
    if (p.s[p.i] === ",") { p.i++; ws(p); if (p.s[p.i] === close) { p.i++; return out; } continue; }
    if (p.s[p.i] === close) { p.i++; return out; }
    fail(p, `expected , or ${close}`);
  }
}

function dict(p) {
  eat(p, "{");
  const out = {};
  ws(p);
  if (p.s[p.i] === "}") { p.i++; return out; }
  for (;;) {
    const k = value(p);
    eat(p, ":");
    Object.defineProperty(out, String(k), { value: value(p), enumerable: true, writable: true, configurable: true });
    ws(p);
    if (p.s[p.i] === ",") { p.i++; continue; }
    if (p.s[p.i] === "}") { p.i++; return out; }
    fail(p, "expected , or }");
  }
}

const ESC = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", "'": "'", '"': '"' };

function str(p) {
  const q = p.s[p.i++];
  let out = "";
  while (p.i < p.s.length) {
    const c = p.s[p.i++];
    if (c === q) return out;
    if (c !== "\\") { out += c; continue; }
    const e = p.s[p.i++];
    if (e in ESC) out += ESC[e];
    else if (e === "u" || e === "U") {
      const n = e === "u" ? 4 : 8;
      const hex = p.s.slice(p.i, p.i + n);
      if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== n) fail(p, "bad unicode escape");
      const cp = parseInt(hex, 16);
      if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) fail(p, "bad unicode code point");
      out += String.fromCodePoint(cp);
      p.i += n;
    } else if (e === "x") {
      RE_HEX12.lastIndex = p.i;
      const m = RE_HEX12.exec(p.s);
      if (!m) fail(p, "bad hex escape");
      out += String.fromCharCode(parseInt(m[0], 16));
      p.i += m[0].length;
    } else if (/[0-7]/.test(e)) {
      RE_OCT13.lastIndex = p.i - 1;
      const m = RE_OCT13.exec(p.s);
      out += String.fromCharCode(parseInt(m[0], 8));
      p.i += m[0].length - 1;
    } else out += e;
  }
  fail(p, "unterminated string");
}

function pushUtf8(bytes, cp) {
  if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return false;
  if (cp < 0x80) bytes.push(cp);
  else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
  else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  return true;
}

function strBytes(p) {
  const q = p.s[p.i++];
  const bytes = [];
  while (p.i < p.s.length) {
    const c = p.s[p.i++];
    if (c === q) return bytes;
    if (c !== "\\") {
      const cp = p.s.codePointAt(p.i - 1);
      if (cp > 0xffff) p.i++;
      pushUtf8(bytes, cp);
      continue;
    }
    const e = p.s[p.i++];
    if (e in ESC) bytes.push(ESC[e].charCodeAt(0));
    else if (e === "u" || e === "U") {
      const n = e === "u" ? 4 : 8;
      const hex = p.s.slice(p.i, p.i + n);
      if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length !== n) fail(p, "bad unicode escape");
      if (!pushUtf8(bytes, parseInt(hex, 16))) fail(p, "bad unicode code point");
      p.i += n;
    } else if (e === "x") {
      RE_HEX12.lastIndex = p.i;
      const m = RE_HEX12.exec(p.s);
      if (!m) fail(p, "bad hex escape");
      bytes.push(parseInt(m[0], 16));
      p.i += m[0].length;
    } else if (/[0-7]/.test(e)) {
      RE_OCT13.lastIndex = p.i - 1;
      const m = RE_OCT13.exec(p.s);
      bytes.push(parseInt(m[0], 8) & 0xff);
      p.i += m[0].length - 1;
    } else {
      const cp = p.s.codePointAt(p.i - 1);
      if (cp > 0xffff) p.i++;
      pushUtf8(bytes, cp);
    }
  }
  fail(p, "unterminated string");
}

function decodeUtf8(bytes) {
  let out = "", i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i++];
    if (b0 < 0x80) { out += String.fromCharCode(b0); continue; }
    if ((b0 & 0xe0) === 0xc0 && i < bytes.length && (bytes[i] & 0xc0) === 0x80) {
      const cp = ((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f);
      out += cp >= 0x80 ? String.fromCodePoint(cp) : "\uFFFD";
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length && (bytes[i] & 0xc0) === 0x80 && (bytes[i + 1] & 0xc0) === 0x80) {
      const cp = ((b0 & 0x0f) << 12) | ((bytes[i] & 0x3f) << 6) | (bytes[i + 1] & 0x3f);
      i += 2;
      out += cp >= 0x800 && (cp < 0xd800 || cp > 0xdfff) ? String.fromCodePoint(cp) : "\uFFFD";
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length && (bytes[i] & 0xc0) === 0x80 && (bytes[i + 1] & 0xc0) === 0x80 && (bytes[i + 2] & 0xc0) === 0x80) {
      const cp = ((b0 & 0x07) << 18) | ((bytes[i] & 0x3f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
      i += 3;
      out += cp >= 0x10000 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "\uFFFD";
    } else {
      out += "\uFFFD";
    }
  }
  return out;
}

function number(p) {
  RE_NUM.lastIndex = p.i;
  const m = RE_NUM.exec(p.s);
  if (!m) fail(p, "unexpected text");
  p.i += m[0].length;
  if (m[1] === "inf") return m[0].startsWith("-") ? -Infinity : Infinity;
  if (m[1] === "nan") return NaN;
  return m[1].startsWith("0x") ? parseInt(m[0], 16) : Number(m[0]);
}

// [47, 100, …, 0] or "…" → "/dev/…" (UTF-8 decoded, trailing NULs dropped).
export function bytesToString(v) {
  if (typeof v === "string") return v.replace(/\0+$/, "");
  if (!Array.isArray(v)) return "";
  let end = v.length;
  while (end > 0 && v[end - 1] === 0) end--;
  return decodeUtf8(v.slice(0, end).filter((b) => b !== 0));
}
