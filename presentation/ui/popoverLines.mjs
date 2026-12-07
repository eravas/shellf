// Pure: detail key/value rows shown in brut's expanded panels (Popover.qml).
export function linesFor(c) {
  const out = [];
  if (!c) return out;
  const d = c.detail ?? {};
  const n = c.name;
  const add = (k, v) => { if (v !== undefined && v !== null && v !== "") out.push([k, String(v)]); };
  if (d.error) add("ERROR", d.error);
  if (n === "battery") {
    add("STATE", d.upowerState);
    add("LEVEL", typeof d.percent === "number" ? `${d.percent}%` : "");
    add(d.onAC ? "TO FULL" : "TO EMPTY", d.timeText);
    add("LIMIT", typeof d.chargeLimit === "number" ? `${d.chargeLimit}%` : "");
    if (d.profileError) add("PROFILE", d.profileError);
  } else if (n === "network") {
    add("LINK", d.kind === "wifi" ? d.ssid : d.kind === "wired" ? d.interface : c.state);
    add("SIGNAL", d.kind === "wifi" && typeof d.signal === "number" ? `${d.signal}%` : "");
    add("DEVICE", d.interface);
    add("STATUS", d.connectivity);
    if (d.lastError) add("LAST", d.lastError);
  } else if (n === "bluetooth") {
    const devs = d.devices ?? [];
    add("ADAPTER", d.adapterState);
    add("DEVICES", devs.length > 0 ? `${devs.filter((x) => x.connected).length} of ${devs.length} connected` : "none paired");
    if (d.lastError) add("LAST", d.lastError);
  } else if (n === "notifications") {
    const inactive = c.state === "off" || c.state === "unavailable";
    if (!inactive) add("COUNT", String(d.count ?? 0));
    add("POPUPS", d.dnd ? "do not disturb" : "");
    if (inactive) add("", `shellf isn't the notification service${d.owner ? ` (${d.owner} is)` : ""}`);
    if (d.storeError) add("SAVED", d.storeError);
  } else if (n === "storage") {
    if ((d.count ?? 0) === 0) add("", c.state === "empty" ? "no removable storage" : c.label);
    if (d.monitorError) add("MONITOR", d.monitorError);
    if (d.lastError) add("LAST", d.lastError);
  } else if (n === "config") {
    add("FILE", d.path);
    for (const k of d.keyErrors ?? []) add("KEY", typeof k === "string" ? k : (k && k.key ? `${k.key}: ${k.message ?? ""}` : JSON.stringify(k)));
    for (const x of d.notices ?? []) add(x.key ? x.key.toUpperCase() : "NOTE", x.message);
  } else if (n === "workspace") {
    if (c.state !== "ok") add("STATE", c.label);
  } else if (n === "tray") {
    if (c.state !== "ok") add("STATE", c.label);
    else if ((d.items ?? []).some((i) => i.status === "needsAttention")) add("", "an item asks for attention");
  } else if (n === "taskbar") {
    if (c.state === "empty") add("", "no open windows");
    else if (c.state !== "ok") add("STATE", c.label);
  } else if (n === "power") {
    if (d.pending) add("CONFIRM", `${d.pending}: cancel or confirm`);
    if (d.dryRun) add("", "dry run: nothing is done");
  } else if (n === "wallpaper") {
    if (c.state === "empty") add("", `no wallpapers in ${d.dir}`);
    else if (c.state === "ok") add("FOLDER", d.dir);
    if (d.lastError) add("LAST", d.lastError);
  } else if (n === "layout") {
    if (c.state === "ok") add("ACTIVE", d.layout);
    else add("STATE", c.label);
    if (d.lastError) add("LAST", d.lastError);
  } else {
    add("STATE", c.state);
    if (c.label !== c.state) add("NOW", c.label);
  }
  return out;
}
