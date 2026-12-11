// Pure: the notification history file (~/.local/state/shellf/notifications.json).
// No Qt; NotificationModel reads and writes the file, node tests load this.
//
// File: { "version": 1, "savedAt": <ms>, "items": [ item, ... ] }, newest first.
// item: { sid, app, summary, bodyRich, bodyText, urgency, icon, image, time } (sid: the
// server's id when it was saved, only to spot duplicates after a reload). bodyRich is already
// sanitized (markup.mjs) when written, and sanitized again when read (it's idempotent), so a
// hand-edited file can't inject markup. Actions aren't kept: after a restart the sender
// can't receive them. Neither are popups, ids or anything transient.
import { sanitize, plain } from "./markup.mjs";

export const VERSION = 1;
const DAY = 24 * 3600 * 1000;
const URGENCY = new Set(["low", "normal", "critical"]);

// A stored image is only kept if it is a file path: an image:// URL is Quickshell's
// in-memory copy and means nothing after a restart.
const fileImage = (s) => (typeof s === "string" && (s.startsWith("/") || s.startsWith("file://")) ? s : "");

// items: the contract's history items (live and restored). cfg: { savedMax, savedDays }.
// → the file's text, or null when saving is off (savedMax 0).
export function toFile(items, now, cfg) {
  if (!(cfg.savedMax > 0)) return null;
  const minTime = now - cfg.savedDays * DAY;
  const out = (items ?? [])
    .filter((n) => !n.transient && n.time >= minTime)
    .sort((a, b) => b.time - a.time)
    .slice(0, cfg.savedMax)
    .map((n) => ({
      sid: n.restored ? (n.sid ?? 0) : n.id, app: n.app ?? "", summary: n.summary ?? "", bodyRich: n.bodyRich ?? "", bodyText: n.bodyText ?? "",
      urgency: URGENCY.has(n.urgency) ? n.urgency : "normal", icon: n.icon ?? "", image: fileImage(n.image), time: n.time,
    }));
  return JSON.stringify({ version: VERSION, savedAt: now, items: out });
}

// text: the file's content ("" = no file). → { items, error }. error: the file is unusable
// (not JSON, wrong shape, newer version): the caller moves it aside and reports it. A single
// malformed item is dropped quietly; items past the caps are dropped. Restored items get
// negative ids (-1 newest) so they never collide with the server's (from 1 up).
export function fromFile(text, now, cfg) {
  if (!text || !String(text).trim()) return { items: [], error: "" };
  let d;
  try { d = JSON.parse(text); } catch (e) { return { items: [], error: `not JSON (${String(e.message ?? e).slice(0, 80)})` }; }
  if (!d || typeof d !== "object" || Array.isArray(d)) return { items: [], error: "not an object" };
  if (d.version !== VERSION) return { items: [], error: `unknown version ${JSON.stringify(d.version)}` };
  if (!Array.isArray(d.items)) return { items: [], error: "no items list" };
  const minTime = now - cfg.savedDays * DAY;
  const items = d.items
    .filter((n) => n && typeof n === "object" && Number.isFinite(n.time) && n.time >= minTime && n.time <= now + DAY)
    .sort((a, b) => b.time - a.time)
    .slice(0, Math.max(0, cfg.savedMax))
    .map((n, i) => {
      const body = sanitize(typeof n.bodyRich === "string" ? n.bodyRich : "");
      return {
        id: -(i + 1), app: plain(n.app, 60), summary: plain(n.summary), bodyRich: body.rich, bodyText: body.text,
        urgency: URGENCY.has(n.urgency) ? n.urgency : "normal",
        icon: typeof n.icon === "string" ? n.icon.slice(0, 500) : "", image: fileImage(n.image),
        actions: [], resident: false, time: n.time, popup: false, seen: true, restored: true, sid: Number.isInteger(n.sid) ? n.sid : 0,
      };
    });
  return { items, error: "" };
}

// `restored` plus a copy of the live notification `n`, for when the server is about to drop it
// though nobody deleted it (its action ran). dropDuplicates hides the copy until it is gone.
// Nothing can be sent to the app any more, so no actions, like after a restart.
export function keep(restored, n) {
  if (n.transient || dropDuplicates(restored, [n]).length < restored.length) return restored;
  const id = restored.reduce((m, r) => Math.min(m, r.id), 0) - 1;
  return [{
    id, app: n.app, summary: n.summary, bodyRich: n.bodyRich, bodyText: n.bodyText, urgency: n.urgency,
    icon: n.icon, image: fileImage(n.image), actions: [], resident: false, time: n.time, popup: false, seen: true, restored: true, sid: n.id,
  }].concat(restored);
}

// A restored copy of a notification the server still tracks (a live QML reload keeps them,
// with a new time): same server id, app and summary. Shown once, as the live one. After a
// restart ids start again from 1, so a new notification could hide an older saved one only
// if it also has the same app and summary.
export function dropDuplicates(restored, live) {
  return restored.filter((r) => !live.some((l) => l.id === r.sid && l.summary === r.summary && l.app === r.app));
}
