// Which compositor is driven, what it says, and switching through it.
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, ok, same, key, swaymsg, focusedWorkspace, appWindow, eventually, OUTPUT } from "../lib/spec.mjs";
import { workspace, stubPath, panel, components } from "../lib/shell.mjs";

const TILES = ["workspaces", "decor", "clock", "battery"];
const slot = (d, output) => workspace(d, output)?.detail.slot;

export default async function (t) {
  await t.shell("workspaces", { config: { bar: { tiles: TILES } }, expect: [/shellf: workspace/] }, async (s) => {
    await t.test("Sway is driven through ext-workspace", () => ok(s.dump().compositor === "ext-workspace", "adapter", s.dump().compositorReason));
    await t.test("follows the compositor; a named workspace has no slot", async () => {
      swaymsg("workspace", "3");
      await s.want("slot 3", (d) => slot(d) === 3);
      swaymsg("workspace", "mail");
      await s.want("unmapped", (d) => workspace(d).state === "unmapped");
      swaymsg("workspace", "1");
      await s.want("slot 1", (d) => slot(d) === 1);
    });
    // Sway drops an empty workspace once left: a window keeps 2 alive.
    const w = await appWindow("two");
    w.toWorkspace("2");
    const home = async () => { swaymsg("workspace", "1"); await s.want("on 1, and 2 exists", (d) => slot(d) === 1 && workspace(d).detail.existingSlots.includes(2)); };
    const switched = async () => { await s.want("slot 2", (d) => slot(d) === 2); ok(focusedWorkspace() === "2", "Sway is on 2", focusedWorkspace()); };
    await t.test("switches by IPC; a slot that isn't there is refused", async () => {
      await home();
      ok(s.act(`workspace@${OUTPUT}`, "activate", { slot: 2 }) === "ok", "accepted");
      await switched();
      ok(s.act(`workspace@${OUTPUT}`, "activate", { slot: 5 }) === "refused", "an empty slot is refused");
    });
    await t.test("switches by a click on its slot in the bar", async () => {
      await home();
      await s.click("slot:2");
      await switched();
    });
    await t.test("switches by keyboard in the panel, which then closes", async () => {
      await home();
      await s.open("workspace");
      await key("Right");
      await key("Return");
      await switched();
      await s.closed();
    });
    await w.close();
    await home().catch(() => swaymsg("workspace", "1"));

    await t.test("a second output gets its own bar and workspace, and loses it when unplugged", async () => {
      swaymsg("create_output");
      const two = await s.want("two bars", (d) => d.workspaces.length === 2 && d.regions.length === 2);
      const other = two.workspaces.find((x) => x.output !== OUTPUT).output;
      swaymsg("focus", "output", other);
      swaymsg("workspace", "4");
      swaymsg("focus", "output", OUTPUT);
      await s.want("each shows its own", (d) => slot(d) === 1 && slot(d, other) === 4);
      swaymsg("output", other, "unplug");
      await s.want("one bar", (d) => d.workspaces.length === 1 && d.regions.length === 1);
    });
  });

  await t.shell("stale-signature", { env: { HYPRLAND_INSTANCE_SIGNATURE: "deadbeef" }, expect: [/ServerNotFoundError/] }, async (s) => {
    await t.test("a stale Hyprland signature doesn't win over the compositor that answers", () => ok(s.dump().compositor === "ext-workspace", "adapter", s.dump().compositorReason));
  });
  await t.shell("forced-hyprland", { config: { compositor: "hyprland", deadlines: { serviceReadyMs: 1500 } }, expect: [/Cannot connect to hyprland/] }, async (s) => {
    await t.test("a compositor that never answers is an error that names the deadline", () => {
      const w = workspace(s.dump());
      ok(w.state === "error" && /within 1500 ms/.test(w.detail.error), "error with the deadline", w.detail.error);
    });
  });
  await t.shell("compositor-none", { config: { compositor: "none" } }, async (s) => {
    await t.test("no compositor: workspaces and layouts say why, all else works", async () => {
      const d = s.dump();
      ok(/forced by config/.test(d.compositorReason) && workspace(d).state === "unavailable" && d.layout.state === "unavailable", "unavailable", [d.compositorReason, workspace(d).state, d.layout.state]);
      same(components(d).filter(([k, c]) => !["layout", "wallpaper", "workspace"].includes(k) && ["error", "unavailable", "loading"].includes(c.state)).map(([k]) => k), [], "other components in trouble");
      ok(panel(await s.open("battery")).component === "battery", "panels open");
    });
  });

  const fx = join(OUT, "workspaces.json");
  const tags = (...on) => writeFileSync(fx, JSON.stringify({ focusedOutput: null, workspaces: [1, 2, 3, 4].map((i) => ({ key: `w${i}`, index: i, name: String(i), output: OUTPUT, active: on.includes(i), focused: i === 3, urgent: false })) }));
  tags(1, 3);
  await t.shell("tags", { env: { SHELLF_WORKSPACE_FIXTURE: fx }, config: { workspaces: { count: 4, names: ["web", "code"] } } }, async (s) => {
    await t.test("several active tags (MangoWC): all reported, the focused one is the slot, live", async () => {
      const w = workspace(s.dump());
      same([w.detail.activeSlots, w.detail.slot, w.label], [[1, 3], 3, "1+3"], "active slots, slot, label");
      same(w.detail.slotNames.slice(0, 3), ["web", "code", ""], "configured names");
      tags(1, 2, 3);
      await s.want("a third", (d) => workspace(d).label === "1+2+3");
    });
  });

  // MangoWC's layouts, through a stand-in mmsg.
  const bin = join(OUT, "mango-bin"), calls = join(bin, "calls"), state = join(bin, "layout");
  mkdirSync(bin, { recursive: true });
  writeFileSync(calls, ""); writeFileSync(state, "DW");
  writeFileSync(join(bin, "mmsg"), `#!/bin/sh
echo "$*" >> "${calls}"
now() { echo '{"monitors":[{"name":"${OUTPUT}","active":true,"layout_symbol":"'"$(cat "${state}")"'"}]}'; }
case "$1 $2" in
    "get layouts") echo '{"layouts":[{"symbol":"T","name":"tile"},{"symbol":"S","name":"scroller"},{"symbol":"DW","name":"dwindle"}]}' ;;
    "get all-monitors") now ;;
    "watch all-monitors") was=""; while sleep 0.1; do is=$(cat "${state}"); [ "$is" = "$was" ] || now; was=$is; done ;;
esac
`, { mode: 0o755 });
  await t.shell("mango-layout", { env: { MANGO_INSTANCE_SIGNATURE: "stub" }, path: stubPath(bin) }, async (s) => {
    await t.test("MangoWC layouts: read, followed live, and switched (dry run: recorded, not sent)", async () => {
      await s.want("dwindle", (d) => d.layout.state === "ok" && d.layout.detail.backend === "mango" && d.layout.detail.mode === "dwindle");
      writeFileSync(state, "S");
      await s.want("scroll", (d) => d.layout.detail.mode === "scroll");
      ok(s.act("layout", "setLayout", { layout: "dwindle" }) === "ok", "accepted");
      await s.want("recorded as a dry run", (d) => d.layout.detail.last?.layout === "dwindle" && d.layout.detail.last.dryRun === true);
      ok(!/dispatch/.test(readFileSync(calls, "utf8")), "mmsg dispatch was not called");
    });
    await t.test("the workspaces panel has the switch: by click, by L, and by Tab and Enter; it stays open", async () => {
      writeFileSync(state, "DW");
      await s.want("dwindle", (d) => d.layout.detail.mode === "dwindle");
      const asked = () => (s.log.match(/shellf layout: dry run.*scroller/g) ?? []).length;
      await s.open("workspace");
      for (const how of [() => s.click("layout:switch"), () => key("l"), async () => { await s.toItem("layout"); await key("Return"); }]) {
        const n = asked();
        await how();
        await eventually("the next layout is asked for", () => asked() === n + 1);
        ok(panel(s.dump()).component === "workspace", "the panel stays");
      }
    });
    await t.test("it is no tile and has no panel", () => ok(s.ipc("popover", "layout", "") === "refused", "refused"));
  });
}
