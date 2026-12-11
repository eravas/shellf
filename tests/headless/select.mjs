// Which specs a changed file calls for (`run.sh --changed`). First match wins; a file that only
// changes how things look gets the specs about the bar as a whole.
const LOOKS = ["smoke", "edges", "shapes"];
const EVERYTHING = null;
const RULES = [
  [/^(docs|dist|scripts|tests\/(?!headless))|\.md$/, []],
  [/^tests\/headless\/specs\/(.+)\.mjs$/, (m) => [m[1]]],
  [/^tests\/headless\//, EVERYTHING],
  [/[Gg]reeter/, ["greeter"]],
  [/[Nn]otif|history|markup/, ["notifications", ...LOOKS]],
  [/[Pp]olkit/, ["polkit"]],
  [/[Ss]torage|udisks|gvariant/, ["storage", ...LOOKS]],
  [/Secret|Dialog/, ["polkit", "storage", "network"]],
  [/[Nn]etwork|strolabe|signal/, ["network", "codex", ...LOOKS]],
  [/[Bb]luetooth|olvelle/, ["bluetooth", "codex", ...LOOKS]],
  [/[Cc]odex|Plate|[Cc]alendar|Clock|clock/, ["codex", ...LOOKS]],
  [/[Tt]ray/, ["tray", ...LOOKS]],
  [/[Tt]askbar/, ["taskbar", ...LOOKS]],
  [/[Pp]rose|uadrant/, ["codex", ...LOOKS]],
  [/Audio|[Vv]olume|[Bb]rightness|[Ll]evel|DockRow/, ["levels", ...LOOKS]],
  [/Power|power|[Bb]attery|Profile|SystemModel|SystemTile|[Mm]etric|contract\/system/, ["power", "system", ...LOOKS]],
  [/[Ww]orkspace|compositor|Layout|layout|Slot/, ["workspaces", ...LOOKS]],
  [/[Pp]alette|[Ww]allpaper/, ["palette", "codex", "smoke"]],
  [/[Tt]heme/, ["theme", "smoke"]],
  [/[Cc]heatsheet|keybinds/, ["overlays", "smoke"]],
  [/barEdge|BarModel|contract\/bar\.mjs/, ["codex", "config", ...LOOKS]],
  [/^config\/|TokenLoader/, ["config", ...LOOKS]],
  [/sessionenv|SessionEnv|scoped-launch/, ["degraded", "levels"]],
  [/Popover|Expan|DismissSurface|^presentation\/(Bar|common)/, ["panels", "levels", "overlays", "codex", ...LOOKS]],
  [/^presentation\/ui\//, LOOKS],
  [/./, EVERYTHING],
];
export function pickSpecs(files, all) {
  const out = new Set();
  for (const f of files) {
    const [re, specs] = RULES.find(([r]) => r.test(f));
    for (const s of specs === EVERYTHING ? all : typeof specs === "function" ? specs(re.exec(f)) : specs) out.add(s);
  }
  return all.filter((n) => out.has(n));
}
