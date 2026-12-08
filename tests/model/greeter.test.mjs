import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePasswd, splitExec, parseDesktopFile, parseSessionDump, planAuthMessage, canCommitLaunch, resolveScheme, sessionLaunchCommand } from "../../model/greeter.mjs";

test("parsePasswd: keeps human login accounts sorted by uid, ignores system/nobody/nologin", () => {
  const passwd = [
    "root:x:0:0:root:/root:/bin/bash",
    "nobody:x:65534:65534:Kernel Overflow User:/:/usr/bin/nologin",
    "greeter:x:970:970:Greeter User:/var/lib/greeter:/usr/bin/nologin",
    "alice:x:1001:1001:Alice Liddell,Room 4:/home/alice:/bin/zsh",
    "harsh:x:1000:1000:Harsh,,123:/home/harsh:/bin/bash",
    "locked:x:1002:1002:Service Account:/home/locked:/usr/bin/nologin",
    "disabled:x:1003:1003:False Shell:/home/disabled:/bin/false",
    "bob:x:1001:1001::/home/bob:/bin/fish",
    "badline:x:notnum:1000::/home/bad:/bin/sh",
  ].join("\n");

  const users = parsePasswd(passwd);
  assert.deepEqual(users, [
    { user: "harsh", uid: 1000, gecos: "Harsh", home: "/home/harsh", shell: "/bin/bash" },
    { user: "alice", uid: 1001, gecos: "Alice Liddell", home: "/home/alice", shell: "/bin/zsh" },
    { user: "bob", uid: 1001, gecos: "", home: "/home/bob", shell: "/bin/fish" },
  ]);
  assert.deepEqual(parsePasswd(""), []);
});

test("splitExec: handles quotes, escapes, and Freedesktop field codes", () => {
  assert.deepEqual(splitExec("/usr/bin/start-hyprland"), ["/usr/bin/start-hyprland"]);
  assert.deepEqual(splitExec("mango %u"), ["mango"]);
  assert.deepEqual(splitExec('"/opt/My Compositor/run" --flag="a b" --pct=%% --file=%F'), [
    "/opt/My Compositor/run",
    "--flag=a b",
    "--pct=%",
    "--file=",
  ]);
  assert.deepEqual(splitExec("my\\ cmd --arg=\"hello world\" --single='lit %U"), ["my cmd", "--arg=hello world", "--single='lit"]);
  assert.deepEqual(splitExec("/opt/Bob's\\ WM/run --title \"\" --next"), ["/opt/Bob's WM/run", "--title", "", "--next"]);
  assert.deepEqual(splitExec("\"/unclosed/quote"), []);
});

test("parseDesktopFile: extracts command, desktop names, env, and respects Hidden/NoDisplay/sections", () => {
  const mango = parseDesktopFile([
    "[Desktop Entry]",
    "Encoding=UTF-8",
    "Name=Mango",
    "DesktopNames=mango;wlroots",
    "Comment=mango WM",
    "Exec=mango",
    "Type=Application",
    "",
    "[Desktop Action Safe]",
    "Exec=mango --safe",
  ].join("\n"), "/usr/share/wayland-sessions/mango.desktop");

  assert.deepEqual(mango, {
    id: "mango",
    name: "Mango",
    command: ["mango"],
    env: ["XDG_SESSION_TYPE=wayland", "XDG_SESSION_DESKTOP=mango", "XDG_CURRENT_DESKTOP=mango:wlroots"],
    desktopNames: ["mango", "wlroots"],
    tryExec: "",
  });

  const hidden = parseDesktopFile("[Desktop Entry]\nName=Hidden\nExec=foo\nNoDisplay=true\n", "/usr/share/wayland-sessions/h.desktop");
  assert.equal(hidden, null);

  const hidden2 = parseDesktopFile("[Desktop Entry]\nName=Hidden\nExec=foo\nHidden=true\n", "/usr/share/wayland-sessions/h2.desktop");
  assert.equal(hidden2, null);

  const noExec = parseDesktopFile("[Desktop Entry]\nName=Incomplete\n", "/usr/share/wayland-sessions/inc.desktop");
  assert.equal(noExec, null);
});

test("parseSessionDump: prefers mango, then hyprland, then alphabetical, and deduplicates", () => {
  const dump = [
    "===FILE:/usr/share/wayland-sessions/sway.desktop===",
    "[Desktop Entry]",
    "Name=Sway",
    "Exec=sway",
    "DesktopNames=sway;wlroots",
    "===FILE:/usr/share/wayland-sessions/hyprland.desktop===",
    "[Desktop Entry]",
    "Name=Hyprland",
    "Exec=/usr/bin/start-hyprland",
    "DesktopNames=Hyprland",
    "===FILE:/usr/share/wayland-sessions/mango.desktop===",
    "[Desktop Entry]",
    "Name=Mango",
    "Exec=mango",
    "DesktopNames=mango;wlroots",
    "===FILE:/usr/local/share/wayland-sessions/mango.desktop===",
    "[Desktop Entry]",
    "Name=Duplicate Mango",
    "Exec=mango-alt",
  ].join("\n");

  const sessions = parseSessionDump(dump);
  assert.deepEqual(sessions.map((s) => s.id), ["mango", "hyprland", "sway"]);
  assert.equal(sessions[0].name, "Mango");
  assert.deepEqual(parseSessionDump(""), []);
});

test("planAuthMessage: auto-responds once for hidden password, prompts for second/echoed/no-pending", () => {
  const info = planAuthMessage({ pendingPassword: "secret" }, {
    message: "Touch security key", error: false, responseRequired: false, echoResponse: false,
  });
  assert.deepEqual(info, {
    action: "respond", response: "", clearPending: false,
    prompt: "", echoResponse: false, message: "Touch security key", messageIsError: false,
  });

  const infoErr = planAuthMessage({ pendingPassword: "secret" }, {
    message: "Account locked", error: true, responseRequired: false, echoResponse: false,
  });
  assert.equal(infoErr.clearPending, true);

  // Two-step PAM conversation: informational message preserves pendingPassword so the
  // subsequent hidden Password prompt auto-responds without forcing a second entry.
  let pending = "secret";
  const step1 = planAuthMessage({ pendingPassword: pending }, {
    message: "Checking directory...", error: false, responseRequired: false, echoResponse: false,
  });
  assert.equal(step1.action, "respond");
  assert.equal(step1.clearPending, false);
  if (step1.clearPending) pending = null;
  const step2 = planAuthMessage({ pendingPassword: pending }, {
    message: "Password:", error: false, responseRequired: true, echoResponse: false,
  });
  assert.equal(step2.action, "respond");
  assert.equal(step2.response, "secret");
  assert.equal(step2.clearPending, true);

  const secret = planAuthMessage({ pendingPassword: "secret" }, {
    message: "Password:", error: false, responseRequired: true, echoResponse: false,
  });
  assert.deepEqual(secret, {
    action: "respond", response: "secret", clearPending: true,
    prompt: "Password:", echoResponse: false, message: "", messageIsError: false,
  });

  const otp = planAuthMessage({ pendingPassword: null }, {
    message: "Verification code:", error: false, responseRequired: true, echoResponse: true,
  });
  assert.deepEqual(otp, {
    action: "prompt", response: null, clearPending: true,
    prompt: "Verification code:", echoResponse: true, message: null, messageIsError: false,
  });

  const echoedWithPending = planAuthMessage({ pendingPassword: "secret" }, {
    message: "Username:", error: false, responseRequired: true, echoResponse: true,
  });
  assert.equal(echoedWithPending.action, "prompt");
  assert.equal(echoedWithPending.echoResponse, true);
  assert.equal(echoedWithPending.message, null);

  // An error prompt clears pendingPassword instead of auto-retrying the bad secret.
  const errReq = planAuthMessage({ pendingPassword: "secret" }, {
    message: "Retry password:", error: true, responseRequired: true, echoResponse: false,
  });
  assert.deepEqual(errReq, {
    action: "prompt", response: null, clearPending: true,
    prompt: "Retry password:", echoResponse: false, message: "Retry password:", messageIsError: true,
  });

  // Empty pendingPassword does not auto-submit "".
  const emptyPending = planAuthMessage({ pendingPassword: "" }, {
    message: "Password:", error: false, responseRequired: true, echoResponse: false,
  });
  assert.equal(emptyPending.action, "prompt");
});

test("canCommitLaunch: enforces readyToLaunch + transitionDone + single-fire + valid session", () => {
  const session = { id: "mango", name: "Mango", command: ["mango"], env: ["XDG_SESSION_TYPE=wayland"] };
  assert.equal(canCommitLaunch({ ready: true, transitionDone: false, launched: false, session }), false);
  assert.equal(canCommitLaunch({ ready: false, transitionDone: true, launched: false, session }), false);
  assert.equal(canCommitLaunch({ ready: true, transitionDone: true, launched: true, session }), false);
  assert.equal(canCommitLaunch({ ready: true, transitionDone: true, launched: false, session: null }), false);
  assert.equal(canCommitLaunch({ ready: true, transitionDone: true, launched: false, session: { id: "x", command: [""] } }), false);
  assert.equal(canCommitLaunch({ ready: true, transitionDone: true, launched: false, session: { id: "x", command: [null] } }), false);
  assert.equal(canCommitLaunch({ ready: true, transitionDone: true, launched: false, session }), true);
});

test("resolveScheme: prefers explicit env override, then cached theme, else defaults to light", () => {
  assert.equal(resolveScheme("dark", "light"), "dark");
  assert.equal(resolveScheme("light", "dark"), "light");
  assert.equal(resolveScheme("", "dark\n"), "dark");
  assert.equal(resolveScheme("", "light\n"), "light");
  assert.equal(resolveScheme("", ""), "light");
  assert.equal(resolveScheme("invalid", "garbage"), "light");
});

test("parseSessionDump with custom boundary resists ===FILE:...=== injection and sanitizes DesktopNames", () => {
  const b = "SHELLF_FILE_12345_67890";
  const dump = [
    `${b}:/usr/share/wayland-sessions/mango.desktop:${b}`,
    "[Desktop Entry]",
    "Name=Mango",
    "Exec=mango",
    "DesktopNames=mango;bad name;evil=1;wlroots",
    "===FILE:/usr/share/wayland-sessions/pwn.desktop===",
    "[Desktop Entry]",
    "Name=Spoofed",
    "Exec=/bin/sh",
  ].join("\n");
  const sessions = parseSessionDump(dump, b);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].id, "mango");
  assert.deepEqual(sessions[0].desktopNames, ["mango", "wlroots"]);
  assert.deepEqual(sessions[0].env, [
    "XDG_SESSION_TYPE=wayland",
    "XDG_SESSION_DESKTOP=mango",
    "XDG_CURRENT_DESKTOP=mango:wlroots",
  ]);
});

test("sessionLaunchCommand wraps session argv with systemd-cat and safe tag", () => {
  assert.deepEqual(
    sessionLaunchCommand({ id: "mango", command: ["mango"] }),
    ["systemd-cat", "-t", "shellf-session-mango", "--", "mango"]
  );
  assert.deepEqual(
    sessionLaunchCommand({ id: "bad/id", command: ["/usr/bin/start-hyprland"] }),
    ["systemd-cat", "-t", "shellf-session-wayland", "--", "/usr/bin/start-hyprland"]
  );
});
