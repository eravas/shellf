// Bars of every make: few tiles, many, the same twice, any order. The rules are in lib/rules.mjs.
import { bar, module_ } from "../lib/spec.mjs";
import { STILL, PANELS, reserved, laidOut, opensAndCloses } from "../lib/rules.mjs";

const SHAPES = {
  "a few tiles": ["clock", "decor", "network", "power"],
  "one tile": ["battery"],
  "no spacer": ["clock", "workspaces", "battery", "volume", "network", "power"],
  "the same tile twice": ["power", "clock", "decor", "power", "battery"],
  "spacers of different weight": ["clock", { type: "decor", weight: 3 }, "power", { type: "decor", weight: 1 }, { type: "system", items: ["battery", "volume"] }],
  "a group with its own rows": ["decor", { type: "system", items: ["bluetooth", "battery", "network", "microphone", "volume"] }, "clock"],
  "everything backwards": ["system", "network", "audio", "display", "decor", "config", "layout", "notifications", "tray", "storage", "windows", "workspaces", "clock"],
};

export default async function (t) {
  for (const edge of ["left", "bottom"]) {
    await t.shell(`shapes-${edge}`, { config: { bar: { edge }, ...STILL }, notifications: true }, async (s) => {
      for (const [name, tiles] of Object.entries(SHAPES)) {
        await t.test(`${name}: live, the configured tiles, laid out; a panel opens, by IPC and by hand`, async () => {
          s.writeConfig({ bar: { edge, tiles }, ...STILL });
          await s.want("the configured tiles are there", (d) => bar(d).tiles.length === tiles.length);
          const d = await s.settled();
          laidOut(d);
          reserved(edge);
          const panels = PANELS.filter((p) => module_(d, p) && !module_(d, p).hidden);
          await opensAndCloses(s, panels[0]);
          await s.click(panels.at(-1));
          await s.opened(panels.at(-1));
        });
      }
    });
  }
}
