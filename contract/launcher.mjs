import { make, loading, action, validate as exact, safeJson } from "./shape.mjs";
import { rank } from "./fuzzy.mjs";

// input (LauncherModel.value):
//   { status: "loading" | "ready", apps: [...] (model/apps.mjs), filterError,
//     open, query, openedAt, lastError, last: { name, at } | null,
//     external: { status: "loading" | "ok" | "absent", name } }   (apps.launcher, e.g. fuzzel)
// State: loading, closed, open. The window shows while open; results are ranked here from
// the query (contract/fuzzy.mjs), so any presentation just lists detail.results.
export const MAX_RESULTS = 50;

export function derive(input) {
  if (!input || input.status === "loading") return withActions(loading(empty(input)), input);
  const apps = input.apps ?? [];
  const results = input.open ? rank(input.query, apps, MAX_RESULTS) : [];
  const c = make(input.open ? "open" : "closed", input.lastError || input.filterError ? "notice" : "normal", "run",
    Object.assign(empty(input), { results, count: apps.length }));
  return withActions(c, input);
}

function empty(input) {
  const i = input ?? {};
  return {
    open: !!i.open, query: i.query ?? "", openedAt: i.openedAt ?? 0, results: [], count: 0,
    filterError: i.filterError ?? "", lastError: i.lastError ?? "", last: i.last ?? null,
    external: i.external?.name ?? "",
  };
}

function withActions(c, input) {
  const i = input ?? {};
  const ext = i.external ?? {};
  const open = !!i.open;
  const ready = c.state !== "loading";
  c.actions = [
    open ? action("close", "close", true, { role: "primary" }) : action("open", "open", ready, { role: "primary" }),
    action("query", "search", open, { hidden: true }),
    action("launch", "launch", ready, Object.assign({ hidden: true, closes: true }, ready ? {} : { reason: "launcher is still loading" })),
  ];
  const appMap = new Map();
  for (const a of i.apps ?? []) {
    appMap.set(a.id, new Set((a.actions ?? []).map((x) => x.id)));
  }
  Object.defineProperty(c, "_launchApps", { value: appMap, enumerable: false });
  if (ext.name) {
    c.actions.push(action("external", ext.name, ext.status === "ok", Object.assign({ closes: true },
      ext.status === "ok" ? {} : { reason: ext.status === "loading" ? `checking ${ext.name}…` : `${ext.name} is not installed (apps.launcher)` })));
  }
  return c;
}

// invoke() check: query carries free text (any string up to 200 characters); launch checks
// app id and optional desktop action dynamically; everything else uses shape.validate.
export function validate(c, id, arg) {
  if (id === "launch") {
    const a = (c.actions ?? []).find((x) => x.id === "launch");
    if (!a) return "launcher has no action \"launch\"";
    if (!a.enabled) return `launcher action "launch" is disabled${a.reason ? `: ${a.reason}` : ""}`;
    const okObj = typeof arg === "object" && arg !== null && !Array.isArray(arg);
    const keys = okObj ? Object.keys(arg) : [];
    const allowedKeys = keys.every((k) => k === "id" || k === "action");
    const appSet = c._launchApps;
    const acts = okObj && typeof arg.id === "string" ? (appSet ? appSet.get(arg.id) : null) : null;
    const match = !!acts && allowedKeys && (keys.length === 1 || (keys.length === 2 && typeof arg.action === "string" && acts.has(arg.action)));
    if (!match) return `launcher action "launch" does not take ${safeJson(arg ?? {})}`;
    return "";
  }
  if (id !== "query") return exact("launcher", c, id, arg);
  const a = (c.actions ?? []).find((x) => x.id === "query");
  if (!a || !a.enabled) return "launcher action \"query\" is disabled: the launcher is closed";
  if (!(arg && typeof arg.text === "string" && arg.text.length <= 200)) return "query needs a text of at most 200 characters";
  return "";
}
