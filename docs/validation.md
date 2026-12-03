# Validation

Three tiers. Each stage lists its checks under the tier that can run them. Anything a tier
can't judge is passed down explicitly, never assumed.

## Tier A: automatic (headless Sway; Codex cloud or this machine)
Harness: `env -u HYPRLAND_INSTANCE_SIGNATURE -u WAYLAND_DISPLAY -u SWAYSOCK
dbus-run-session -- env WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 sway -c <cfg>`.
The sway config starts `timeout N qs -p <repo>` with `exec`, so `qs` inherits the nested
`WAYLAND_DISPLAY`. `qs` is ended by `timeout` or kill; `Qt.quit()` does nothing in
Quickshell. Screenshots come from `grim -o HEADLESS-1`. Unsetting
`HYPRLAND_INSTANCE_SIGNATURE` is required: when run from a Hyprland session it is
inherited. This tier never touches the live session's buses or compositor.

Always:
- `qmllint` on all QML (expect Quickshell types to be partly unknown to the linter; track
  new warnings, not zero).
- **Layer check:** `presentation/` imports none of `Quickshell.Services`,
  `Quickshell.Networking`, `Quickshell.Hyprland`, `Quickshell.WindowManager`, and nothing
  from `model/` (any `import` whose path contains `model/`) (grep, fail on hit).
- **Pure modules:** no `.mjs` file contains `Qt.` or a QML `import` (grep, fail on hit).
- **No rest animation:** grep for `running: true` Timers with `repeat: true`, and for
  `Animation`s with `loops: Animation.Infinite`. Each hit needs a justification comment.
- `node --test tests/model`: `normalize.mjs`, covering UPower `percentage` 0–1 → 0–100,
  `timeToEmpty`/`timeToFull` nulled unless discharging/charging (including the bogus
  value seen while full on AC), and Wi-Fi signal scaling and workspace index rules.
- `node --test tests/contract`: every `derive()` against table-driven *normalized* inputs,
  covering each of `loading`, `absent`, `unavailable`, `error` and edge values (0 %,
  warn/critical thresholds). Connectivity covers each NM connectivity value (`Full`,
  `Limited`, `Portal`, `None`, `Unknown`). Workspace covers two outputs with different
  active slots, and the same slot active on two outputs (MangoWC).
- `node --test tests/config`: `parse.mjs` on valid JSON, a comment (rejected), empty text,
  a non-object, and an invalid value next to valid ones (only that key falls back).
- The shell starts and loads its config with no QML errors in the log.

Stage 1 specifics:
- **Bar geometry:** `edge: "left"` and `"right"` each give a full-height strip of
  `thickness` px on that edge (screenshot plus pixel check). An invalid edge falls back to
  `left`, and the config contract shows `error`.
- **Adapter selection under Sway:** every Sway run logs `ext-workspace` as the chosen
  adapter. Run it twice: with `HYPRLAND_INSTANCE_SIGNATURE` unset, and with it set to a
  stale value (`deadbeef`). Both must pick `ext-workspace`, the second without waiting
  for the deadline (the socket fails at once).
- **Workspace:** `swaymsg workspace 3` changes the contract's `slot` to 3. A named
  workspace gives `unmapped`. The contract has no actions (Stage 1 is read-only).
- **Two outputs:** `swaymsg create_output` adds `HEADLESS-2`. Put workspace 1 on
  `HEADLESS-1` and workspace 2 on `HEADLESS-2`: each bar's contract shows its own slot,
  and `outputFocused` follows `swaymsg focus output`.
- **Config live reload:** with `qs` running, write invalid JSON (and separately a
  `// comment`) to the config: the `config` contract goes to `error` with the parse
  message, and the previous edge and thickness stay in force. Restore valid JSON: `error`
  clears. Write valid JSON with `bar.edge: "top"`: only `edge` falls back to `left`.
- **Clock:** the contract changes exactly once across a minute boundary. Log timestamps
  must be within 1 s of `:00`, and there are no other updates in between.
- **Battery:** UPower is on the *system* bus, so `dbus-run-session` doesn't hide it. The
  harness sees the host's battery (on Codex's cloud, probably none, which gives `absent`
  or `unavailable`). Check "a non-blank state". The `unavailable` and `error` paths are
  covered by the `derive()` tests.
- **Connectivity:** whatever the host NM reports. The real check is "a non-blank state".
  The `unavailable` path is covered by `derive()` tests.
- **Deadline:** an adapter forced to `"hyprland"` under Sway goes `loading` → `error`
  within `serviceReadyMs`, with the deadline text in `detail.error`. Under `auto` with no
  supported compositor, the result is `unavailable`.

What this tier **can't** judge: Hyprland behaviour, MangoWC, real battery/NM transitions,
performance, video cost, anything visual beyond "present and in the right place".

## Tier B: manual on the Inspiron under Hyprland (owner, or agent with read-only queries)
Run a test instance with `qs -p <repo>` next to the live bar. Never restart or kill the
live bar. Inspect with `grim -o eDP-1`, then kill the test instance.

Stage 1:
- The Hyprland adapter is selected and `usingLua` is true. The workspace slot follows
  keyboard workspace switching, including right after startup (the null-until-IPC window).
- A special or named workspace gives `unmapped`.
- Startup: the workspace contract shows `loading` (not blank) until Hyprland's first IPC
  round trip, then `ok`.
- Unplug and replug AC: battery `charging`, `discharging` and `notCharging`, and the
  thresholds by eye at low charge.
- Turn Wi-Fi off and on, and roam: `radioOff`, `offline`, `connecting`, `online`.
- Suspend and resume: how long the clock shows a stale minute (expected < 60 s; record it).
- With the bar's exclusive zone, tiled windows don't overlap it on either edge.
- Cold start from the HDD: note the time to first content, but don't treat it as a regression.
- **Multi-monitor** (owner, needs an external display): one bar per monitor; each bar's
  slot follows the workspace on *its* monitor; moving a workspace between monitors updates
  both bars; hot-plugging adds and removes a bar. This also confirms that Hyprland
  monitor names match `ShellScreen.name`.
- **Mirror** (owner edits the Lua config; the agent never touches `~/.config/hypr`): add
  `mirror = "eDP-1"` to the external monitor's `hl.monitor({...})`. Expect no bar on the
  mirror as its own screen (it shows eDP-1's bar), `Quickshell.screens` to list only
  eDP-1, and the mirror's workspaces moved to eDP-1. Remove `mirror`: the second bar
  comes back. Record the result in architecture "API notes".

Video feasibility (open question; not tied to a stage; scratch QML, never the live bar):
- Video on a **Background-layer** window under Hyprland: it plays, it sits behind windows,
  and the bar's exclusive zone is unaffected.
- Video on a **lock surface** under Hyprland (`WlSessionLock`): it plays, and unlocking
  works. Run this with a timer-based auto-unlock *and* a known way back (TTY or the
  current locker) before trying it.
- **Decode cost on this Inspiron:** CPU% of the `qs` process (`top -p`) and GPU load
  (`intel_gpu_top`, if installed; otherwise say so), for a 1366×768 and a 2560×1440 test
  clip, during playback and for 30 s after it stops. After playback it must fall back to
  idle. These numbers rank as second-class. They flag problems but don't set the budget.

Later stages (listed now so they aren't forgotten):
- Hyprland Lua dispatcher syntax: the owner runs a candidate `dispatch` string once and
  records the result in architecture "API notes". This comes before any workspace action.
- Notifications, tray and polkit ownership: needs the owner to swap shells for a session.
- Lock: **what happens if `qs` is killed while locked** on Hyprland.
- MangoWC: install, run the same Stage 1 checklist with the ext-workspace adapter, and
  check multi-tag view. With two monitors, the same tag active on both shows on both bars.

## Tier C: primary target only (Intel iGPU, 1440p/60)
- Every performance judgement: idle CPU/GPU use (the target is effectively zero at rest),
  memory, frame pacing during transitions, video clip cost, startup time.
- Visual judgements at real scale and DPI: bar thickness, legibility, glanceability.
- Whether the battery component should show at all (if the main machine has no battery,
  `absent` must collapse cleanly).
