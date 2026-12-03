// Every config key with its default. The single source for QML and the node tests.
export const DEFAULTS = {
  bar: { edge: "left", thickness: 56 },
  presentation: { default: "debug", overrides: {} },
  compositor: "auto",
  workspaces: { count: 6, names: [] },
  clock: { format: "HH:mm", dateFormat: "ddd d MMM" },
  battery: { warnPercent: 20, criticalPercent: 10 },
  volume: { step: 5 },
  brightness: { step: 5 },
  // dryRun: session actions and power-profile changes are logged, not done. Tests force it
  // on with SHELLF_DRY_RUN=1. confirmMs: how long a logout/reboot/poweroff confirm waits.
  power: { dryRun: false, confirmMs: 10000 },
  deadlines: { serviceReadyMs: 8000, processMs: 3000 },
};
