import { make, action } from "./shape.mjs";

// Light / dark colour scheme contract.
// input (ThemeModel.value, and PaletteModel.value as palette): { scheme: "light" | "dark", lastError,
// last, dryRun, palette: { mode: "tokens" | "wallpaper", image, curated, lastError } }
export function derive(input) {
  const scheme = input && input.scheme === "dark" ? "dark" : "light";
  const next = scheme === "dark" ? "light" : "dark";
  const palette = (input && input.palette) || { mode: "tokens", image: "", curated: "", lastError: "" };
  const lastError = [(input && input.lastError) || "", palette.lastError].filter(Boolean).join("; ");
  const c = make(scheme, lastError ? "notice" : "normal", scheme, {
    scheme,
    lastError,
    palette: { mode: palette.mode, image: palette.image, curated: palette.curated },
    last: (input && input.last) || null,
    dryRun: !!(input && input.dryRun),
  });
  c.actions = [
    action("toggle", next === "dark" ? "Dark mode" : "Light mode", true, { role: "primary" }),
    action("set", "Light", scheme !== "light", { arg: { scheme: "light" }, reason: scheme === "light" ? "current" : "" }),
    action("set", "Dark", scheme !== "dark", { arg: { scheme: "dark" }, reason: scheme === "dark" ? "current" : "" }),
  ];
  return c;
}
