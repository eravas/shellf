import { make, loading } from "./shape.mjs";
import { formatTime } from "./format.mjs";

// input: { status: "loading" | "ready", year, month, day, weekday, hours, minutes }
// cfg:   config.clock
export function derive(input, cfg) {
  if (!input || input.status !== "ready") return loading();
  const timeText = formatTime(cfg.format, input);
  const dateText = formatTime(cfg.dateFormat, input);
  const isoDate = `${input.year}-${String(input.month).padStart(2, "0")}-${String(input.day).padStart(2, "0")}`;
  return make("ok", "normal", timeText, {
    hours: input.hours, minutes: input.minutes, isoDate,
    weekday: input.weekday, timeText, dateText,
  });
}
