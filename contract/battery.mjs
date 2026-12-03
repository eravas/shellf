import { make, loading, errorState } from "./shape.mjs";

const STATE = {
  Charging: "charging",
  Discharging: "discharging",
  Empty: "discharging",
  PendingDischarge: "discharging",
  FullyCharged: "full",
  PendingCharge: "notCharging",
  Unknown: "unknown",
};

// input: { status: "loading" | "ready" | "error", error, ...normalizeBattery() fields }
// cfg:   config.battery
export function derive(input, cfg) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "error") return errorState(input.error);
  if (!input.present) return make("absent", "normal", "—");

  const state = STATE[input.upowerState] ?? "unknown";
  const detail = {
    percent: input.percent, onAC: input.onAC,
    minutesToEmpty: input.minutesToEmpty, minutesToFull: input.minutesToFull,
    upowerState: input.upowerState,
  };
  let level = "normal";
  if (state === "discharging" && input.percent <= cfg.criticalPercent) level = "critical";
  else if (state === "discharging" && input.percent <= cfg.warnPercent) level = "warning";
  else if (state === "unknown") level = "notice";
  return make(state, level, `${input.percent}%`, detail);
}
