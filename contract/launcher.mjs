import { make, loading, unavailable, action } from "./shape.mjs";

// input: { status: "loading" | "ok" | "absent", name } — the configured launcher (apps.launcher).
// A click runs it (Illuminated's launcher icon). The shell's own launcher is a later stage.
export function derive(input) {
  if (!input || input.status === "loading") return loading();
  if (input.status === "absent") return unavailable(`${input.name} is not installed (apps.launcher)`);
  const c = make("ok", "normal", "run", { launcher: input.name });
  c.actions = [action("open", input.name, true, { role: "primary", closes: true })];
  return c;
}
