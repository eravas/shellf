// Pure: the Codex's pages in words (see prose.mjs); the Sound page is soundProse.mjs. What can be done
// is a word; what can't be done now is plain text. A word's `star` is what it points at on the
// page's round plate.
import { parseIso, daysIn } from "./calendar.mjs";

const find = (c, id, f) => (c.actions ?? []).find((a) => a.id === id && (!f || f(a)));
const word = (c, id, text, act, more) => (act && act.enabled ? Object.assign({ id, text, kind: "do", c: c.name, act }, more) : text);
const hundred = (n) => `${Math.round(n)} parts in the hundred`;
const failed = (c) => (c.detail && c.detail.lastError ? [` The last change failed: ${c.detail.lastError}.`] : []);
// What a service that isn't there says instead, or null.
function silent(c, who, none) {
  if (!c || c.state === "loading") return [`${who} has not answered yet.`];
  if (c.state === "absent") return [none];
  if (c.state === "gone") return [`${who} is gone: ${c.detail.error}.`];
  if (c.state !== "error" && c.state !== "unavailable") return null;
  return [`${who} can’t be reached: ${c.detail.error || c.label}.`].concat(find(c, "retry") ? [" ", word(c, `${c.name}.retry`, "Try again", find(c, "retry")), "."] : []);
}
// A choice between a contract's actions; only text when there is nothing else to take.
function choice(c, id, now, acts) {
  const options = acts.filter((a) => a.enabled).map((a) => ({ id: `${id}.${a.label}`, text: a.label, kind: "do", c: c.name, act: a }));
  return options.length > 0 ? { id, text: now, kind: "choice", c: c.name, options, now } : now;
}

// longDate: today as the locale writes it.
export function almanacPage(iso, longDate) {
  const d = parseIso(iso);
  if (!d) return [{ rubric: "Of the day", parts: ["The clock has not answered yet."] }];
  let n = d.day, all = 0;
  for (let m = 1; m <= 12; m++) { if (m < d.month) n += daysIn(d.year, m); all += daysIn(d.year, m); }
  const left = all - n;
  return [
    { rubric: "Of the day", parts: [`Today is ${longDate}, day ${n} of the year, with ${left === 0 ? "none" : left} to come.`] },
    { rubric: "Of the months", parts: ["The month at hand is below; on the facing page, the one before it and the one after."] },
  ];
}

const REACH = { limited: ", though little gets through", portal: ", which wants you to sign in first", offline: ", which leads nowhere" };
export function networkPage(c) {
  const out = silent(c, "The network", "There is no network adapter.");
  if (out) return [{ rubric: "Of the network", parts: out }];
  const d = c.detail, nets = d.networks ?? [], to = (n) => find(c, n.connected ? "disconnect" : n.known ? "connect" : n.auth === "other" ? "setup" : "join", (a) => a.arg.name === n.name);
  const home = d.kind === "wifi" ? nets.find((n) => n.connected) ?? null : null;
  const parts = [];
  if (c.state === "connecting") parts.push("This machine is being joined to a network.");
  else if (d.kind === "wired") parts.push(`This machine is joined by wire${REACH[c.state] ?? ""}.`);
  else if (d.kind === "wifi") {
    parts.push("This machine is ", home ? word(c, "network.joined", "joined", to(home), { star: home.name }) : "joined", ` to ${d.ssid || "a network"}`,
      typeof d.signal === "number" ? ` at ${hundred(d.signal)}` : "", `${REACH[c.state] ?? ""}.`);
  } else parts.push("This machine is joined to nothing.");
  const radio = find(c, "toggleWifi");
  if (radio) parts.push(" Wi-Fi is ", word(c, "network.wifi", d.wifiEnabled ? "on" : "off", radio, { kind: "toggle" }), ".");
  const pages = [{ rubric: "Of the network", parts: parts.concat(failed(c)) }];

  if (radio && d.wifiEnabled) {
    const how = (n) => (n.connected ? "joined" : n.state === "Connecting" ? "being joined" : n.known ? "known" : n.auth === "open" ? "open to all" : n.auth === "other" ? "set up in nmtui" : "by password");
    const others = nets.filter((n) => n !== home);
    const list = others.reduce((all, n, i) => all.concat(i > 0 ? "; " : "", word(c, `network.to.${n.name}`, n.name, to(n), { star: n.name }), `, ${how(n)}${typeof n.signal === "number" ? `, at ${Math.round(n.signal)}` : ""}`), []);
    pages.push({ rubric: "Of others in reach", parts: list.length > 0 ? list.concat(". The stronger one is, the nearer its star to the centre.") : ["No other has been heard."] });
  }
  const tool = find(c, "nmtui");
  if (tool) pages.push({ rubric: "Of all else", parts: tool.enabled ? ["What is not on this page is done in ", word(c, "network.nmtui", "nmtui", tool), "."] : [`nmtui, for all else, can’t be opened: ${tool.reason}.`] });
  return pages;
}

export function bluetoothPage(c) {
  const out = silent(c, "Bluetooth", "There is no Bluetooth adapter.");
  if (out) return [{ rubric: "Of Bluetooth", parts: out }];
  const d = c.detail, power = find(c, "togglePower"), devices = d.devices ?? [];
  const parts = ["Bluetooth is ", word(c, "bluetooth.power", d.enabled ? "on" : "off", power, { kind: "toggle" })];
  if (power && !power.enabled && power.reason) parts.push(`: ${power.reason}`);
  const pages = [{ rubric: "Of Bluetooth", parts: parts.concat(".", failed(c)) }];
  const list = devices.reduce((all, v, i) => {
    const a = find(c, v.connected ? "disconnect" : "connect", (x) => x.arg.address === v.address);
    const busy = v.state === "Connecting" || v.state === "Disconnecting";
    return all.concat(i > 0 ? " " : "", word(c, `bluetooth.to.${v.address}`, v.name, a, { star: v.address }),
      ` is ${busy ? v.state.toLowerCase() : v.connected ? "connected" : "paired, but not connected"}`, typeof v.battery === "number" ? `, its charge at ${hundred(v.battery)}` : "", ".");
  }, []);
  pages.push({ rubric: "Of the familiars", parts: list.length > 0 ? list : ["Nothing is paired yet."] });
  const pair = find(c, "pair");
  if (pair) pages.push({ rubric: "Of new ones", parts: pair.enabled ? ["To bind another, ", word(c, "bluetooth.pair", "pair", pair), " it."] : [`Another can’t be paired: ${pair.reason}.`] });
  return pages;
}

export function illuminationPage(theme, wallpaper) {
  const pages = [];
  if (theme) {
    const p = theme.detail.palette ?? {};
    pages.push({ rubric: "Of ink and vellum", parts: ["The page is ", word(theme, "theme.scheme", theme.detail.scheme, find(theme, "toggle"), { kind: "toggle" }),
      `, in ${p.mode !== "wallpaper" ? "the design’s own colours" : p.curated ? "the colours kept beside the wallpaper" : "colours made from the wallpaper"}. Other programs follow it.`].concat(failed(theme)) });
  }
  if (wallpaper) {
    const d = wallpaper.detail;
    const parts = silent(wallpaper, "The wallpaper", "") ?? (wallpaper.state === "empty" ? [`There are no pictures in ${d.dir}.`]
      : ["On the wall hangs ", choice(wallpaper, "wallpaper", wallpaper.label, wallpaper.actions.filter((a) => a.id === "setWallpaper")), "."]);
    pages.push({ rubric: "Of the wallpaper", parts: parts.concat(failed(wallpaper)) });
  }
  return pages;
}

export function bindingPage(c) {
  const pages = [];
  if (c) {
    const d = c.detail;
    pages.push({ rubric: "Of the edge", parts: ["The bar is bound to the ", choice(c, "bar.edge", d.edge, c.actions.filter((a) => a.id === "setEdge")), " edge of the screen.",
      d.edge !== d.configured ? ` config.json says ${d.configured}; this holds until that is changed.` : ""].concat(d.lastError ? [` It will not be remembered: ${d.lastError}.`] : []) });
  }
  return pages.concat([
    { rubric: "Of the tiles", parts: ["One that opens takes the decor’s room first, then pushes its neighbours."] },
    { rubric: "Of the keys", parts: ["Super and comma open this book where you left it, Super and space the launcher, Super and slash the list of every key."] },
  ]);
}

// type: { display, ui, mono }, the families in use.
export function colophonPage(type) {
  return [
    { rubric: "Of the letters", parts: [`This book is set in ${type.display}, ${type.ui} and ${type.mono}. The facing page has its measures, from the tokens in use.`] },
    { rubric: "Of its neighbours", parts: ["The launcher (Rofi), the password prompt, the lock screen (hyprlock) and the idle watch (swayidle) are programs of their own, and work when shellf does not."] },
    { rubric: "Of their colours", parts: ["Foot and Neovim are drawn in the same palette."] },
  ];
}
