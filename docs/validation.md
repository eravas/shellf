# Validation

Three tiers. Each stage lists its checks under the tier that can run them. Anything a tier
can't judge is passed down explicitly, never assumed.

## Tier A: automatic (headless Sway; Codex cloud or this machine)
Harness: `WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 sway -c <cfg>` inside
`dbus-run-session`, with `qs -p <repo>` pointed at the nested `WAYLAND_DISPLAY`. Screenshots
come from `grim -o HEADLESS-1`. This tier never touches the live session's buses or
compositor.

Always:
- `qmllint` on all QML (expect Quickshell types to be partly unknown to the linter; track
  new warnings, not zero).
- **Layer check:** `presentation/` imports none of `Quickshell.Services`,
  `Quickshell.Networking`, `Quickshell.Hyprland`, `Quickshell.WindowManager` (grep, fail on hit).
- **No rest animation:** grep for `running: true` Timers with `repeat: true`, and for
  `Animation`s with `loops: Animation.Infinite`. Each hit needs a justification comment.
- `node --test tests/contract`: every `derive()` against table-driven inputs, including
  `loading`, `unavailable`, `error`, edge values (0 %, warn/critical thresholds,
  UPower `percentage` 0–1 scaling, a nonsense `timeToEmpty` while full).
- The shell starts and loads its config with no QML errors in the log.

Stage 1 specifics:
- **Bar geometry:** `edge: "left"` and `"right"` each give a full-height strip of
  `thickness` px on that edge (screenshot plus pixel check). An invalid edge falls back to
  `left`, and the config contract shows `error`.
- **Workspace:** the ext-workspace adapter is chosen under Sway. `swaymsg workspace 3`
  changes the contract's `slot` to 3. A named workspace gives `unmapped`.
  `activate(slot)` works (Sway allows activation).
- **Clock:** the contract changes exactly once across a minute boundary. Log timestamps
  must be within 1 s of `:00`, and there are no other updates in between.
- **Battery:** UPower is on the *system* bus, so `dbus-run-session` doesn't hide it. The
  harness sees the host's battery (on Codex's cloud, probably none, which gives `absent`
  or `unavailable`). Check "a non-blank state". The `unavailable` and `error` paths are
  covered by the `derive()` tests.
- **Connectivity:** whatever the host NM reports. The real check is "a non-blank state".
  The `unavailable` path is covered by `derive()` tests.
- **Deadline:** an adapter forced to `"hyprland"` under Sway reaches `unavailable` within
  `serviceReadyMs`.

What this tier **can't** judge: Hyprland behaviour, MangoWC, real battery/NM transitions,
performance, video cost, anything visual beyond "present and in the right place".

## Tier B: manual on the Inspiron under Hyprland (owner, or agent with read-only queries)
Run a test instance with `qs -p <repo>` next to the live bar. Never restart or kill the
live bar. Inspect with `grim -o eDP-1`, then kill the test instance.

Stage 1:
- The Hyprland adapter is selected and `usingLua` is true. The workspace slot follows
  keyboard workspace switching, including right after startup (the null-until-IPC window).
- A special or named workspace gives `unmapped`.
- **Hyprland Lua dispatcher syntax:** the owner runs a candidate `dispatch` string once
  and records the result in architecture "API notes". Workspace actions stay disabled
  until this is done.
- Unplug and replug AC: battery `charging`, `discharging` and `notCharging`, and the
  thresholds by eye at low charge.
- Turn Wi-Fi off and on, and roam: `radioOff`, `offline`, `connecting`, `online`.
- Suspend and resume: how long the clock shows a stale minute (expected < 60 s; record it).
- With the bar's exclusive zone, tiled windows don't overlap it on either edge.
- Cold start from the HDD: note the time to first content, but don't treat it as a regression.

Later stages (listed now so they aren't forgotten):
- Notifications, tray and polkit ownership: needs the owner to swap shells for a session.
- Lock: `WlSessionLock` on Hyprland. Video on the lock surface. **What happens if `qs` is
  killed while locked.**
- Video on a Background layer under Hyprland, with CPU/GPU use during and after playback
  (it must drop back to idle).
- MangoWC: install, run the same Stage 1 checklist with the ext-workspace adapter, and
  check multi-tag view.

## Tier C: primary target only (Intel iGPU, 1440p/60)
- Every performance judgement: idle CPU/GPU use (the target is effectively zero at rest),
  memory, frame pacing during transitions, video clip cost, startup time.
- Visual judgements at real scale and DPI: bar thickness, legibility, glanceability.
- Whether the battery component should show at all (if the main machine has no battery,
  `absent` must collapse cleanly).
