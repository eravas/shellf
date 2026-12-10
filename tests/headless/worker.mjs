// Runs one spec inside its own headless Sway and session bus (started by run.mjs).
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { REPO, t, log, current, results, saveResults } from "./lib/core.mjs";
import { startWorld, startInput, endWorld, swaymsg } from "./lib/world.mjs";
import "./lib/shell.mjs";

const name = process.env.SPEC, limit = Number(process.env.SPEC_TIMEOUT_MS);
const t0 = Date.now();
function end(extra) {
  saveResults(Object.assign({ ms: Date.now() - t0 }, extra));
  endWorld();
  try { swaymsg("exit"); } catch { /* going down */ }
  process.exit(0);
}
setTimeout(() => {
  const at = current.test || "between tests";
  log(`HANG ${name}: over ${limit} ms, in: ${at}`);
  results.push({ name: `${name}: finishes within ${limit} ms`, ok: false, error: `hung in: ${at}` });
  end({ hung: true });
}, limit);

try {
  const spec = await import(pathToFileURL(join(REPO, `tests/headless/specs/${name}.mjs`)));
  await startWorld(["nm", "bluez", "upower", "udisks", ...(spec.needs ?? [])]);
  await startInput();
  await spec.default(t);
  end();
} catch (e) {
  log(`HARNESS ERROR ${e.stack}`);
  end({ crashed: e.message });
}
