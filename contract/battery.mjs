import { make, loading, errorState, action } from "./shape.mjs";

const STATE = {
  Charging: "charging",
  Discharging: "discharging",
  Empty: "discharging",
  PendingDischarge: "discharging",
  FullyCharged: "full",
  PendingCharge: "notCharging",
  Unknown: "unknown",
};

// input:   { status: "loading" | "ready" | "error", error, ...normalizeBattery() fields }
// cfg:     config.battery
// profile: ProfileModel.value { status: "loading" | "ready" | "absent" | "error", profile,
//          profiles, error, lastError }; absent = power-profiles-daemon isn't there
export function derive(input, cfg, profile) {
  if (!input || input.status === "loading") return loading();
  return withProfile(battery(input, cfg), profile);
}

function battery(input, cfg) {
  if (input.status === "error") return errorState(input.error);
  if (!input.present) return make("absent", "normal", "—");

  const state = STATE[input.upowerState] ?? "unknown";
  const detail = {
    percent: input.percent, onAC: input.onAC,
    minutesToEmpty: input.minutesToEmpty, minutesToFull: input.minutesToFull,
    timeText: input.minutesToEmpty != null ? `${duration(input.minutesToEmpty)} left`
      : input.minutesToFull != null ? `${duration(input.minutesToFull)} to full` : "",
    upowerState: input.upowerState,
    chargeLimit: input.chargeLimit ?? null, // percent the firmware stops charging at, or null
  };
  let level = "normal";
  if (state === "discharging" && typeof input.percent === "number" && input.percent <= cfg.criticalPercent) level = "critical";
  else if (state === "discharging" && typeof input.percent === "number" && input.percent <= cfg.warnPercent) level = "warning";
  else if (state === "unknown") level = "notice";
  return make(state, level, input.percent == null ? "—" : `${input.percent}%`, detail);
}

export function duration(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

// The power profile rides on the battery contract: one popover (state, percent, estimate,
// profile), as in Illuminated's battery card. It is independent of the battery itself.
function withProfile(c, p) {
  const st = p ? p.status : "loading";
  const profiles = st === "ready" && Array.isArray(p.profiles) ? p.profiles : [];
  c.detail = Object.assign({}, c.detail, {
    profileState: st,
    profile: st === "ready" ? p.profile : null,
    profiles,
    profileError: st === "error" ? p.error : (p && p.lastError) || "",
  });
  c.actions = profiles.map((name) =>
    action("setProfile", name, name !== p.profile, { arg: { profile: name }, reason: name === p.profile ? "current" : "" }));
  return c;
}
