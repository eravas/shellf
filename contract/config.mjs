import { make, loading } from "./shape.mjs";

// input: { status: "loading" | "missing" | "parseError" | "ok", path, parseError,
//          errors: [{ key, message }], usingLastGood,
//          notices: [{ key, message }] (accepted, but worth saying: an old name, a clamp, a
//          skin that fell back) }
// State degraded: the file is fine but there is something to say (level notice). Not named
// after the level it carries, so a state and a level are never confused.
export function derive(input) {
  if (!input || input.status === "loading") return loading();
  const base = { path: input.path, keyErrors: input.errors ?? [], notices: input.notices ?? [] };
  if (input.status === "missing" && base.notices.length === 0) return make("absent", "normal", "cfg", Object.assign({}, base, { source: "defaults" }));
  if (input.status === "parseError") {
    const using = input.usingLastGood ? "using last good config" : "using defaults";
    return make("error", "warning", "cfg!", Object.assign({}, base, { source: input.usingLastGood ? "lastGood" : "defaults",
      error: `parse error: ${input.parseError}; ${using}` }));
  }
  if (base.keyErrors.length > 0) {
    return make("error", "warning", "cfg!", Object.assign({}, base, { source: "file",
      error: base.keyErrors.map((e) => `${e.key}: ${e.message}`).join("; ") }));
  }
  const source = input.status === "missing" ? "defaults" : "file";
  if (base.notices.length > 0) return make("degraded", "notice", "cfg", Object.assign({}, base, { source }));
  return make("ok", "normal", "cfg", Object.assign({}, base, { source }));
}
