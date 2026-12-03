// Pure: desktop entries → the launcher's app list. Quickshell's DesktopEntries already masks
// Hidden=true and leaves out NoDisplay=true, but doesn't expose OnlyShowIn, NotShowIn or
// TryExec to QML. Those are read by lib/desktop-keys.sh and applied here.

// desktop-keys.sh output, one line each: "<id>\t<key>\t<value>". key: seen (the file exists,
// value = its directory), OnlyShowIn, NotShowIn, TryExec, TryExecFound ("1"/"0").
// Directories come in XDG order and the first file for an id wins, so keys from a file
// that a higher-priority one overrides are dropped.
export function parseKeys(text) {
  const out = {}, owner = {};
  for (const line of String(text ?? "").split("\n")) {
    const [id, key, value = ""] = line.split("\t");
    if (!id || !key) continue;
    if (key === "seen") {
      if (!(id in owner)) { owner[id] = value; out[id] = { onlyShowIn: [], notShowIn: [], tryExec: "", tryExecFound: true }; }
      continue;
    }
    const e = out[id];
    if (!e || owner[id] === null) continue;
    if (key === "OnlyShowIn") e.onlyShowIn = value.split(";").filter((s) => s);
    else if (key === "NotShowIn") e.notShowIn = value.split(";").filter((s) => s);
    else if (key === "TryExec") e.tryExec = value;
    else if (key === "TryExecFound") e.tryExecFound = value === "1";
    else if (key === "end") owner[id] = null;   // later files for this id are lower priority
  }
  return out;
}

// desktops: $XDG_CURRENT_DESKTOP split on ":" (the spec compares these names exactly).
export function shown(keys, desktops) {
  if (!keys) return true;
  const any = (list) => list.some((d) => desktops.includes(d));
  if (keys.onlyShowIn.length > 0 && !any(keys.onlyShowIn)) return false;
  if (keys.notShowIn.length > 0 && any(keys.notShowIn)) return false;
  if (keys.tryExec && !keys.tryExecFound) return false;
  return true;
}

// raw: plain copies of DesktopEntry fields. pending: a re-read of the keys is under way (the
// list changed); entries the keys don't know yet are held back until it ends, so a new
// OnlyShowIn=XFCE file never flashes into the list. → [{ id, name, genericName, comment, icon,
// keywords, exec, terminal, command, workingDirectory, actions: [{ id, name, icon, command }] }]
export function apps(raw, keys, desktops, pending = false) {
  return (raw ?? [])
    .filter((a) => a.name && Array.isArray(a.command) && a.command.length > 0)
    .filter((a) => !(pending && !(a.id in keys)))
    .filter((a) => shown(keys[a.id], desktops))
    .map((a) => Object.assign({}, a, {
      exec: String(a.command[0]).split("/").pop(),
      actions: (a.actions ?? []).filter((x) => x.name && Array.isArray(x.command) && x.command.length > 0),
    }));
}
