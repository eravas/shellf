// Pure: keybind cheat sheet parser & fallback data.
// Parses the user's live ~/.config/hypr/hyprland.lua or ~/.config/mango/config.conf when
// present so user-customized binds appear automatically; falls back to sectionsFor() otherwise.

function humanizeKey(raw, mainMod) {
  let k = raw.trim()
    .replace(/\bmainMod\s*\.\.\s*/g, `${mainMod} + `)
    .replace(/\.\.\s*key\b/g, "1..0")
    .replace(/["']/g, "")
    .replace(/(?:\s*\+\s*)+/g, " + ")
    .trim();
  k = k
    .replace(/\bSLASH\b/i, "/")
    .replace(/\bCOMMA\b/i, ",")
    .replace(/\bspace\b/i, "SPACE")
    .replace(/\bmouse:272\b/, "LMB")
    .replace(/\bmouse:273\b/, "RMB")
    .replace(/\bbtn_left\b/, "LMB")
    .replace(/\bbtn_right\b/, "RMB")
    .replace(/\bmouse_down\b/, "Scroll Down")
    .replace(/\bmouse_up\b/, "Scroll Up")
    .replace(/^NONE,\s*/i, "")
    .replace(/\b([a-z])\b/g, (_, ch) => ch.toUpperCase());
  return k;
}

function describeCmd(action, vars) {
  const a = action.trim();
  if (/cliphist\b/.test(a)) return "Clipboard history (cliphist)";
  if (/rofi\b.*-show\s+combi/.test(a)) return "Unified launcher (rofi)";
  if (/rofi\b.*-show\s+drun/.test(a)) return "App launcher (rofi)";
  if (/rofi\/invoke\.sh/.test(a)) return "Invoke launcher (rofi)";
  if (/shellf\s+.*cheatsheet/.test(a)) return "Keybind cheat sheet";
  if (/shellf\s+.*\bcodex\b/.test(a)) return "Codex";
  if (/shellf\s+.*bar\s+focus/.test(a)) return "Focus bar (keyboard)";
  if (/shellf\s+.*bar\s+toggle/.test(a)) return "Toggle compact bar";
  if (/shellf\s+.*powerMenu/.test(a)) return "Power menu";
  if (/shellf\s+.*popover\s+notifications/.test(a)) return "Notifications";
  if (/loginctl\s+lock-session/.test(a)) return "Lock screen";
  if (/flameshot\b/.test(a)) return "Region screenshot (flameshot)";
  if (/grim.*slurp.*satty/.test(a)) return "Region screenshot (satty)";
  if (/grim\b/.test(a)) return "Full screenshot";
  if (/volume\s+up|5%\+/.test(a) && /Audio|volume/i.test(a)) return "Volume up";
  if (/volume\s+down|5%-/.test(a) && /Audio|volume/i.test(a)) return "Volume down";
  if (/volume\s+toggleMute|DEFAULT_AUDIO_SINK.*toggle/.test(a)) return "Speaker mute";
  if (/microphone\s+toggleMute|DEFAULT_AUDIO_SOURCE.*toggle/.test(a)) return "Microphone mute";
  if (/brightness\s+up|brightnessctl.*\+/.test(a)) return "Brightness up";
  if (/brightness\s+down|brightnessctl.*-/.test(a)) return "Brightness down";
  if (/playerctl\s+play-pause/.test(a)) return "Play / Pause";
  if (/playerctl\s+next/.test(a)) return "Next track";
  if (/playerctl\s+previous/.test(a)) return "Previous track";
  if (/window\.close|killclient/.test(a)) return "Close window";
  if (/window\.float|togglefloating/.test(a)) return "Toggle floating";
  if (/window\.pseudo/.test(a)) return "Toggle pseudo-tile";
  if (/togglesplit/.test(a)) return "Toggle split (dwindle)";
  if (/switch_layout/.test(a)) return "Switch layout";
  if (/toggleworkspaceoverview/.test(a)) return "Workspace overview";
  if (/reload_config/.test(a)) return "Reload config";
  if (/hyprshutdown|dsp\.exit|dispatch\s+exit|\bquit\b/.test(a)) return "Exit compositor";
  if (/toggle_special|toggle_scratchpad/.test(a)) return "Toggle scratchpad";
  if (/special:magic|\bminimized\b/.test(a)) return "Move to scratchpad";
  if (/window\.drag|curmove/.test(a)) return "Drag window";
  if (/window\.resize|curresize/.test(a)) return "Resize window";
  const mExec = a.match(/exec_cmd\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/);
  if (mExec && vars[mExec[1]]) return `${mExec[1]} (${vars[mExec[1]]})`;
  // A literal command (generated keybinds.lua): exec_cmd("cmd") or exec_cmd([[cmd]]).
  const mLit = a.match(/exec_cmd\(\s*(?:"([^"]*)"|\[\[([\s\S]*?)\]\])\s*\)/);
  if (mLit) return (mLit[1] ?? mLit[2]).trim().slice(0, 40);
  const mSpawn = a.match(/^(?:spawn|spawn_shell),\s*(.+)$/);
  if (mSpawn) return mSpawn[1].trim();
  const mFocus = a.match(/direction\s*=\s*"(\w+)"|focusdir,\s*(\w+)/);
  if (mFocus) return `Focus ${(mFocus[1] || mFocus[2]).toLowerCase()}`;
  return a.slice(0, 40);
}

function categorize(key, desc) {
  if (/XF86|Screenshot|screenshot|Volume|Brightness|Speaker|Microphone|Play|Next track|Previous track/i.test(`${key} ${desc}`)) return "media";
  if (/Close|float|Focus|scratchpad|split|layout|overview|Reload|pseudo|Exit/i.test(desc)) return "windows";
  if (/workspace|tag|LMB|RMB|Scroll|Swipe/i.test(`${key} ${desc}`)) return "workspaces";
  return "programs";
}

function stripLuaComment(s) {
  let quote = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === "\\" && i + 1 < s.length) { i++; continue; }
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === "-" && s[i + 1] === "-") {
      return s.slice(0, i).trim();
    }
  }
  return s.trim();
}

function buildSections(entries, wsTitle) {
  const groups = {
    programs: { title: "Programs & Shell", items: [] },
    windows: { title: "Windows", items: [] },
    workspaces: { title: wsTitle, items: [] },
    media: { title: "Screenshots & Hardware", items: [] },
  };
  const seen = new Set();
  for (const [k, d, cat] of entries) {
    const sig = `${k}|${d}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    groups[cat].items.push([k, d]);
  }
  return [groups.programs, groups.windows, groups.workspaces, groups.media].filter((g) => g.items.length > 0);
}

export function parseHyprland(text) {
  if (typeof text !== "string" || text.trim() === "") return null;
  const vars = {};
  let mainMod = "SUPER";
  const entries = [];
  let arrowSeen = false, mediaSeen = false, swipeSeen = false;
  for (const rawLine of text.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("--")) continue;
    const line = stripLuaComment(trimmed);
    if (!line) continue;
    const mv = line.match(/^local\s+(\w+)\s*=\s*"([^"]+)"/);
    if (mv) {
      if (mv[1] === "mainMod") mainMod = mv[2];
      else vars[mv[1]] = mv[2];
      continue;
    }
    if (line.includes("hl.gesture(")) {
      if (!swipeSeen) { swipeSeen = true; entries.push(["3-Finger Swipe", "Switch workspace", "workspaces"]); }
      continue;
    }
    if (!line.includes("hl.bind(")) continue;
    const mb = line.match(/hl\.bind\(\s*([^,]+),\s*(.+)\)$/);
    if (!mb) continue;
    const keyExpr = mb[1], actExpr = mb[2];
    if (/key\b/.test(keyExpr) && /workspace\s*=\s*i/.test(actExpr)) {
      const hasShift = /SHIFT/i.test(keyExpr);
      entries.push([hasShift ? `${mainMod} + SHIFT + 1..0` : `${mainMod} + 1..0`, /window\.move/.test(actExpr) ? "Move window to workspace" : "Switch workspace", "workspaces"]);
      continue;
    }
    // Generated keybinds.lua spells digits out one bind per key: collapse them.
    if (/^"[^"]*\+\s*[0-9]"$/.test(keyExpr.trim()) && /workspace\s*=\s*[0-9]+/.test(actExpr)) {
      const hasShift = /SHIFT/i.test(keyExpr);
      entries.push([hasShift ? `${mainMod} + SHIFT + 1..0` : `${mainMod} + 1..0`, /window\.move/.test(actExpr) ? "Move window to workspace" : "Switch workspace", "workspaces"]);
      continue;
    }
    if (/e\+1|e-1/.test(actExpr)) {
      entries.push([`${mainMod} + Scroll`, "Previous / next workspace", "workspaces"]);
      continue;
    }
    const key = humanizeKey(keyExpr, mainMod);
    if (/\b(left|right|up|down)\b/i.test(key) && /focus/.test(actExpr)) {
      if (!arrowSeen) { arrowSeen = true; entries.push([`${mainMod} + Arrows`, "Move focus", "windows"]); }
      continue;
    }
    if (/^XF86Audio(Play|Pause|Next|Prev)/.test(key)) {
      if (!mediaSeen) { mediaSeen = true; entries.push(["Media Keys", "Play / Pause / Next / Prev", "media"]); }
      continue;
    }
    const desc = describeCmd(actExpr, vars);
    entries.push([key, desc, categorize(key, desc)]);
  }
  return entries.length >= 4 ? buildSections(entries, "Workspaces & Mouse") : null;
}

export function parseMango(text) {
  if (typeof text !== "string" || text.trim() === "") return null;
  const entries = [];
  let maxView = 0, maxTag = 0, viewMod = "SUPER", tagMod = "SUPER + SHIFT", arrowSeen = false, axisSeen = false, mediaSeen = false, swipeSeen = false;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/^\s*#.*$/, "").trim();
    if (!line) continue;
    const m = line.match(/^(bind[a-z]*|mousebind|axisbind|gesturebind)\s*=\s*([^,]+),\s*([^,]+),\s*([^,]+)(?:,\s*(.*))?$/);
    if (!m) continue;
    const [, kind, mod, keyRaw, disp, rest = ""] = m;
    if (kind === "gesturebind") {
      if (!swipeSeen && (/view/.test(disp) || /view/.test(rest))) { swipeSeen = true; entries.push(["3-Finger Swipe", "Switch tag", "workspaces"]); }
      continue;
    }
    if (kind === "axisbind") {
      if (!axisSeen) { axisSeen = true; entries.push([`${mod.replace(/\+/g, " + ")} + Scroll`, "Previous / next tag", "workspaces"]); }
      continue;
    }
    if (disp === "view" && /^\d+$/.test(keyRaw.trim())) {
      viewMod = mod.replace(/\+/g, " + ");
      maxView = Math.max(maxView, Number(keyRaw.trim()));
      continue;
    }
    if (disp === "tag" && /^\d+/.test(rest.trim())) {
      tagMod = mod.replace(/\+/g, " + ");
      maxTag = Math.max(maxTag, parseInt(rest.trim(), 10));
      continue;
    }
    if (disp === "focusdir") {
      if (!arrowSeen) { arrowSeen = true; entries.push([`${mod} + Arrows`, "Move focus", "windows"]); }
      continue;
    }
    if (/^XF86Audio(Play|Pause|Next|Prev)/.test(keyRaw.trim())) {
      if (!mediaSeen) { mediaSeen = true; entries.push(["Media Keys", "Play / Pause / Next / Prev", "media"]); }
      continue;
    }
    const key = mod.toUpperCase() === "NONE" ? humanizeKey(keyRaw, "SUPER") : `${mod.replace(/\+/g, " + ")} + ${humanizeKey(keyRaw, "SUPER")}`;
    const fullAct = rest ? `${disp},${rest}` : disp;
    const desc = describeCmd(fullAct, {});
    entries.push([key, desc, categorize(key, desc)]);
  }
  if (maxView > 0) entries.push([`${viewMod} + 1..${maxView}`, "Switch tag", "workspaces"]);
  if (maxTag > 0) entries.push([`${tagMod} + 1..${maxTag}`, "Move window to tag", "workspaces"]);
  return entries.length >= 4 ? buildSections(entries, "Tags & Mouse") : null;
}

export function sectionsFor(compositor, configText = "") {
  const isMango = compositor === "ext-workspace" || compositor === "mango";
  const parsed = isMango ? parseMango(configText) : compositor === "hyprland" ? parseHyprland(configText) : null;
  if (parsed) return parsed;
  const programs = {
    title: "Programs & Shell",
    items: [
      ["SUPER + SPACE", "Unified launcher (rofi)"],
      ["SUPER + Q", "Terminal (kitty)"],
      ["SUPER + E", "File manager (pcmanfm-qt)"],
      ["SUPER + R", "App launcher (rofi)"],
      ["SUPER + SHIFT + V", "Clipboard history (cliphist)"],
      ["SUPER + N", "Notifications"],
      ["SUPER + L", "Lock screen"],
      ["SUPER + SHIFT + Q", "Power menu"],
      ["SUPER + /", "Keybind cheat sheet"],
    ],
  };
  const windows = {
    title: "Windows",
    items: [
      ["SUPER + C", "Close window"],
      ["SUPER + V", "Toggle floating"],
      ["SUPER + Arrows", "Move focus"],
      ["SUPER + S", "Toggle scratchpad"],
      ["SUPER + SHIFT + S", isMango ? "Send to scratchpad" : "Move to scratchpad"],
      isMango ? ["SUPER + J", "Switch layout"] : ["SUPER + J", "Toggle split (dwindle)"],
      isMango ? ["SUPER + TAB", "Workspace overview"] : ["SUPER + P", "Toggle pseudo-tile"],
      isMango ? ["SUPER + CTRL + R", "Reload config"] : ["SUPER + M", "Exit compositor"],
    ].concat(isMango ? [["SUPER + M", "Exit compositor"]] : []),
  };
  const workspaces = {
    title: isMango ? "Tags & Mouse" : "Workspaces & Mouse",
    items: [
      [isMango ? "SUPER + 1..9" : "SUPER + 1..0", isMango ? "Switch tag" : "Switch workspace"],
      [isMango ? "SUPER + SHIFT + 1..9" : "SUPER + SHIFT + 1..0", isMango ? "Move window to tag" : "Move window to workspace"],
      ["SUPER + Scroll", "Previous / next workspace"],
      ["3-Finger Swipe", "Switch workspace"],
      ["SUPER + LMB", "Drag window"],
      ["SUPER + RMB", "Resize window"],
    ],
  };
  const media = {
    title: "Screenshots & Hardware",
    items: [
      ["SUPER + SHIFT + R", "Region screenshot (flameshot)"],
      ["SUPER + SHIFT + F", "Full screenshot"],
      ["Vol Up / Down / Mute", "Speaker volume / mute"],
      ["Mic Mute", "Microphone mute"],
      ["Brightness Up / Down", "Screen brightness"],
      ["Media Keys", "Play / Pause / Next / Prev"],
    ],
  };
  return [programs, windows, workspaces, media];
}

export const BAR_KEYBOARD_SECTION = {
  title: "Bar (Keyboard)",
  items: [
    ["SUPER + B", "Focus bar / exit to desktop"],
    ["SUPER + SHIFT + B", "Toggle compact bar"],
    ["Tab / Arrows / h, j", "Move bar focus"],
    ["Enter / Space", "Open panel / toggle / mute"],
    ["+ / -", "Step volume / mic / brightness"],
    ["m", "Secondary action (mixer / menu)"],
    ["Esc", "Close panel → bar → desktop"],
  ],
};
