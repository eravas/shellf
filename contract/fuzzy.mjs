// Pure: fuzzy matching for the launcher. No Qt; node tests load the same file.
//
// score(word, text): how well one query word matches one text, 0 = no match. Case-insensitive.
//   contiguous (500–1000): exact 1000 · prefix 900 · substring at a word start 800 · substring 600
//   subsequence (1–499): 100 + bonuses (letters in a row, letters at word starts) − gaps
// Fields are tiers, not weights: per query word, any contiguous match ranks by field first
// (Name > GenericName > Keywords > Exec name) and only then by how well it matched, so a
// Name match always beats a keyword-only one and an Exec name never beats a Name prefix.
// Subsequence matches ("ffx" for Firefox) rank below every contiguous match, in the same
// field order. A multi-word query must match every word; the per-word keys add up.
// Ties: shorter name first, then alphabetical.

const WORD_START = /[\s\-_./:]/;

export function score(word, text) {
  const q = String(word ?? "").toLowerCase(), t = String(text ?? "").toLowerCase();
  if (!q || !t) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 900 - Math.min(99, t.length - q.length);
  const at = t.indexOf(q);
  if (at > 0) {
    // Prefer a word-start occurrence anywhere in the text.
    for (let i = at; i >= 0 && i < t.length; i = t.indexOf(q, i + 1)) {
      if (WORD_START.test(t[i - 1])) return 800 - Math.min(99, i);
    }
    return 600 - Math.min(99, at);
  }
  // Subsequence, greedy left to right.
  let s = 100, ti = 0, run = 0, last = -1;
  for (const c of q) {
    const i = t.indexOf(c, ti);
    if (i < 0) return 0;
    if (i === last + 1) { run++; s += 10 * run; } else { run = 0; s -= Math.min(20, i - last - 1); }
    if (i === 0 || WORD_START.test(t[i - 1])) s += 15;
    last = i;
    ti = i + 1;
  }
  return Math.max(1, Math.min(499, s));
}

export const TIER = { name: 4, genericName: 3, keywords: 2, exec: 1 };
export const CONTIGUOUS = 500;

// One word against one field: contiguous matches above 10000, then the tier, then the score.
function key(s, tier) {
  if (s <= 0) return 0;
  return (s >= CONTIGUOUS ? 10000 : 0) + tier * 1001 + s;
}

const words = (q) => String(q ?? "").trim().split(/\s+/).filter((w) => w);

// fields: [[text or [texts], tier], ...] → summed key over the query's words, 0 if any word
// misses. Empty or missing texts (an empty Keywords=) never match.
export function match(query, fields) {
  let total = 0;
  for (const w of words(query)) {
    let best = 0;
    for (const [text, tier] of fields) {
      for (const part of Array.isArray(text) ? text : [text]) best = Math.max(best, key(score(w, part), tier));
    }
    if (best <= 0) return 0;
    total += best;
  }
  return total;
}

const byName = (a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name);

// apps: [{ id, name, genericName, comment, keywords, exec, icon, actions: [{ id, name, icon }] }]
// → results [{ kind: "app" | "action", id, action?, name, sub, icon, score }], best first, at
// most `max`. Empty query: every app, alphabetical, no actions. Actions are secondary
// entries, matched by their own name (Name tier) and their app's name (GenericName tier);
// one whose app is listed too goes right under the app (best action first), else it keeps
// its place.
export function rank(query, apps, max = 50) {
  const list = apps ?? [];
  if (words(query).length === 0) {
    return list.map((a) => ({ kind: "app", id: a.id, name: a.name, sub: a.genericName || a.comment || "", icon: a.icon ?? "", score: 0 }))
      .sort((a, b) => a.name.localeCompare(b.name)).slice(0, max);
  }
  const out = [];
  for (const a of list) {
    const s = match(query, [[a.name, TIER.name], [a.genericName, TIER.genericName], [a.keywords ?? [], TIER.keywords], [a.exec, TIER.exec]]);
    if (s > 0) out.push({ kind: "app", id: a.id, name: a.name, sub: a.genericName || a.comment || "", icon: a.icon ?? "", score: s });
    for (const act of a.actions ?? []) {
      const sa = match(query, [[act.name, TIER.name], [a.name, TIER.genericName]]);
      if (sa > 0) out.push({ kind: "action", id: a.id, action: act.id, name: act.name, sub: a.name, icon: act.icon || a.icon || "", score: sa });
    }
  }
  out.sort((a, b) => b.score - a.score || (a.kind === b.kind ? 0 : a.kind === "app" ? -1 : 1) || byName(a, b));
  const listed = new Set();
  const actionsByApp = new Map();
  for (const x of out) {
    if (x.kind === "app") listed.add(x.id);
    else if (x.kind === "action") {
      let arr = actionsByApp.get(x.id);
      if (!arr) { arr = []; actionsByApp.set(x.id, arr); }
      arr.push(x);
    }
  }
  const grouped = [];
  for (const x of out) {
    if (x.kind === "action" && listed.has(x.id)) continue;   // placed under its app below
    grouped.push(x);
    if (x.kind === "app") {
      const sub = actionsByApp.get(x.id);
      if (sub) for (const y of sub) grouped.push(y);
    }
  }
  return grouped.slice(0, max);
}
