// Pure: the Codex's Sound page, in words (see prose.mjs). What something is at is said in prose; what
// it could be instead is a list. The two directions use different words, so typing one finds it.
const SAID = {
  volume: { rubric: "Of sound", who: "Sound", on: "playing", off: "silenced", none: "There is nothing here to play sound through." },
  microphone: { rubric: "Of the microphone", who: "The microphone", on: "listening", off: "closed", none: "There is no microphone." },
};
const find = (c, id) => (c.actions ?? []).find((a) => a.id === id);

function direction(c) {
  const say = SAID[c.name], d = c.detail ?? {};
  const parts = [];
  if (c.state === "loading") parts.push(`${say.who} has not answered yet.`);
  else if (c.state === "absent") parts.push(say.none);
  else if (typeof d.percent !== "number" || c.state === "error" || c.state === "unavailable") {
    parts.push(`${say.who} can’t be read: ${d.error || c.label}.`);
    const retry = find(c, "retry");
    if (retry && retry.enabled) parts.push(" ", { id: `${c.name}.retry`, text: "Try again", kind: "do", c: c.name, act: retry }, ".");
  } else {
    parts.push(`${say.who} is `, { id: `${c.name}.mute`, text: d.muted ? say.off : say.on, kind: "toggle", c: c.name, act: find(c, "toggleMute") },
      d.muted ? ", set at " : " at ", { id: `${c.name}.level`, text: String(Math.round(d.percent)), kind: "level", c: c.name, hi: d.setMax ?? 100 },
      " parts in the hundred");
    const options = (c.actions ?? []).filter((a) => a.id === "setDevice" && a.enabled)
      .map((a) => ({ id: `${c.name}.to.${a.arg.name}`, text: a.label, kind: "do", c: c.name, act: a }));
    if (d.sink) parts.push(", through ", options.length > 0 ? { id: `${c.name}.device`, text: d.sink, kind: "choice", c: c.name, options, now: d.sink } : d.sink);
    parts.push(".");
  }
  if (d.lastError) parts.push(` The last change failed: ${d.lastError}.`);
  return { rubric: say.rubric, parts };
}

export function soundPage(volume, microphone) {
  const out = [volume, microphone].filter((c) => c).map(direction);
  const mixer = volume ? find(volume, "openMixer") : null;
  if (mixer && mixer.enabled) {
    out.push({ rubric: "Of each program", parts: ["To set one apart from the rest, open the ", { id: "mixer", text: "mixer", kind: "do", c: "volume", act: mixer }, "."] });
  } else if (mixer && volume.state !== "loading" && mixer.reason) out.push({ rubric: "Of each program", parts: [`There is no mixer to set them apart: ${mixer.reason}.`] });
  return out;
}
