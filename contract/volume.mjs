import { make, loading, errorState, action } from "./shape.mjs";

// input: { status: "loading" | "ready" | "absent" | "error", backend: "pipewire" | "wpctl",
//          percent, muted, sink (description), sinkName, error, lastError,
//          mixer: "loading" | "ok" | "absent" }
// cfg:   config.volume
export function derive(input, cfg) {
  if (!input || input.status === "loading") return loading();
  const detail = {
    percent: input.percent ?? null, muted: input.muted ?? null,
    sink: input.sink ?? "", sinkName: input.sinkName ?? "", backend: input.backend ?? "",
    lastError: input.lastError ?? "",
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
    action("openMixer", "pavucontrol", input.mixer === "ok", {
      closes: true,
      reason: input.mixer === "absent" ? "pavucontrol is not installed" : input.mixer === "loading" ? "checking for pavucontrol" : "",
    }),
  ];
  // Nothing polls the wpctl fallback, so a failed read is retried by hand.
  if (input.status === "error") c.actions.push(action("retry", "retry", true));
  return c;
}
