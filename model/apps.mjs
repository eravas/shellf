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

// The program an Exec line runs, as a word to match: the basename, after leading VAR=value
// assignments and wrappers (env, flatpak run, sh -c, prime-run …); a flatpak app id gives its
// last part ("org.gnome.Calculator" → "Calculator"). command: Quickshell's parsed Exec
// (field codes already gone). "" if nothing is left.
const WRAPPERS = new Set(["env", "nice", "ionice", "prime-run", "gamemoderun", "firejail", "pkexec", "dbus-run-session",
  "uwsm", "uwsm-app", "app2unit", "flatpak", "sh", "bash", "dash", "zsh", "steam-run", "mangohud"]);
export function execName(command) {
  const t = (Array.isArray(command) ? command : []).map(String);
  for (let i = 0; i < t.length; i++) {
    const tok = t[i];
    if (tok === "--" || /^[A-Za-z_][A-Za-z0-9_]*=/.test(tok) || tok.startsWith("-")) continue;   // VAR=x, options
    const base = tok.split("/").pop();
    if (!WRAPPERS.has(base)) return base.replace(/\.(AppImage|sh|py)$/i, "");
    if (["sh", "bash", "dash", "zsh"].includes(base)) {
      const c = t.indexOf("-c", i + 1);
      return c >= 0 && c + 1 < t.length ? execName(t[c + 1].trim().split(/\s+/).filter((w) => w !== "exec")) : "";
    }
    if (base === "flatpak") {
      const run = t.indexOf("run", i + 1);
      if (run < 0) return "";
      const id = t.slice(run + 1).find((x) => !x.startsWith("-"));
      return id ? id.split("/")[0].split(".").pop() : "";
    }
    if (base === "uwsm" && t[i + 1] === "app") i++;
    if (base === "env" || base === "ionice" || base === "nice") {
      while (i + 1 < t.length && /^-[unc]$/.test(t[i + 1])) i += 2;   // options that take a value
    }
  }
  return "";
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
      exec: execName(a.command),
      actions: (a.actions ?? []).filter((x) => x.name && Array.isArray(x.command) && x.command.length > 0),
    }));
}
