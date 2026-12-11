import { make, loading, errorState, unavailable, action } from "./shape.mjs";

// input (BluetoothModel.value):
//   { status: "loading" | "ready" | "absent" | "gone" | "unavailable" | "error", error,
//     enabled, adapterState ("Disabled" | "Enabled" | "Enabling" | "Disabling" | "Blocked"),
//     devices: [{ address, name, paired, connected, state, battery (0–100 | null) }],
//     pairTool: "loading" | "ok" | "absent", pairToolName, lastError, last }
// Only paired devices get connect/disconnect; pairing hands off (blueman-manager, else
// bluetoothctl in a terminal), because it needs an agent the shell doesn't run.
export function derive(input) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "unavailable") return unavailable(input.error);
  if (input.status === "error") return errorState(input.error);
  if (input.status === "gone") return make("gone", "critical", "bt gone", { error: "the Bluetooth adapter disappeared (it was there earlier): see journalctl -k -g bluetooth" });
  if (input.status === "absent") return make("absent", "normal", "—", { error: "" });

  const paired = (input.devices ?? []).filter((d) => d.paired);
  const connected = paired.filter((d) => d.connected);
  const st = input.adapterState;
  const detail = {
    enabled: input.enabled, adapterState: st, devices: paired, lastError: input.lastError ?? "", last: input.last ?? null,
  };
  const c = st === "Blocked" ? make("blocked", "notice", "bt ✕", detail)
    : !input.enabled ? make("off", "normal", "bt off", detail)
    : connected.length ? make("connected", "normal", connected.length === 1 ? connected[0].name : `bt ${connected.length}`, detail)
    : make("on", "normal", "bt", detail);
  if (input.lastError) c.level = "notice";

  const busy = st === "Enabling" || st === "Disabling";
  const acts = [action("togglePower", input.enabled ? "turn off" : "turn on", st !== "Blocked" && !busy,
    { reason: st === "Blocked" ? "blocked by rfkill (rfkill unblock bluetooth)" : busy ? st.toLowerCase() : "" })];
  if (input.enabled) {
    for (const d of paired) {
      const moving = d.state === "Connecting" || d.state === "Disconnecting";
      const bat = d.battery == null ? "" : ` ${d.battery}%`;
      acts.push(d.connected
        ? action("disconnect", `disconnect ${d.name}${bat}`, !moving, { arg: { address: d.address }, reason: moving ? d.state.toLowerCase() : "" })
        : action("connect", d.name, !moving, { arg: { address: d.address }, reason: moving ? d.state.toLowerCase() : "" }));
    }
  }
  acts.push(action("pair", `pair… (${input.pairToolName || "?"})`, input.pairTool === "ok",
    { closes: true, reason: input.pairTool === "absent" ? "neither blueman-manager nor a terminal (apps.terminal) found" : input.pairTool === "loading" ? "checking pairing tool…" : "" }));
  c.actions = acts;
  return c;
}
