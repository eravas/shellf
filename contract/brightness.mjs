import { make, loading, errorState, unavailable, action } from "./shape.mjs";
import { setAction } from "./level.mjs";
import { BRIGHTNESS } from "../model/levels.mjs";

// input: { status: "loading" | "ready" | "unavailable" | "error", percent, device,
//          live (the uevent watch runs), error, lastError }
// cfg:   config.brightness
export function derive(input, cfg) {
  if (!input || input.status === "loading") return loading();
  const detail = {
    percent: input.percent ?? null, device: input.device ?? "", live: input.live === true,
    lastError: input.lastError ?? "",
    setMin: BRIGHTNESS.min, setMax: BRIGHTNESS.max,   // the range `set` takes (a slider's ends)
  };
  if (input.status === "unavailable") return unavailable(input.error, detail);
  if (input.status === "error") {
    // Nothing polls brightnessctl, so a failed read is retried by hand.
    const e = errorState(input.error, detail);
    e.actions = [action("retry", "retry", true)];
    return e;
  }
  const c = make("ok", input.lastError ? "notice" : "normal", `${input.percent}%`, detail);
  const step = cfg.step;
  c.actions = [
    action("step", `+${step}%`, true, { arg: { delta: step }, role: "up" }),
    action("step", `−${step}%`, true, { arg: { delta: -step }, role: "down" }),
    setAction(true),
  ];
  return c;
}
