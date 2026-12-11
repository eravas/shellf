// Pure: the bar's edge chosen on the Codex's Binding page (BarModel.qml), kept beside the config
// value it was chosen over: it holds only while bar.edge still says that, so an edit there wins.
export const EDGES = ["left", "right", "top", "bottom"];

// text of bar.json → { edge, over } or null.
export function parseChoice(text) {
  try {
    const o = JSON.parse(String(text ?? ""));
    return o && EDGES.includes(o.edge) && EDGES.includes(o.over) ? { edge: o.edge, over: o.over } : null;
  } catch (e) {
    return null;
  }
}
export function choiceText(choice) {
  return JSON.stringify(choice ?? {}) + "\n";
}
// Choosing what the config says anyway is no choice.
export function choose(edge, configured) {
  return edge === configured ? null : { edge, over: configured };
}
export function edgeOf(choice, configured) {
  return choice && choice.over === configured ? choice.edge : configured;
}
