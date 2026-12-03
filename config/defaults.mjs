// Every config key with its default. The single source for QML and the node tests.
export const DEFAULTS = {
  bar: { edge: "left", thickness: 40 },
  presentation: { default: "debug", overrides: {} },
  compositor: "auto",
  workspaces: { count: 6, names: [] },
  clock: { format: "HH:mm", dateFormat: "ddd d MMM" },
  battery: { warnPercent: 20, criticalPercent: 10 },
  deadlines: { serviceReadyMs: 8000, processMs: 3000 },
};
