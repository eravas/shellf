// The default bar on each edge, switched live: laid out, room reserved, every panel opens and closes.
import { bar, ok, picture, sleep } from "../lib/spec.mjs";
import { STILL, PANELS, reserved, laidOut, opensAndCloses } from "../lib/rules.mjs";

export default async function (t) {
  await t.shell("edges", { config: STILL, notifications: true }, async (s) => {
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

  // Started on an edge, and turned to it: the same bar, to the pixel, whatever it looks like.
  const look = async (tag, from, to) => {
    let shot = null;
    await t.shell(tag, { config: { bar: { edge: from }, ...STILL }, notifications: true }, async (s) => {
      if (to !== from) {
        s.writeConfig({ bar: { edge: to }, ...STILL }, { atomic: true });
        await s.want(`the bar is on the ${to}`, (d) => d.edge === to);
      }
      await s.settled();
      await sleep(600);
      shot = picture();
    });
    return shot;
  };
  for (const [from, to] of [["left", "top"], ["bottom", "right"]]) {
    const fresh = await look(`fresh-${to}`, to, to), turned = await look(`turned-${to}`, from, to);
    await t.test(`turned from ${from} to ${to}, every tile looks as if it had started there`, () => ok(fresh && turned && !turned.differsFrom(fresh), "the same picture"));
  }
}
