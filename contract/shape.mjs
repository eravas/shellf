// The common contract shape. Every derive() returns make(...), so fields are never missing.
export const LEVELS = ["normal", "notice", "warning", "critical"];

export function make(state, level, label, detail = {}) {
  return {
    state,
    level,
    label: label === "" || label == null ? "—" : String(label),
    detail: Object.assign({ error: "" }, detail),
    actions: [], // Stage 1: no component has actions.
  };
}

// Shared states. Labels are short because the debug bar is narrow.
export const loading = (detail) => make("loading", "normal", "…", detail);
export const errorState = (msg, detail) => make("error", "notice", "err", Object.assign({}, detail, { error: msg || "unknown error" }));
export const unavailable = (msg, detail) => make("unavailable", "notice", "n/a", Object.assign({}, detail, { error: msg || "unavailable" }));
