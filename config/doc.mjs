// Pure: what every config key means, for the generated reference (docs/config.md) and the
// commented example (dist/config.example.json): `node scripts/gen-config.mjs`. Defaults
// come from defaults.mjs and are never repeated here; tests/config/doc.test.mjs fails if a
// key is missing here, or is described here but no longer exists.
//   SECTIONS: top-level key → one line about the section.
//   KEYS: "section.key" (or a top-level leaf) → { allowed, text }.

export const SECTIONS = {
  bar: "The bar: one per screen, on the left or right edge.",
  presentation: "How each component is drawn. plain uses the plain skin; debug is the plain-text fallback every component keeps.",
  appearance: "The plain skin's look.",
  compositor: "Which compositor back end reads workspaces.",
  workspaces: "The workspace indicator.",
  clock: "The clock (ticks once a minute, on the minute).",
  battery: "Battery thresholds (the item's level).",
  volume: "Volume buttons and scroll.",
  brightness: "Brightness buttons and scroll.",
  layout: "Hyprland's layout button.",
  power: "The power menu (logout, reboot, power off).",
  dryRun: "Development switch.",
  apps: "Programs shellf hands off to. Each is a command and its arguments, as a list.",
  notifications: "The notification server (org.freedesktop.Notifications).",
  polkit: "The polkit authentication agent.",
  storage: "Removable storage (UDisks2).",
  lock: "The session lock.",
  deadlines: "Upper bounds on every wait (IPC, D-Bus, processes). Raise them on a slow machine.",
};

export const KEYS = {
  "bar.edge": { allowed: '"left" or "right"', text: "The screen edge the bar sits on." },
  "bar.thickness": { allowed: "8–400 (px)", text: "The bar's width." },
  "presentation.default": { allowed: '"plain", "debug" or "real"', text: "The presentation for every component. plain falls back to debug when its skin can't be read; real falls back to debug until real/ files exist." },
  "presentation.overrides": { allowed: 'an object: component name → "plain", "debug" or "real"', text: 'Per-component exceptions, e.g. { "clock": "debug" }.' },
  "appearance.scheme": { allowed: 'a scheme name (lowercase), e.g. "dark"', text: "Reads skins/plain/tokens-<scheme>.json; a missing file falls back to dark." },
  "compositor": { allowed: '"auto", "hyprland" or "ext-workspace"', text: "auto: Hyprland's IPC when HYPRLAND_INSTANCE_SIGNATURE is set, else the ext-workspace protocol (MangoWC, Sway)." },
  "workspaces.count": { allowed: "1–20", text: "How many workspace slots the indicator shows." },
  "workspaces.names": { allowed: "a list of strings", text: "Names for the slots, in order; empty uses the numbers." },
  "clock.format": { allowed: "a Qt time format", text: "The time on the bar, in the format of Qt's formatDateTime (e.g. HH:mm)." },
  "clock.dateFormat": { allowed: "a Qt date format", text: "The date under it." },
  "battery.warnPercent": { allowed: "0–100", text: "At or below this, the battery item warns." },
  "battery.criticalPercent": { allowed: "0–100, not above warnPercent", text: "At or below this, it is critical." },
  "volume.step": { allowed: "1–50 (%)", text: "One scroll notch or button press." },
  "brightness.step": { allowed: "1–50 (%)", text: "One scroll notch or button press." },
  "layout.cycle": { allowed: "a list of Hyprland layout names", text: "The layouts the button switches between, in order." },
  "power.confirmMs": { allowed: "1000–120000 (ms)", text: "How long a logout, reboot or power-off confirm waits." },
  "dryRun": { allowed: "true or false", text: "Actions on system services (session, power profile, Wi-Fi, Bluetooth, layout) are logged, not done. The test harness forces it on (SHELLF_DRY_RUN=1)." },
  "apps.terminal": { allowed: "a command (list of strings)", text: 'An argv prefix that runs the rest as a command: ["kitty"], ["foot"], ["alacritty", "-e"]. nmtui and bluetoothctl run in it.' },
  "apps.launcher": { allowed: "a command (list of strings)", text: "An external launcher, offered next to shellf's own (its `external` action)." },
  "notifications.enabled": { allowed: "true or false", text: "Run the server. SHELLF_NOTIFICATIONS=off in the environment turns it off whatever this says." },
  "notifications.dnd": { allowed: "true or false", text: "Start in do-not-disturb (the bar toggles it at runtime; critical notifications still pop up)." },
  "notifications.timeoutMs": { allowed: "1000–600000 (ms)", text: "How long a popup shows when the sender leaves it to the server." },
  "notifications.historyMax": { allowed: "1–500", text: "The history keeps at most this many; older ones expire." },
  "notifications.popupsMax": { allowed: "1–10", text: "At most this many popups at once; the oldest go to history." },
  "notifications.savedMax": { allowed: "0–500", text: "The history kept across restarts ($XDG_STATE_HOME/shellf/notifications.json); 0 = don't save." },
  "notifications.savedDays": { allowed: "1–365", text: "Saved notifications older than this are dropped." },
  "polkit.enabled": { allowed: "true or false", text: "shellf's own polkit agent. Off by default: an external agent (hyprpolkitagent) keeps working through a shell crash or reload." },
  "polkit.timeoutMs": { allowed: "2000–600000 (ms)", text: "One password prompt waits this long, then the request is cancelled." },
  "storage.automount": { allowed: "true or false", text: "Mount a new, unencrypted volume that UDisks2 marks HintAuto when it appears. LUKS volumes are never unlocked on their own." },
  "lock.fallback": { allowed: "a command (list of strings)", text: "The locker started when shellf can't take or keep the lock (refused, not confirmed within 3 s, no PAM service)." },
  "deadlines.serviceReadyMs": { allowed: "100–120000 (ms)", text: "How long a service may take to answer at start before it is shown as unavailable." },
  "deadlines.processMs": { allowed: "100–120000 (ms)", text: "The default bound on one helper process (busctl, gdbus, hyprctl …)." },
};
