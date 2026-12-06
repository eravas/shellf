// Pure: notification body markup and icon fields → safe, normalized values.
// The server advertises "body-markup" only (not hyperlinks or images), so a body may use
// <b>, <i>, <u>. Anything else is reduced to text: <a> keeps its text, <img> its alt text,
// <br> is a line break, every other tag is dropped, and text that isn't a well-formed tag
// ("a < b", "<3") stays literal. Entities are decoded once and re-escaped on the way out.

const KEEP = new Set(["b", "i", "u"]);
const ENTITIES = Object.assign(Object.create(null), { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" });
const MAX_TEXT = 2000;
const MAX_TAGS = 256;

function decode(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      const okChar = Number.isFinite(n) && n <= 0x10ffff
        && !(n >= 0xd800 && n <= 0xdfff)
        && ((n >= 0x20 && n !== 0x7f) || n === 0x09 || n === 0x0a || n === 0x0d);
      return okChar ? String.fromCodePoint(n) : m;
    }
    const k = e.toLowerCase();
    return Object.prototype.hasOwnProperty.call(ENTITIES, k) ? ENTITIES[k] : m;
  });
}

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// → { rich, text }: `rich` holds only <b>/<i>/<u>/<br> and escaped text (Qt StyledText);
// `text` is the same content as plain text. Tags are balanced; both are capped in length.
export function sanitize(body) {
  const src = String(body ?? "");
  const tag = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*?)?)\s*(\/?)>/g;
  let rich = "", text = "", at = 0, m, tagCount = 0;
  const open = [];
  const addText = (raw) => {
    if (text.length >= MAX_TEXT) return;
    const t = decode(raw).slice(0, MAX_TEXT - text.length);
    text += t;
    rich += escape(t).replace(/\r?\n/g, "<br>");
  };
  while ((m = tag.exec(src)) !== null) {
    addText(src.slice(at, m.index));
    at = tag.lastIndex;
    tagCount++;
    if (text.length >= MAX_TEXT || tagCount > MAX_TAGS) break;
    const closing = m[1] === "/", name = m[2].toLowerCase(), attrs = m[3] ?? "", selfClosing = m[4] === "/";
    if (KEEP.has(name)) {
      if (selfClosing) continue;
      if (!closing) { open.push(name); rich += `<${name}>`; }
      else if (open.includes(name)) {
        // Close everything opened after it too, so the output always nests.
        while (open.length) { const t = open.pop(); rich += `</${t}>`; if (t === name) break; }
      }
    } else if (name === "br") {
      addText("\n");
    } else if (name === "img" && !closing) {
      const alt = /\balt\s*=\s*("([^"]*)"|'([^']*)')/i.exec(attrs);
      if (alt) addText(alt[2] ?? alt[3] ?? "");
    }
    // <a>, </a> and unknown tags: dropped; their text content stays.
  }
  addText(src.slice(at));
  while (open.length) rich += `</${open.pop()}>`;
  return { rich, text };
}

// Summary is plain text by the spec: decode nothing, strip control characters, cap it.
export function plain(s, max = 200) {
  const t = String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\s*\n\s*/g, " ");
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

// Notification icon fields → { icon: theme icon name or "", image: URL or "" }.
// `image` is Quickshell's: an image://qsimage/… URL for image-data, image://icon/<x> for
// an image-path that isn't a file URL, or the file: URL itself. `appIcon` is the client's
// string: a theme name, an absolute path, or a file:// URL. An image wins over an icon.
export function icons(appIcon, image) {
  const out = { icon: "", image: "" };
  const img = String(image ?? "");
  const ICON = "image://icon/";
  if (img.startsWith(ICON)) {
    const rest = img.slice(ICON.length).split("?")[0];
    if (rest.startsWith("/")) out.image = "file://" + rest;
    else if (/^[A-Za-z0-9._-]+$/.test(rest)) out.icon = rest;
  } else if (/^(file:|image:\/\/)/.test(img)) {
    out.image = img;
  }
  const app = String(appIcon ?? "");
  if (app.startsWith("/")) { if (!out.image) out.image = "file://" + app; }
  else if (app.startsWith("file://")) { if (!out.image) out.image = app; }
  else if (/^[A-Za-z0-9._-]+$/.test(app) && !out.icon) out.icon = app;
  return out;
}
