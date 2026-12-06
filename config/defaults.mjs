// Every config key with its default. The single source for QML and the node tests.
// What each key means is in doc.mjs; docs/config.md and dist/config.example.json are
// generated from both (node scripts/gen-config.mjs). Comments here are for code readers.
export const DEFAULTS = {
  // compact: start with the bar compact (IPC `bar compact|expand|toggle` changes it while
  // running; not saved). thickness is the default; a skin may declare its own.
  bar: { edge: "left", thickness: 56, compact: false },
  // skin | debug, per component through overrides. skin is the active skin's view (debug if
  // the fallback chain ends there); "plain" is accepted as an old name for skin.
  presentation: { default: "skin", overrides: {} },
  // skin: skins/<skin>/skin.json (falls back along its manifest's fallback, then plain, then
  // debug); brut since Stage 10e. scheme: the active skin's colour scheme (brut: light or dark).
  appearance: { skin: "brut", scheme: "light", motion: "full" },
  compositor: "auto",
  workspaces: { count: 6, names: [] },
  clock: { format: "HH:mm", dateFormat: "ddd d MMM" },
  battery: { warnPercent: 20, criticalPercent: 10 },
  volume: { step: 5 },
  brightness: { step: 5 },
  // Layouts the layout button switches between, in order (Hyprland and MangoWC).
  layout: { cycle: ["dwindle", "scrolling"], mangoCycle: ["tile", "scroller"] },
  // How long a logout/reboot/poweroff confirm waits.
  power: { confirmMs: 10000 },
  // Actions on system services are logged, not done: session (power), power profile, Wi-Fi,
  // Bluetooth, layout. Tests force it on with SHELLF_DRY_RUN=1 (they share the system bus).
  dryRun: false,
  // Hand-offs. terminal: an argv prefix that runs the rest as a command (["kitty"],
  // ["foot"], ["alacritty", "-e"]); nmtui and bluetoothctl run in it.
  apps: { terminal: ["kitty"] },
  // The notification server (org.freedesktop.Notifications). dnd: start in do-not-disturb
  // (the bar toggles it at runtime; critical notifications still pop up). timeoutMs: popup
  // time when the sender leaves it to the server. historyMax: older ones are expired.
  // SHELLF_NOTIFICATIONS=off in the environment turns the server off (dev instances).
  // savedMax / savedDays: the history kept across restarts in
  // $XDG_STATE_HOME/shellf/notifications.json (at most this many, none older than this);
  // savedMax 0 = don't save. SHELLF_STATE_DIR overrides the directory (tests).
  notifications: { enabled: true, external: "none", dnd: false, timeoutMs: 5000, historyMax: 50, popupsMax: 4, savedMax: 50, savedDays: 7 },
  // The polkit authentication agent. Off by default during development: an external agent
  // (hyprpolkitagent) is the default, so a shell crash or reload never leaves the session
  // without one; revisit after Stage 9 from the crash history. timeoutMs bounds one password
  // prompt; then the request is cancelled. SHELLF_POLKIT=off forces it off whatever the
  // config says (the test harness, dev instances).
  polkit: { enabled: false, timeoutMs: 120000 },
  // The wallpaper switcher (awww). dir: the folder whose images are the options ("" =
  // $XDG_CONFIG_HOME/shellf/wallpapers; a leading ~ is $HOME). transition: awww's
  // --transition-type; durationMs: its length; resize: crop | fit | stretch | no.
  wallpaper: { dir: "", transition: "fade", durationMs: 1000, resize: "crop" },
  // Removable storage (UDisks2). enabled: set false when offloading removable mounts & LUKS
  // unlock to an external file manager (pcmanfm-qt) + udisksctl. automount: mount a new,
  // unencrypted volume that UDisks2 marks HintAuto when it appears. LUKS volumes are never unlocked on their own.
  storage: { enabled: true, automount: false },
  // The session lock (Stage 8). fallback: the locker started when shellf can't take or keep
  // the lock (compositor refused, not confirmed within 3 s, no PAM service).
  // transitionMaxMs: how long a skin's lock view may hold an unlock PAM has already granted,
  // to play a transition (0–3000; 0 = never held). It can only delay an unlock, never cause one.
  lock: { fallback: ["swaylock"], transitionMaxMs: 0, allowEmpty: false },
  deadlines: { serviceReadyMs: 8000, processMs: 3000 },
};
