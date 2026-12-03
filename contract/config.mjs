import { make, loading } from "./shape.mjs";

// input: { status: "loading" | "missing" | "parseError" | "ok", path, parseError,
//          errors: [{ key, message }], usingLastGood }
export function derive(input) {
  if (!input || input.status === "loading") return loading();
  const base = { path: input.path, keyErrors: input.errors ?? [] };
  if (input.status === "missing") return make("absent", "normal", "cfg", Object.assign({}, base, { source: "defaults" }));
  if (input.status === "parseError") {
    const using = input.usingLastGood ? "using last good config" : "using defaults";
    return make("error", "warning", "cfg!", Object.assign({}, base, { source: input.usingLastGood ? "lastGood" : "defaults",
      error: `parse error: ${input.parseError}; ${using}` }));
  }
  if (base.keyErrors.length > 0) {
    return make("error", "warning", "cfg!", Object.assign({}, base, { source: "file",
      error: base.keyErrors.map((e) => `${e.key}: ${e.message}`).join("; ") }));
  }
  return make("ok", "normal", "cfg", Object.assign({}, base, { source: "file" }));
}
