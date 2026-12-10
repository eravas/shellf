// Pure: /proc and df text → CPU, memory and disk use in percent (null when it can't be read).
const pct = (used, total) => total > 0 ? Math.round(Math.max(0, Math.min(1, used / total)) * 100) : null;

// The first line of /proc/stat → { busy, total } ticks since boot. guest time is already in user.
export function parseStat(text) {
  const m = /^cpu\s+(.+)$/m.exec(String(text ?? ""));
  if (!m) return null;
  const v = m[1].trim().split(/\s+/).slice(0, 8).map(Number);
  if (v.length < 4 || v.some((n) => !Number.isFinite(n))) return null;
  const total = v.reduce((a, b) => a + b, 0);
  return { busy: total - v[3] - (v[4] ?? 0), total };
}

// Use between two readings; without an earlier one there is nothing to say yet.
export function cpuPercent(prev, cur) {
  return prev && cur && cur.total > prev.total ? pct(cur.busy - prev.busy, cur.total - prev.total) : null;
}

export function memPercent(text) {
  const get = (k) => { const m = new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(String(text ?? "")); return m ? Number(m[1]) : null; };
  const total = get("MemTotal"), avail = get("MemAvailable");
  return total === null || avail === null ? null : pct(total - avail, total);
}

// `df -P <path>`: df's own percentage (of what a user may write), from the last line.
export function diskPercent(text) {
  const m = /\s(\d+)%\s+\S+\s*$/.exec(String(text ?? "").trim());
  return m ? Math.min(100, Number(m[1])) : null;
}
