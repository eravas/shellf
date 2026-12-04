// The session environment shellf needs from the systemd user manager (Stage 10e). A program
// shellf launches inherits shellf's environment (systemd-run --scope runs it as the
// caller's child), so a variable missing here is missing in every app started from the bar
// or launcher: without XDG_SESSION_TYPE, Chrome starts under XWayland and its web-app window
// floats unmanaged. The compositor's session config imports these (session/config:
// hyprland.lua's start hook; mango imports them itself). Pure: no Qt.
export const REQUIRED = ["WAYLAND_DISPLAY", "XDG_SESSION_TYPE", "XDG_CURRENT_DESKTOP"];

// getenv(name) → string ("" or undefined/null when unset). → [{ key: "session", message }]
export function missing(getenv) {
  return REQUIRED.filter((n) => !getenv(n)).map((n) => ({
    key: "session",
    message: `${n} is not set in shellf's environment (the systemd user manager's): apps launched from shellf inherit the gap. Import it in the compositor's session config before shellf starts (docs/install.md).`,
  }));
}
