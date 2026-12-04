// The session environment shellf needs from the systemd user manager (Stage 10e). A program
// shellf launches inherits shellf's environment (systemd-run --scope runs it as the
// caller's child), so a variable missing here would be missing in every app started from the
// bar or launcher: without XDG_SESSION_TYPE, Chrome starts under XWayland and its web-app
// window floats unmanaged. The compositor's session config imports these (session/config:
// hyprland.lua's start hook; mango imports them itself), but on Hyprland that can land after
// shellf.service has started. So when one is missing from shellf's own environment:
// - lib/scoped-launch.sh takes FORWARD's missing ones from the user manager at each launch;
// - SessionEnvModel re-reads the manager's environment after start (bounded retries) and
//   reports only what is missing there too.
// Pure: no Qt.

// Warned about when missing everywhere.
export const REQUIRED = ["WAYLAND_DISPLAY", "XDG_SESSION_TYPE", "XDG_CURRENT_DESKTOP"];
// Copied into a launch from the user manager when shellf's own environment lacks them. The
// same list is in model/lib/scoped-launch.sh (a node test keeps them equal).
export const FORWARD = ["WAYLAND_DISPLAY", "DISPLAY", "XDG_CURRENT_DESKTOP", "XDG_SESSION_TYPE", "XDG_SESSION_DESKTOP"];

const note = (n) => ({
  key: "session",
  message: `${n} is not set in shellf's environment or the systemd user manager's: apps launched from shellf lack it. Import it in the compositor's session config (docs/install.md).`,
});

// getenv(name) → string ("" or undefined/null when unset). The REQUIRED ones shellf's own
// environment lacks.
export function missingHere(getenv) {
  return REQUIRED.filter((n) => !getenv(n));
}

// `busctl --user get-property org.freedesktop.systemd1 /org/freedesktop/systemd1
// org.freedesktop.systemd1.Manager Environment` → { NAME: value }. Its form: as <n> "K=V" …,
// each string in double quotes with \" and \\ escaped.
export function parseManagerEnv(text) {
  const out = {};
  const re = /"((?:[^"\\]|\\.)*)"/g;
  let m;
  while ((m = re.exec(String(text ?? ""))) !== null) {
    const s = m[1].replace(/\\(.)/g, "$1");
    const i = s.indexOf("=");
    if (i > 0) out[s.slice(0, i)] = s.slice(i + 1);
  }
  return out;
}

// missing: missingHere()'s names; manager: parseManagerEnv()'s map, or null when it couldn't
// be read. → { notices: [{ key, message }] for those missing in both, recovered: [names] the
// manager has (launches get them) }
export function status(missing, manager) {
  const recovered = manager ? missing.filter((n) => !!manager[n]) : [];
  return { notices: missing.filter((n) => !recovered.includes(n)).map(note), recovered };
}

// Kept for the warning at start (before the manager has been read).
export function missing(getenv) {
  return missingHere(getenv).map(note);
}
