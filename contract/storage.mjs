import { make, loading, errorState, unavailable, action } from "./shape.mjs";

// input (StorageModel.value): { status: "loading" | "ready" | "unavailable" | "error", error,
//   devices: parseLsblk() entries, terminal: "loading" | "ok" | "absent", busy: path | "",
//   lastError }
// Removable filesystems only. LUKS ones look different: their label says so, and they
// unlock in a terminal (udisksctl asks for the passphrase there).
export function derive(input) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "unavailable") return unavailable(input.error);
  if (input.status === "error") return errorState(input.error);
  const devs = input.devices ?? [];
  const detail = { devices: devs, busy: input.busy ?? "", lastError: input.lastError ?? "" };
  const c = devs.length === 0 ? make("empty", "normal", "0", detail)
    : make("ok", input.lastError ? "notice" : "normal", devs.some((d) => d.encrypted && !d.unlocked) ? `${devs.length}🔒` : String(devs.length), detail);
  if (input.lastError && devs.length === 0) c.level = "notice";
  const acts = [];
  const busy = (p) => input.busy !== "" && input.busy != null;
  const why = busy() ? `${input.busy} is busy` : "";
  for (const d of devs) {
    const name = `${d.label} ${d.size}`.trim();
    if (d.encrypted && !d.unlocked) {
      acts.push(action("unlock", `unlock… ${name} (LUKS)`, input.terminal === "ok", { arg: { path: d.path }, closes: true,
        reason: input.terminal === "ok" ? "" : "no terminal (apps.terminal) found" }));
      acts.push(action("eject", `eject ${name}`, !busy(), { arg: { path: d.disk }, reason: why }));
      continue;
    }
    const lock = d.encrypted ? " (LUKS)" : "";
    if (d.mountpoint) {
      acts.push(action("open", `open ${name}${lock}`, true, { arg: { path: d.path }, closes: true }));
      acts.push(action("unmount", `unmount ${name}${lock}`, !busy(), { arg: { path: d.path }, reason: why }));
    } else {
      acts.push(action("mount", `mount ${name}${lock}`, !busy(), { arg: { path: d.path }, reason: why }));
      if (d.encrypted) acts.push(action("lock", `lock ${name}`, !busy(), { arg: { path: d.path }, reason: why }));
      acts.push(action("eject", `eject ${name}`, !busy(), { arg: { path: d.disk }, reason: why }));
    }
  }
  // An eject action per disk, not per partition.
  const seen = new Set();
  c.actions = acts.filter((a) => a.id !== "eject" || (!seen.has(a.arg.path) && seen.add(a.arg.path)));
  return c;
}
