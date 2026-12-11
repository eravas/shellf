// Pure: a page whose words are its controls (ProsePage.qml), and how it is used from the keyboard.
//
// A paragraph: { rubric, parts }, a part being plain text or a word:
//   { id, text, kind, c, … }     c: the contract it acts on
//   star     what it points at on the page's plate, if anything
//   "level"   a number: hi, the most it may be       "toggle", "do"   act: { id, arg, closes }
//   "choice"  options: [words of kind "do"], now: what it is at present (text)
//
// The keyboard types a word. Each letter narrows down the words that start with what is typed; the
// only one left (or the first of several that read the same, Tab goes on) is chosen, and Enter uses
// it: a toggle switches, a level or a choice is entered until Enter or Esc.
// State: { typed, at: the chosen word's id, inside: the entered word's id, entry: digits typed in it }

export const START = { typed: "", at: "", inside: "", entry: "" };
const put = (s, o) => Object.assign({}, s, o);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export function wordsOf(paragraphs) {
  return paragraphs.reduce((out, p) => out.concat(p.parts.filter((x) => typeof x !== "string")), []);
}
const inside = (s, words) => words.find((w) => w.id === s.inside) ?? null;
// The words that can be typed now: the page's, or what an entered choice offers.
export function live(s, words) {
  const w = inside(s, words);
  return w && w.kind === "choice" ? w.options : words;
}
export function hits(words, typed) {
  const t = typed.toLowerCase();
  return t === "" ? [] : words.filter((w) => w.text.toLowerCase().startsWith(t));
}
const chosen = (found) => (found.length > 0 && found.every((w) => same(w.text, found[0].text)) ? found[0].id : "");
const leave = (s) => put(START, { at: s.inside });

// key: "Enter" "Escape" "Tab" "Backtab" "Back" "Up" "Down" "Left" "Right", or "" with the typed `text`.
// → null when the page has no use for the key, else { s: the new state, run }, where run is null or
//   { word, go: true } | { word, step: 1 or -1 } | { word, set: number }.
export function press(s, key, text, words) {
  if (words.length === 0) return null;
  const to = (o, run = null) => ({ s: put(s, o), run });
  const w = inside(s, words);
  if (w && w.kind === "level") {
    if (key === "Up" || key === "Right") return to({ entry: "" }, { word: w, step: 1 });
    if (key === "Down" || key === "Left") return to({ entry: "" }, { word: w, step: -1 });
    if (key === "Back") return to({ entry: s.entry.slice(0, -1) });
    if (key === "Escape") return s.entry !== "" ? to({ entry: "" }) : { s: leave(s), run: null };
    if (key === "Enter") return { s: leave(s), run: s.entry !== "" ? { word: w, set: Number(s.entry) } : null };
    if (key === "Tab" || key === "Backtab") return press(leave(s), key, text, words);
    const n = /^[0-9]$/.test(text) ? String(Number(s.entry + text)) : "";
    return n !== "" && Number(n) <= w.hi ? to({ entry: n }) : to({});
  }
  const all = live(s, words);
  const step = (d) => {
    const ring = s.typed !== "" ? hits(all, s.typed) : all;
    if (ring.length === 0) return to({});
    const i = ring.findIndex((x) => x.id === s.at);
    return to({ at: ring[i < 0 ? (d > 0 ? 0 : ring.length - 1) : (i + d + ring.length) % ring.length].id });
  };
  if (key === "Tab" || key === "Right" || (w && key === "Down")) return step(1);
  if (key === "Backtab" || key === "Left" || (w && key === "Up")) return step(-1);
  if (key === "Escape") return s.typed !== "" || s.at !== "" ? to({ typed: "", at: "" }) : w ? { s: leave(s), run: null } : null;
  if (key === "Back") { const t = s.typed.slice(0, -1); return to({ typed: t, at: chosen(hits(all, t)) }); }
  if (key === "Enter" || (text === " " && s.typed === "")) {
    const x = all.find((y) => y.id === s.at);
    if (!x) return to({});
    if (x.kind === "level" || x.kind === "choice") return { s: put(START, { inside: x.id }), run: null };
    return { s: w ? leave(s) : to({ typed: "" }).s, run: { word: x, go: true } };
  }
  if (key !== "" || text === "") return null;
  // A letter no word goes on with is dropped: what was typed stays right. A digit that starts nothing
  // is the Codex's (its chapters), but never beside a level, where one is a number.
  const found = hits(all, s.typed + text);
  if (found.length === 0 && !w && s.typed === "" && /^[0-9]$/.test(text) && !words.some((x) => x.kind === "level")) return null;
  return found.length > 0 ? to({ typed: s.typed + text, at: chosen(found) }) : to({});
}

// The state once the words themselves have changed (a level from a hardware key, a device gone).
export function settle(s, words) {
  if (s.inside !== "" && !inside(s, words)) return START;
  const all = live(s, words);
  const at = all.some((w) => w.id === s.at) ? s.at : "";
  const found = hits(all, s.typed);
  const stale = s.typed !== "" && (found.length === 0 || (at !== "" && !found.some((w) => w.id === at)));
  if (at === s.at && !stale) return s;
  return put(s, { at, typed: stale ? "" : s.typed });
}

// How many of a word's first characters are highlighted.
export function lit(s, word, words) {
  if (word.id === s.at || word.id === s.inside) return word.text.length;
  return hits(live(s, words), s.typed).some((w) => w.id === word.id) ? s.typed.length : 0;
}

// What the keyboard does next, in words.
export function hint(s, words) {
  const w = inside(s, words);
  if (w && w.kind === "level") return "↑ ↓ change it, or type a number · Enter when done";
  const x = live(s, words).find((y) => y.id === s.at);
  const more = s.typed !== "" && hits(live(s, words), s.typed).length > 1 ? " · Tab for the other" : "";
  if (x) return (x.kind === "level" || x.kind === "choice" ? "Enter to change it" : w ? "Enter to take it" : "Enter to do it") + more + " · Esc to let go";
  if (w) return "Type the one to use, then Enter · Esc to leave it";
  return words.length > 0 ? "Type an underlined word, then Enter" : "";
}

// Parts → what may not be broken across lines: [{ segs: [{ text, word, from }], gap, gapIn }].
// word: the word's id or ""; from: where in it this piece starts; gap: a space follows, gapIn: the
// word's id if that space is inside it.
export function units(parts) {
  const out = [];
  let open = false;
  for (const p of parts) {
    const text = typeof p === "string" ? p : p.text, word = typeof p === "string" ? "" : p.id;
    const re = /(\s+)|(\S+)/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m[1]) {
        if (out.length > 0) { const u = out[out.length - 1]; u.gap = true; u.gapIn = word; }
        open = false;
      } else {
        const seg = { text: m[2], word, from: m.index };
        if (open) out[out.length - 1].segs.push(seg);
        else out.push({ segs: [seg], gap: false, gapIn: "" });
        open = true;
      }
    }
  }
  return out;
}
