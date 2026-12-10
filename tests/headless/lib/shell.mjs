// A running shellf under test. Everything on the bar is reached by what it is ("volume",
// "window:<key>", the button "togglePower"), found in the dump at that moment. Nothing here or in
// a spec knows where a tile is, how big it is, which neighbours it has or how many key presses
// away it is, so the bar can be restyled and rearranged without touching a test.
import { writeFileSync, renameSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { REPO, OUT, t, ok, Failure, sh, sleep, log, readText, brief, eventually, processesWith, onFail, beforeTest } from "./core.mjs";
import { QS, OUTPUT, child, world, key, pointer, screen, usable, snapshotPng } from "./world.mjs";
import { SEED, EDGE, restyledTokens, shuffled } from "./restyle.mjs";

const STUBS = ["stubs", "stubs-handoff"].map((d) => join(REPO, "tests/headless", d)).join(":");
export const stubPath = (...first) => [...first, STUBS, process.env.PATH].join(":");
const restyled = SEED ? restyledTokens(REPO, OUT) : null;
// Always fine in a test: the host's Qt build, no portal, no PipeWire (on purpose), dry runs.
const ALWAYS = [/built against Qt/, /register with host portal/, /Failed to connect pipewire context/, /dry run/];
// A contract in the dump; "loading" is the only state that isn't an answer yet.
const contracts = (d) => Object.entries(d).filter(([, v]) => v && typeof v === "object" && typeof v.state === "string" && "label" in v);
const inside = (p, r, m = 0) => p.x >= r.x - m && p.x < r.x + r.width + m && p.y >= r.y - m && p.y < r.y + r.height + m;
const centre = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });

const live = new Set();
onFail.push((name) => {
  for (const s of live) { try { s.dump(); } catch { /* the last one, then */ } writeFileSync(join(OUT, `FAILED-${name}.${s.tag}.json`), JSON.stringify(s.last, null, 1)); }
  snapshotPng(`FAILED-${name}`);
});
// Each test starts from a bar at rest, whatever the one before left open.
beforeTest.push(async () => { for (const s of live) if (s.ready) await s.reset(); });

export class Shell {
  constructor(opts) {
    const { tag, config = {}, env = {}, cfgPath, path } = opts;
    this.tag = tag;
    this.opts = opts;
    this.cfgPath = cfgPath ?? join(OUT, `${tag}.config.json`);
    this.dir = join(OUT, `state-${tag}`);
    mkdirSync(this.dir, { recursive: true });
    if (config !== null) this.writeConfig(config);
    const bus = env.DBUS_SYSTEM_BUS_ADDRESS ?? world.bus.addr;
    const full = Object.assign({}, process.env, {
      SHELLF_INSTANCE: `${process.pid}-${tag}`, SHELLF_CONFIG: this.cfgPath, SHELLF_STUB_DIR: this.dir, SHELLF_STATE_DIR: join(this.dir, "state"),
      SHELLF_WALLPAPER_DIR: join(OUT, "no-wallpapers"), PIPEWIRE_REMOTE: join(OUT, "no-pipewire"), PATH: path ?? stubPath(),
      DBUS_SYSTEM_BUS_ADDRESS: bus, SHELLF_STORAGE_BUS: bus,
    }, restyled ? { SHELLF_TOKENS_PATH: restyled } : {}, env, {
      // Safety: dry always, except a theme test that brings its own config home; every other service opted into by name.
      SHELLF_DRY_RUN: opts.writesThemeIn?.startsWith(OUT) ? "0" : "1",
      SHELLF_NETWORK_FAKE: opts.joinsNetworks && world.fakes.nm && bus === world.bus.addr ? "1" : "0",
      SHELLF_POLKIT: opts.polkit && world.fakes.polkit && bus === world.bus.addr ? "on" : "off",
      SHELLF_NOTIFICATIONS: opts.notifications ? "on" : "off",
    }, opts.writesThemeIn ? { XDG_CONFIG_HOME: opts.writesThemeIn } : {});
    for (const [k, v] of Object.entries(full)) if (v === undefined) delete full[k];
    for (const k of ["HYPRLAND_INSTANCE_SIGNATURE", "MANGO_INSTANCE_SIGNATURE"]) if (!(k in env)) delete full[k];
    this.started = Date.now();
    this.proc = child(QS, ["-p", REPO], { env: full });
    this.last = null;
    live.add(this);
  }
  get log() { return this.proc.text; }
  calls() { return readText(join(this.dir, "calls.log")); }            // what the program stubs were asked

  // ---- configuration
  writeConfig(config, { atomic = false } = {}) {
    let text = config;
    if (typeof config !== "string") {
      const c = JSON.parse(JSON.stringify(config));
      if (!this.opts.asIs) {
        c.deadlines = Object.assign({ serviceReadyMs: 2500, processMs: 4000 }, c.deadlines);
        c.bar = Object.assign({ edge: EDGE }, c.bar);
        if (SEED && c.bar.tiles) c.bar.tiles = shuffled(c.bar.tiles);
      }
      text = JSON.stringify(c);
    }
    if (atomic) { writeFileSync(`${this.cfgPath}.tmp`, text); renameSync(`${this.cfgPath}.tmp`, this.cfgPath); }   // as editors do
    else writeFileSync(this.cfgPath, text);
  }

  // ---- asking and waiting
  ipc(...args) { return sh("qs", ["ipc", "--pid", String(this.proc.pid), "call", "shellf", ...args]).trim(); }
  act(component, action, arg = {}) { return this.ipc("invoke", component, action, JSON.stringify(arg)); }
  dump() { this.last = JSON.parse(this.ipc("dump")); return this.last; }
  async want(what, pred, ms = 6000) {
    const end = Date.now() + ms;
    for (;;) {
      let d = null;
      try { d = this.dump(); } catch { /* not answering yet */ }
      if (d) { const v = pred(d); if (v) return d; }
      if (this.proc.exitCode !== null) throw new Failure(`${what}: the shell exited (${this.proc.exitCode}): ${this.log.split("\n").filter((l) => /ERROR/.test(l)).slice(-2).map((l) => l.replace(/\x1b\[\d*m/g, "").trim()).join(" ")}`);
      if (Date.now() > end) throw new Failure(`${what} (not within ${ms} ms)`);
      await sleep(60);
    }
  }
  async never(what, pred, ms = 700) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const d = this.dump(); if (pred(d)) throw new Failure(`${what} (it did)`); await sleep(60); }
  }
  async start() {
    await this.want("starts, and every component has an answer", (d) => d.tokens?.ok && bar(d) && bar(d).regions.length > 0
      && d.workspaces.every((w) => w.state !== "loading") && contracts(d).every(([, c]) => c.state !== "loading"), 25000);
    await this.settled();
    this.ready = true;
    return this;
  }

  // ---- the bar and its panel
  // The dump once nothing on the bar or in the panel moves any more.
  async settled() {
    const shape = (d) => JSON.stringify([bar(d)?.regions, bar(d)?.targets, panel(d).panel, panel(d).phase]);
    let was = "", still = 0, d = null;
    const end = Date.now() + 6000;
    while (still < 2) {
      if (Date.now() > end) throw new Failure("the bar comes to rest (still moving after 6 s)");
      d = this.dump();
      const now = shape(d);
      still = now === was ? still + 1 : 0;
      was = now;
      await sleep(50);
    }
    return d;
  }
  // Where to click for a module ("battery") or a thing on it ("window:<key>").
  async find(what) {
    const d = await this.settled(), b = bar(d);
    if (what.includes(":")) {
      const hit = b.targets.filter((x) => x.role === what).at(-1);
      ok(hit, `"${what}" is there to click`, b.targets.map((x) => x.role));
      return centre(hit);
    }
    const r = b.regions.find((x) => x.name === what && !x.hidden && x.width > 0 && x.height > 0);
    ok(r, `module "${what}" is on the bar`, b.regions.filter((x) => !x.hidden).map((x) => x.name));
    // Its own surface, not a slot or a window cell that sits on it.
    const points = [0.5, 0.25, 0.75, 0.08, 0.92, 0.03, 0.97].flatMap((u) => [0.5, 0.25, 0.75, 0.08, 0.92, 0.03, 0.97].map((v) => ({ x: r.x + r.width * u, y: r.y + r.height * v })));
    return points.find((p) => !b.targets.some((x) => inside(p, x, 1))) ?? centre(r);
  }
  // Where a part of a popup is: "card", "dismiss", "action:<id>". Its surface hugs a corner of the
  // room the bar leaves, which only the compositor knows.
  async findOnPopup(id, role) {
    const card = (d) => d.windows.notificationPopups.layout?.cards.find((c) => c.id === id);
    await this.want(`popup ${id} is drawn`, card);
    await sleep(450);   // its entrance
    const d = this.dump(), l = d.windows.notificationPopups.layout, c = card(d), u = usable();
    const x0 = l.right ? u.x + u.width - l.marginSide - l.width : u.x + l.marginSide;
    const y0 = l.bottom ? u.y + u.height - l.marginTop - l.height : u.y + l.marginTop;
    const parts = c.roles.map((r) => ({ role: r.role, x: x0 + r.x, y: y0 + r.y, width: r.width, height: r.height }));
    if (role !== "card") {
      const r = parts.find((x) => x.role === role);
      ok(r, `the popup has "${role}"`, parts.map((x) => x.role));
      return centre(r);
    }
    const spots = [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((v) => [0.3, 0.5, 0.1].map((h) => ({ x: x0 + c.x + c.width * h, y: y0 + c.y + c.height * v })));
    return spots.find((p) => !parts.some((r) => inside(p, r, 2)));
  }
  async click(what, button) { await pointer.click(await this.find(what), button); }
  async wheel(what, notches) { await pointer.wheel(await this.find(what), notches); }
  async hover(what) { await pointer.move(await this.find(what)); }
  // A spot on the screen that is none of ours: clear of the bar's modules and the panel.
  away(d = this.dump()) {
    const r = screen(), t_ = d.bar.expanded + 24, b = bar(d);
    const taken = [...b.regions, ...(panel(d).panel ? [panel(d).panel] : [])];
    for (const u of [0.5, 0.65, 0.35, 0.8, 0.2, 0.9, 0.1]) for (const v of [0.5, 0.65, 0.35, 0.8, 0.2, 0.9, 0.1]) {
      const p = { x: r.width * u, y: r.height * v };
      if (p.x > t_ && p.x < r.width - t_ && p.y > t_ && p.y < r.height - t_ && !taken.some((x) => inside(p, x, 12))) return p;
    }
    throw new Failure("some of the screen is free of shellf (it covers everything)");
  }
  async open(name) {
    const answer = this.ipc("popover", name, OUTPUT);
    ok(answer === "open", `popover ${name} opens`, answer);
    return this.opened(name);
  }
  async opened(name) {
    await this.want(`${name}'s panel is open`, (d) => panel(d).component === name && panel(d).phase === "open");
    return this.settled();
  }
  closed(ms) { return this.want("no panel is open", (d) => panel(d).phase === undefined && bar(d).open === "", ms); }
  async reset() {
    const d = this.dump();
    if (bar(d).open) this.ipc("popover", bar(d).open, OUTPUT);
    if (d.cheatsheet.open) this.ipc("cheatsheet");
    await this.closed();
    // After closing: an open panel may cover the whole screen.
    if (pointer.used) { await pointer.move(this.away()); pointer.used = false; }
    if (bar(this.dump()).focused) this.ipc("bar", "focus");
  }

  // ---- keyboard: walk until there, however far it is
  async walk(what, here, want, step = "Tab") {
    const seen = [];
    for (let i = 0; i < 60; i++) {
      const at = here(this.dump());
      if (want(at)) return at;
      seen.push(at);
      await key(step);
      const end = Date.now() + 400;
      while (Date.now() < end && here(this.dump()) === at) await sleep(20);
    }
    throw new Failure(`${step} reaches ${what}; visited ${brief([...new Set(seen)])}`);
  }
  toButton(id) { return this.walk(`the button ${id}`, (d) => panel(d).focus ?? "", (f) => f === id || f.startsWith(`${id} `)); }
  toItem(name) { return this.walk(`"${name}"`, (d) => panel(d).bodySelected ?? "", (x) => x === name); }
  async toModule(name) {
    if (!bar(this.dump()).focused) ok(this.ipc("bar", "focus") === "focused", "the bar takes the keyboard focus");
    return this.walk(`module ${name}`, (d) => bar(d).focused, (x) => x === name);
  }

  // ---- the end: what must be true of every instance that ever ran
  async finish() {
    const { expect = [], secrets = [], tag } = this.opts;
    this.ready = false;
    live.delete(this);
    await t.test(`${tag}: ends cleanly (quits on request, no unexpected warning, no power command, nothing left running)`, async () => {
      let text = "";
      try { text = JSON.stringify(this.dump()); } catch { /* reported by the exit below */ }
      try { this.ipc("quit"); } catch { /* same */ }
      const code = await Promise.race([this.proc.gone, sleep(6000).then(() => "still running after 6 s")]);
      writeFileSync(join(OUT, `${tag}.log`), this.log);
      if (code !== 0) this.kill();
      ok(code === 0, "exits 0 on quit", code);
      const warnings = this.log.split("\n").filter((l) => /\b(WARN|ERROR|CRIT)\b/.test(l) && ![...ALWAYS, ...expect].some((re) => re.test(l)));
      ok(warnings.length === 0, "no unexpected warnings", warnings.slice(0, 4).join(" | "));
      ok(readText(join(this.dir, "power-calls.log")) === "", "no power command reached the system");
      for (const s of secrets) ok(!this.log.includes(s) && !text.includes(s), "no secret in the log or the dump", `"${s}" is there`);
      const mine = () => processesWith("SHELLF_INSTANCE", `${process.pid}-${tag}`);
      await eventually("its helper processes are gone", () => mine().length === 0, 4000).catch((e) => { throw new Failure(`${e.message}: ${brief(mine())}`); });
    });
  }
  kill() {
    live.delete(this);
    for (const p of processesWith("SHELLF_INSTANCE", `${process.pid}-${this.tag}`)) { try { process.kill(p.pid, "SIGKILL"); } catch { /* gone */ } }
  }
}

export const bar = (d, output = OUTPUT) => {
  const r = d.regions.find((x) => x.output === output);
  return r ? Object.assign({ open: d.popovers.find((p) => p.output === output)?.open ?? "" }, r) : null;
};
export const panel = (d, output = OUTPUT) => d.popovers.find((p) => p.output === output) ?? {};
export const workspace = (d, output = OUTPUT) => d.workspaces.find((w) => w.output === output) ?? null;
export const module_ = (d, name) => bar(d).regions.find((r) => r.name === name) ?? null;
export const components = contracts;

// Runs `body` against a started shell, then always ends it with the checks above.
t.shell = async (tag, opts, body) => {
  let s = null;
  try {
    await t.test(`${tag}: starts`, async () => { s = new Shell(Object.assign({ tag }, opts)); if (opts.start !== false) await s.start(); });
    if (s && (s.ready || opts.start === false)) await body(s);
  } catch (e) {
    await t.test(`${tag}: the spec runs to its end`, () => { throw e; });
  }
  if (s && s.proc.exitCode === null && s.proc.signalCode === null) await s.finish();
  else if (s && !opts.mayDie) { s.kill(); log(`     ${tag}: had already ended`); }
};
