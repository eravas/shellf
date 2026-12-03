// Every config key with its default. The single source for QML and the node tests.
// What each key means is in doc.mjs; docs/config.md and dist/config.example.json are
// generated from both (node scripts/gen-config.mjs). Comments here are for code readers.
export const DEFAULTS = {
  bar: { edge: "left", thickness: 56 },
  // debug | plain | real, per component through overrides. plain falls back to debug when
  // its skin can't be read; real falls back to debug until real/ files exist.
  presentation: { default: "plain", overrides: {} },
  // The plain skin's token file: skins/plain/tokens-<scheme>.json.
  appearance: { scheme: "dark" },
  compositor: "auto",
  workspaces: { count: 6, names: [] },
  clock: { format: "HH:mm", dateFormat: "ddd d MMM" },
  battery: { warnPercent: 20, criticalPercent: 10 },
  volume: { step: 5 },
  brightness: { step: 5 },
  // Hyprland layouts the layout button switches between, in order.
  layout: { cycle: ["dwindle", "scrolling"] },
  // How long a logout/reboot/poweroff confirm waits.
  power: { confirmMs: 10000 },
  // Actions on system services are logged, not done: session (power), power profile, Wi-Fi,
  // Bluetooth, layout. Tests force it on with SHELLF_DRY_RUN=1 (they share the system bus).
  dryRun: false,
  // Hand-offs. terminal: an argv prefix that runs the rest as a command (["kitty"],
  // ["foot"], ["alacritty", "-e"]); nmtui and bluetoothctl run in it.
  apps: { terminal: ["kitty"], launcher: ["fuzzel"] },
  // The notification server (org.freedesktop.Notifications). dnd: start in do-not-disturb
  // (the bar toggles it at runtime; critical notifications still pop up). timeoutMs: popup
  // time when the sender leaves it to the server. historyMax: older ones are expired.
  // SHELLF_NOTIFICATIONS=off in the environment turns the server off (dev instances).
  // savedMax / savedDays: the history kept across restarts in
  // $XDG_STATE_HOME/shellf/notifications.json (at most this many, none older than this);
  // savedMax 0 = don't save. SHELLF_STATE_DIR overrides the directory (tests).
  notifications: { enabled: true, dnd: false, timeoutMs: 5000, historyMax: 50, popupsMax: 4, savedMax: 50, savedDays: 7 },
  // The polkit authentication agent. Off by default during development: an external agent
  // (hyprpolkitagent) is the default, so a shell crash or reload never leaves the session
  // without one; revisit after Stage 9 from the crash history. timeoutMs bounds one password
  // prompt; then the request is cancelled. SHELLF_POLKIT=off forces it off whatever the
  // config says (the test harness, dev instances).
  polkit: { enabled: false, timeoutMs: 120000 },
  // Removable storage (UDisks2). automount: mount a new, unencrypted volume that UDisks2
  // marks HintAuto when it appears. LUKS volumes are never unlocked on their own.
  storage: { automount: false },
  // The session lock (Stage 8). fallback: the locker started when shellf can't take or keep
  // the lock (compositor refused, not confirmed within 3 s, no PAM service).
  lock: { fallback: ["swaylock"] },
  deadlines: { serviceReadyMs: 8000, processMs: 3000 },
};
