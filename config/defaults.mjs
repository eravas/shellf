// Every config key with its default. The single source for QML and the node tests.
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
  // ["foot"], ["alacritty", "-e"]); nmtui, bluetoothctl and LUKS unlock run in it.
  apps: { terminal: ["kitty"], launcher: ["fuzzel"] },
  deadlines: { serviceReadyMs: 8000, processMs: 3000 },
};
