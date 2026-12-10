// Tier A driver. Runs *inside* a headless Sway (see run.sh) and drives test instances of
// the shell through `qs ipc`. It decides pass/fail itself and ends every instance with the
// shell's IPC quit(), so the three outcomes are distinct:
//   exit 0 = all checks passed, 1 = a check failed, 2 = harness error,
//   and run.sh's outer `timeout` (exit 124) = something hung.
// Env: REPO (repo root), OUT (artifact dir), QUICK=1 skips the minute-boundary clock check.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  OUT, state, results, log, udevadmMonitors, startStorageBus, stopStorageBus, guards,
} from "./lib/harness.mjs";
import {
  main, tray, controls, stage3b, wifiJoin, plates, systemTile, missingTools, compositorNone, activeSlots,
} from "./suites/core.mjs";
import {
  notifications, notificationsProbe, polkit, notificationsSaved, taskbar, storage,
} from "./suites/services.mjs";
import {
  inBarExpansion, levelSet, popoverCoreHost, maskClickThrough, seeThrough,
} from "./suites/popovers.mjs";
import {
  uiBar, uiExpand, uiSurfaces, uiDefault, uiTray, uiTiles, uiHorizontal, themePersist,
} from "./suites/ui.mjs";
import { greeter } from "./suites/greeter.mjs";
import { frameEqualUpdate, motionPolicy } from "./suites/motion.mjs";

const SECTIONS = {
  seeThrough, stage3b, wifiJoin, plates, systemTile, missingTools, notificationsProbe,
  uiBar, uiExpand, uiSurfaces, uiDefault, uiTray, uiTiles, uiHorizontal, greeter, themePersist,
  tray, taskbar, main, controls, notificationsSaved, storage,
  notifications, polkit,
  maskClickThrough, compositorNone, activeSlots, motionPolicy,
  frameEqualUpdate, levelSet, popoverCoreHost, inBarExpansion,
};

// Each section's wall time (Stage 10e): logged as it ends (so a run cut short by
// HEADLESS_TIMEOUT still shows where the time went), and as a table at the end.
const TIMINGS = [];
const timed = (name, fn) => async () => {
  const t0 = Date.now();
  try { return await fn(); } finally {
    const sec = (Date.now() - t0) / 1000;
    TIMINGS.push([name, sec]);
    log(`time ${name}: ${sec.toFixed(1)} s`);
  }
};

// ONLY=a,b: those sections, in that order.
const ONLY = process.env.ONLY
  ? () => process.env.ONLY.split(",").reduce((p, n) => p.then(timed(n, () => SECTIONS[n]())), Promise.resolve())
  : null;

const SUITE_ORDER = [
  "main", "tray", "controls", "stage3b", "wifiJoin", "plates", "systemTile", "popoverCoreHost", "missingTools",
  "notifications", "notificationsProbe", "notificationsSaved", "polkit", "taskbar", "storage",
  "frameEqualUpdate", "levelSet",
  "inBarExpansion", "seeThrough", "maskClickThrough", "activeSlots", "compositorNone",
  "uiBar", "uiExpand", "uiSurfaces", "uiDefault", "uiTray", "uiTiles", "uiHorizontal", "greeter", "themePersist",
];

let chain = Promise.resolve()
  .then(() => { state.udevBefore = udevadmMonitors(); })
  .then(startStorageBus)
  .then(() => ONLY ? ONLY().then(() => { throw "only"; }) : null);

for (const name of SUITE_ORDER) chain = chain.then(timed(name, SECTIONS[name]));

chain
  .then(timed("motionPolicy", () => process.env.QUICK === "1" ? null : motionPolicy()))
  .then(() => guards(state.udevBefore))
  .catch((e) => { if (e === "only") return; log(`HARNESS ERROR ${e.stack}`); process.exitCode = 2; })
  .finally(() => {
    stopStorageBus();
    const failed = results.filter((x) => !x.ok);
    writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 1));
    const total = TIMINGS.reduce((t, [, sec]) => t + sec, 0);
    log(`\nsection times (s): ${TIMINGS.map(([n, sec]) => `${n} ${sec.toFixed(0)}`).join(", ")}; total ${total.toFixed(0)}`);
    writeFileSync(join(OUT, "timings.json"), JSON.stringify(Object.fromEntries(TIMINGS), null, 1));
    if (process.exitCode === 2) {
      // Not a pass, whatever the checks before it said; and what the section left open (a pointer,
      // a shell) must not keep the run alive until HEADLESS_TIMEOUT.
      const left = (process.env.ONLY ? process.env.ONLY.split(",") : SUITE_ORDER).filter((n) => !TIMINGS.some(([t]) => t === n));
      log(`\nCRASHED in ${TIMINGS.length > 0 ? TIMINGS[TIMINGS.length - 1][0] : "setup"}, see HARNESS ERROR; ${results.length} checks until then, ${failed.length} failed; never ran: ${left.join(", ") || "-"}`);
      process.exit(2);
    }
    log(`\n${results.length - failed.length}/${results.length} checks passed`);
    process.exitCode = failed.length === 0 ? 0 : 1;
  });
