import { make, loading, action, validate as exact } from "./shape.mjs";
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
  c.actions = [
    open ? action("close", "close", true, { role: "primary" }) : action("open", "open", c.state !== "loading", { role: "primary" }),
    action("query", "search", open, { hidden: true }),
  ];
  // Every app and desktop action is launchable by its id (not only the ranked ones), so a
  // result picked a moment before the list changed still validates.
  for (const a of i.apps ?? []) {
    c.actions.push(action("launch", a.name, true, { arg: { id: a.id }, hidden: true, closes: true }));
    for (const x of a.actions ?? []) {
      c.actions.push(action("launch", `${a.name}: ${x.name}`, true, { arg: { id: a.id, action: x.id }, hidden: true, closes: true }));
    }
  }
  if (ext.name) {
    c.actions.push(action("external", ext.name, ext.status === "ok", Object.assign({ closes: true },
      ext.status === "ok" ? {} : { reason: `${ext.name} is not installed (apps.launcher)` })));
  }
  return c;
}

// invoke() check: query carries free text (any string up to 200 characters); everything else
// must match a listed action exactly (shape.validate).
export function validate(c, id, arg) {
  if (id !== "query") return exact("launcher", c, id, arg);
  const a = (c.actions ?? []).find((x) => x.id === "query");
  if (!a || !a.enabled) return "launcher action \"query\" is disabled: the launcher is closed";
  if (!(arg && typeof arg.text === "string" && arg.text.length <= 200)) return "query needs a text of at most 200 characters";
  return "";
}
