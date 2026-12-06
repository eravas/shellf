import { make, loading, errorState, action } from "./shape.mjs";
import { setAction } from "./level.mjs";
import { VOLUME } from "../model/levels.mjs";

// One file for both directions: the "volume" contract (default output) and the
// "microphone" contract (default input) derive the same way.
// input: { status: "loading" | "ready" | "absent" | "error", backend: "pipewire" | "wpctl",
//          percent, muted, sink (description of the default node), sinkName, error,
//          lastError, devices: [{ name, description }] (PipeWire only),
//          mixer: "loading" | "ok" | "absent" }
// cfg:   config.volume
export function derive(input, cfg) {
  if (!input || input.status === "loading") return loading();
  const detail = {
    percent: input.percent ?? null, muted: input.muted ?? null,
    sink: input.sink ?? "", sinkName: input.sinkName ?? "", backend: input.backend ?? "",
    devices: input.devices ?? [], lastError: input.lastError ?? "",
    setMin: VOLUME.min, setMax: VOLUME.max,   // the range `set` takes (a slider's ends)
  };
  let c;
  if (input.status === "error") c = errorState(input.error, detail);
  else if (input.status === "absent") c = make("absent", "notice", "—", detail);
  else c = make(input.muted ? "muted" : "ok", input.lastError ? "notice" : "normal", `${input.percent}%`, detail);

  const ready = input.status === "ready";
  const step = cfg.step;
  c.actions = [
    action("toggleMute", input.muted ? "unmute" : "mute", ready, { role: "primary" }),
    action("step", `+${step}%`, ready, { arg: { delta: step }, role: "up" }),
    action("step", `−${step}%`, ready, { arg: { delta: -step }, role: "down" }),
    action("openMixer", "pavucontrol-qt", input.mixer === "ok", {
      closes: true,
      reason: input.mixer === "absent" ? "pavucontrol-qt is not installed" : input.mixer === "loading" ? "checking for pavucontrol-qt" : "",
    }),
  ];
  // Choosing the default device: PipeWire only (the wpctl fallback has no node list).
  if (ready) {
    for (const d of input.devices ?? []) {
      const cur = d.name === input.sinkName;
      c.actions.push(action("setDevice", d.description, !cur, { arg: { name: d.name }, reason: cur ? "current" : "" }));
    }
  }
  // Nothing polls the wpctl fallback, so a failed read is retried by hand.
  if (input.status === "error") c.actions.push(action("retry", "retry", true));
  // The exact level (Stage 10c), last so the listed buttons keep their order.
  c.actions.push(setAction(ready));
  return c;
}
