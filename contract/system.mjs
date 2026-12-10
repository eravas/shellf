import { make, action } from "./shape.mjs";

// input (SystemModel.value): { expanded, cpu, memory, disk (percent | null: not read yet), error }
// The theme switcher and the power menu beside them are contracts of their own.
export function derive(input) {
  const i = input ?? {};
  const open = i.expanded === true;
  const c = make(open ? "expanded" : "collapsed", i.error ? "notice" : "normal", "sys", {
    expanded: open, cpu: i.cpu ?? null, memory: i.memory ?? null, disk: i.disk ?? null, error: i.error ?? "",
  });
  c.actions = [action("toggle", open ? "hide metrics" : "show metrics", true, { role: "primary" })];
  return c;
}
