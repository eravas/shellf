// The default bar on each edge, switched live: laid out, room reserved, every panel opens and closes.
import { bar } from "../lib/spec.mjs";
import { FLIP, STILL, PANELS, reserved, laidOut, opensAndCloses } from "../lib/rules.mjs";

export default async function (t) {
  await t.shell("edges", { config: STILL, notifications: true, expect: [FLIP] }, async (s) => {
    for (const edge of ["left", "top", "right", "bottom"]) {
      await t.test(`${edge}: switches there live, laid out on the screen, space reserved`, async () => {
        s.writeConfig({ bar: { edge }, ...STILL });
        await s.want(`the bar is on the ${edge}`, (d) => d.edge === edge && bar(d));
        laidOut(await s.settled());
        reserved(edge);
      });
      await t.test(`${edge}: every panel opens on the screen, Esc closes it, the bar comes back as it was`, async () => {
        for (const name of PANELS) await opensAndCloses(s, name);
      });
      await t.test(`${edge}: compact holds the same rules`, async () => {
        s.ipc("bar", "compact");
        try {
          laidOut(await s.settled());
          reserved(edge);
          for (const name of ["clock", "battery", "power"]) await opensAndCloses(s, name);
        } finally { s.ipc("bar", "expand"); }
      });
    }
  });
}
