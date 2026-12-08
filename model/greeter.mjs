// Pure helpers for greeter.qml (Phase 5): user discovery (/etc/passwd), Freedesktop Wayland
// session discovery (.desktop files), greetd auth-message state transitions, and pre-login
// launch gating. Pure ES module (no Qt.*, no QML imports, no object spread).

const PREFERRED_ORDER = { mango: 0, hyprland: 1 };
const FIELD_CODES = new Set(["f", "F", "u", "U", "d", "D", "n", "N", "i", "c", "k", "v", "m"]);
const SAFE_DESKTOP_NAME = /^[A-Za-z0-9._:-]+$/;

// Resolve greeter light/dark scheme: explicit env override -> cached shellf theme -> "light".
export function resolveScheme(envScheme, cachedText) {
  const envVal = typeof envScheme === "string" ? envScheme.trim() : "";
  if (envVal === "dark" || envVal === "light") return envVal;
  const cachedVal = typeof cachedText === "string" ? cachedText.trim() : "";
  if (cachedVal === "dark" || cachedVal === "light") return cachedVal;
  return "light";
}

// Parse /etc/passwd text -> sorted human login accounts ({ user, uid, gecos, home, shell }).
export function parsePasswd(text) {
  if (typeof text !== "string" || text === "") return [];
  const out = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line[0] === "#") continue;
    const parts = line.split(":");
    if (parts.length < 7) continue;
    const user = parts[0].trim();
    const uidStr = parts[2].trim();
    if (!user || !/^\d+$/.test(uidStr)) continue;
    const uid = Number(uidStr);
    if (uid < 1000 || uid >= 65534) continue;
    const shell = parts[6].trim();
    if (!shell || /\/(nologin|false)$/.test(shell)) continue;
    const gecos = parts[4].split(",")[0].trim();
    const home = parts[5].trim();
    out.push({ user, uid, gecos, home, shell });
  }
  out.sort((a, b) => (a.uid !== b.uid ? a.uid - b.uid : a.user.localeCompare(b.user)));
  return out;
}

// Parse a Freedesktop .desktop Exec= value into an argv array, handling double quotes/escapes
// per Desktop Entry spec and stripping Freedesktop field codes (%f, %F, ...; %% -> %).
export function splitExec(execStr) {
  if (typeof execStr !== "string") return [];
  const tokens = [];
  let cur = "";
  let inToken = false;
  let inQuote = false;
  let hadQuotes = false;
  for (let i = 0; i < execStr.length; i++) {
    const ch = execStr[i];
    if (inQuote) {
      if (ch === "\\") {
        if (i + 1 >= execStr.length) return [];
        cur += execStr[++i];
      } else if (ch === "\"") {
        inQuote = false;
      } else {
        cur += ch;
      }
      inToken = true;
      continue;
    }
    if (ch === " " || ch === "\t") {
      if (inToken) {
        tokens.push({ raw: cur, quoted: hadQuotes });
        cur = "";
        inToken = false;
        hadQuotes = false;
      }
      continue;
    }
    if (ch === "\"") {
      inQuote = true;
      hadQuotes = true;
      inToken = true;
      continue;
    }
    if (ch === "\\" && i + 1 < execStr.length) {
      cur += execStr[++i];
      inToken = true;
      continue;
    }
    cur += ch;
    inToken = true;
  }
  if (inQuote) return [];
  if (inToken) tokens.push({ raw: cur, quoted: hadQuotes });

  const out = [];
  for (const item of tokens) {
    const tok = item.raw;
    let cleaned = "";
    let standaloneCode = false;
    for (let i = 0; i < tok.length; i++) {
      if (tok[i] === "%" && i + 1 < tok.length) {
        const next = tok[i + 1];
        if (next === "%") {
          cleaned += "%";
          i++;
          continue;
        }
        if (FIELD_CODES.has(next)) {
          if (!item.quoted && tok.length === 2) standaloneCode = true;
          i++;
          continue;
        }
      }
      cleaned += tok[i];
    }
    if (!standaloneCode && (cleaned !== "" || item.quoted)) out.push(cleaned);
  }
  return out;
}

function desktopStem(filePath) {
  const base = String(filePath || "").split("/").pop() || "";
  return base.replace(/\.desktop$/, "");
}

// Parse one .desktop file from /usr/share/wayland-sessions into a launch descriptor, or null.
export function parseDesktopFile(text, filePath) {
  if (typeof text !== "string" || !filePath) return null;
  let inEntry = false;
  const fields = Object.create(null);
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line[0] === "#") continue;
    if (line[0] === "[" && line[line.length - 1] === "]") {
      if (line === "[Desktop Entry]") {
        inEntry = true;
        continue;
      }
      if (inEntry) break;
      continue;
    }
    if (!inEntry) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim();
    fields[k] = v;
  }

  if (fields.Type && fields.Type !== "Application") return null;
  if (fields.Hidden === "true" || fields.NoDisplay === "true") return null;
  if (!fields.Name || !fields.Exec) return null;

  const command = splitExec(fields.Exec);
  if (command.length === 0) return null;

  const id = desktopStem(filePath);
  if (!id) return null;

  const desktopNames = (fields.DesktopNames || "")
    .split(";")
    .map((s) => s.trim())
    .filter((s) => SAFE_DESKTOP_NAME.test(s));

  const safeId = SAFE_DESKTOP_NAME.test(id) ? id : "wayland";
  const sessionDesktop = desktopNames[0] || safeId;
  const currentDesktop = desktopNames.length > 0 ? desktopNames.join(":") : safeId;
  const env = [
    "XDG_SESSION_TYPE=wayland",
    "XDG_SESSION_DESKTOP=" + sessionDesktop,
    "XDG_CURRENT_DESKTOP=" + currentDesktop,
  ];

  return {
    id,
    name: fields.Name,
    command,
    env,
    desktopNames,
    tryExec: fields.TryExec || "",
  };
}

// Parse combined session output delimited by "<boundary>:<path>:<boundary>" (or default "===FILE:<path>===").
export function parseSessionDump(text, boundary) {
  if (typeof text !== "string" || text === "") return [];
  const seen = new Set();
  const out = [];
  const hasCustom = typeof boundary === "string" && boundary !== "";
  const prefix = hasCustom ? `${boundary}:` : "===FILE:";
  const suffix = hasCustom ? `:${boundary}` : "===";
  let curPath = "";
  let curLines = [];

  const flush = () => {
    if (!curPath) return;
    const parsed = parseDesktopFile(curLines.join("\n"), curPath);
    if (parsed && !seen.has(parsed.id)) {
      seen.add(parsed.id);
      out.push(parsed);
    }
  };

  for (const line of text.split("\n")) {
    if (line.startsWith(prefix) && line.endsWith(suffix) && line.length > prefix.length + suffix.length) {
      flush();
      curPath = line.slice(prefix.length, -suffix.length).trim();
      curLines = [];
    } else if (curPath) {
      curLines.push(line);
    }
  }
  flush();

  out.sort((a, b) => {
    const pa = Object.prototype.hasOwnProperty.call(PREFERRED_ORDER, a.id) ? PREFERRED_ORDER[a.id] : 999;
    const pb = Object.prototype.hasOwnProperty.call(PREFERRED_ORDER, b.id) ? PREFERRED_ORDER[b.id] : 999;
    if (pa !== pb) return pa - pb;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
  return out;
}

// Decide how to handle Greetd.authMessage(message, error, responseRequired, echoResponse).
export function planAuthMessage(state, msg) {
  const pending = state && typeof state.pendingPassword === "string" && state.pendingPassword !== ""
    ? state.pendingPassword : null;
  const message = msg && typeof msg.message === "string" ? msg.message : "";
  const isError = !!(msg && msg.error);
  const required = !!(msg && msg.responseRequired);
  const echo = !!(msg && msg.echoResponse);

  if (!required) {
    return {
      action: "respond",
      response: "",
      clearPending: isError,
      prompt: "",
      echoResponse: false,
      message,
      messageIsError: isError,
    };
  }
  if (!echo && !isError && pending !== null) {
    return {
      action: "respond",
      response: pending,
      clearPending: true,
      prompt: message || "Password",
      echoResponse: false,
      message: "",
      messageIsError: false,
    };
  }
  return {
    action: "prompt",
    response: null,
    clearPending: true,
    prompt: message || "Response",
    echoResponse: echo,
    message: isError ? message : null,
    messageIsError: isError,
  };
}

// Launch gate: Greetd.launch() only fires once readyToLaunch has arrived AND the pre-login
// transition has completed, with a non-empty session command and no prior launch commit.
export function canCommitLaunch(state) {
  if (!state) return false;
  return state.ready === true
    && state.transitionDone === true
    && state.launched === false
    && state.session !== null
    && typeof state.session === "object"
    && Array.isArray(state.session.command)
    && state.session.command.length > 0
    && typeof state.session.command[0] === "string"
    && state.session.command[0].trim() !== "";
}

// Wrap a session launch argv with systemd-cat so compositor stdout/stderr go to journald
// instead of flashing on tty1 during the greeter -> session DRM handoff.
export function sessionLaunchCommand(session) {
  if (!session || !Array.isArray(session.command) || session.command.length === 0) return [];
  const safeId = typeof session.id === "string" && SAFE_DESKTOP_NAME.test(session.id) ? session.id : "wayland";
  return ["systemd-cat", "-t", `shellf-session-${safeId}`, "--"].concat(session.command);
}
