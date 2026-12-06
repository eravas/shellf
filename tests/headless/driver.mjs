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
  main, tray, controls, stage3b, plain, missingTools, compositorNone, activeSlots,
} from "./suites/core.mjs";
import {
  notifications, notificationsProbe, polkit, notificationsSaved, taskbar, storage,
} from "./suites/services.mjs";
import {
  popoverLooks, inBarExpansion, levelSet, popoverCoreHost, popoverCompare,
  maskClickThrough, shadowFramesEdge, seeThrough,
} from "./suites/popovers.mjs";
import {
  skinFallbacks, skinSceneStub, windowsSkinned, windowsFallback, windowsCompare,
} from "./suites/skins.mjs";
import {
  brutBar, brutExpand, brutSurfaces, brutDefault, brutTray, themePersist,
} from "./suites/brut.mjs";
import { lockScreen, unlockHold, lockContainment, greeter } from "./suites/lock-greeter.mjs";
import { frameEqualUpdate, motionPolicy } from "./suites/motion.mjs";

const SECTIONS = {
  seeThrough, plain, stage3b, missingTools, notificationsProbe,
  brutBar, brutExpand, brutSurfaces, brutDefault, brutTray, greeter, themePersist,
  tray, taskbar, main, controls, notificationsSaved, storage, lockScreen,
  popoverLooks, popoverCompare, notifications, polkit,
  windowsSkinned, windowsFallback, windowsCompare,
  maskClickThrough, compositorNone, activeSlots, shadowFramesEdge,
  skinFallbacks, skinSceneStub, unlockHold, motionPolicy, lockContainment,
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
  "main", "tray", "controls", "stage3b", "plain", "popoverLooks", "popoverCoreHost", "missingTools",
  "notifications", "notificationsProbe", "notificationsSaved", "polkit", "taskbar", "storage", "lockScreen",
  "skinFallbacks", "skinSceneStub", "unlockHold", "lockContainment", "frameEqualUpdate", "levelSet",
  "inBarExpansion", "seeThrough", "maskClickThrough", "activeSlots", "shadowFramesEdge",
  "windowsSkinned", "windowsFallback", "compositorNone",
  // brut (Stage 10e): the default skin's own sections.
  "brutBar", "brutExpand", "brutSurfaces", "brutDefault", "brutTray", "greeter", "themePersist",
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
    log(`\n${results.length - failed.length}/${results.length} checks passed`);
    if (process.exitCode !== 2) process.exitCode = failed.length === 0 ? 0 : 1;
  });
