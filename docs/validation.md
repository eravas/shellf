# Validation

Three tiers. Each stage lists its checks under the tier that can run them. Anything a tier
can't judge is passed down explicitly, never assumed.

## Tier A: automatic (headless Sway; Codex cloud or this machine)
Run: `tests/static.sh` (static checks and node tests), then `tests/headless/run.sh [out-dir]`
(`QUICK=1` skips the minute-boundary wait, about a minute).

Harness (`run.sh`): `env -u HYPRLAND_INSTANCE_SIGNATURE -u WAYLAND_DISPLAY -u SWAYSOCK
dbus-run-session -- env WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 timeout 240 sway`.
The sway config `exec`s `tests/headless/driver.mjs`, so the driver and every `qs` it
starts inherit the nested `WAYLAND_DISPLAY`. Unsetting `HYPRLAND_INSTANCE_SIGNATURE` is
required: when run from a Hyprland session it is inherited. This tier never touches the
live session's buses or compositor. Screenshots come from `grim -t ppm -o HEADLESS-1`.

**Outcomes are distinct; nothing ends by timeout in a passing run.** The driver reads each
instance's contracts with `qs ipc --pid <pid> call shellf dump`, decides pass/fail itself,
and ends the instance with `qs ipc … call shellf quit` (`Qt.quit()`, which works once
startup has finished). The instance must then exit 0 within 5 s, or that is a failure.
Every wait in the driver is bounded. Exit codes: `0` pass, `1` a check failed, `2` harness
error, `124` hang (the outer `timeout`). `qs` itself exits 255 if the config fails to load.
Artifacts (per-instance logs, screenshots, `results.json`) go to the out-dir.

Always:
- `qmllint` on all QML. Reported, not failing; any warning beyond these 6 needs a look.
  The 6 accepted ones (Stage 1) are linter limitations, all checked at runtime:
  - `NetworkModel.qml` `values` not found on `UntypedObjectModel`: the core types file
    does declare `values`. The linter doesn't resolve that type across modules.
  - `Compositor.qml` `value` not found on `QObject`: `LazyLoader.item` is typed `QObject`
    by design; the loaded adapter has `value`.
  - `HyprlandAdapter.qml` ×3 unqualified `Hyprland`: the singleton reaches us through the
    module's qmldir re-export (`import Quickshell.Hyprland._Ipc`), which the linter
    doesn't follow. It works on live Hyprland.
  - `Bar.qml` `PanelWindow` not creatable: the types file registers only the abstract
    `Quickshell._Window/PanelWindow`, and Quickshell supplies the Wayland or X11
    implementation at runtime.
  The other 18 of the original 24 were fixed: unqualified outer IDs fixed by
  `pragma ComponentBehavior: Bound`, and `QList` `.length`/`.some` replaced by
  `Array.from(...)`.
- **Layer check:** `presentation/` imports none of `Quickshell.Services`,
  `Quickshell.Networking`, `Quickshell.Hyprland`, `Quickshell.WindowManager`, and nothing
  from `model/` (any `import` whose path contains `model/`) (grep, fail on hit).
- **Pure modules:** no `.mjs` file contains `Qt.`, a QML `import`, or object spread
  (Qt 6.12's QML engine rejects `{ ...x }`; node doesn't) (grep, fail on hit).
- **No rest animation:** grep for `repeat: true` and `loops: Animation.Infinite`. Each hit
  needs a `rest-ok:` justification comment on the same line.
- `node --test tests/model`: `normalize.mjs`, covering UPower `percentage` 0–1 → 0–100,
  `timeToEmpty`/`timeToFull` nulled unless discharging/charging (including the bogus
  value seen while full on AC), and Wi-Fi signal scaling and workspace index rules.
- `node --test tests/contract`: every `derive()` against table-driven *normalized* inputs,
  covering each of `loading`, `absent`, `unavailable`, `error` and edge values (0 %,
  warn/critical thresholds). Connectivity covers each NM connectivity value (`Full`,
  `Limited`, `Portal`, `None`, `Unknown`). Workspace covers two outputs with different
  active slots, and the same slot active on two outputs (MangoWC).
- `tests/scripts/promote-rollback.sh` (run by `static.sh`): `promote` and `rollback` in a
  throwaway repo with stub test scripts. Covers fast-forward, already-current, failing
  static checks, failing headless suite (artifacts kept), live moved during tests, dirty
  live worktree, non-fast-forward, a missing worktree or `live` branch, another repo's
  worktree, and rollback down the stack, refusing past the first promotion (to a commit
  with no `shell.qml`) and once the stack is empty. It runs from a cwd outside the repo:
  that caught `--git-common-dir` printing a relative `.git`, which made both scripts
  refuse when not run from `~/src/shellf` (fixed with `--path-format=absolute`).
- `tests/scripts/cutover-uncutover.sh` (run by `static.sh`): the real `cutover` and
  `uncutover` in a throwaway HOME with fixture configs; `hyprctl`, `systemctl`, `qs` and
  `illuminated` are stubs, and "Illuminated" is a perl process with the exact command
  line. With and without `hypridle.conf`: backup set and checksums, `AFTER`, restore,
  files edited after the cutover kept in `changed-since/`, unit/mako/Illuminated state.
  The old `cutover` (no `hypridle.conf`) fails it.
- `node --test tests/config`: `parse.mjs` on valid JSON, a comment (rejected), empty text,
  a non-object, and an invalid value next to valid ones (only that key falls back).
- The shell starts and loads its config with no warnings or errors in the log (allow-list:
  the Qt ABI warning, the portal app-ID warning, and `shellf config:` lines during config
  tests).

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
  `HEADLESS-1` and workspace 2 on `HEADLESS-2`: each bar's contract shows its own slot.
  `outputFocused` is `null` (ext-workspace has no focus; it is tested on Hyprland, Tier B).
  `swaymsg output HEADLESS-2 unplug` removes that bar.
- **Config live reload:** with `qs` running, write invalid JSON (and separately a
  `// comment`) to the config: the `config` contract goes to `error` with the parse
  message, and the previous edge and thickness stay in force. Restore valid JSON: `error`
  clears. Write valid JSON with `bar.edge: "top"`, by temp-file-and-rename as editors do:
  only `edge` falls back to `left`, and the watch survives the rename. A missing config file
  gives `absent` and defaults. Creating the file while running is picked up, both when the
  directory exists and when only its parent does (the `~/.config` case).
- **Clock:** the contract changes exactly once across a minute boundary, **0–0.5 s after**
  `:00`, never before. Last run: +55 ms.
- **Battery:** UPower is on the *system* bus, so `dbus-run-session` doesn't hide it. The
  harness sees the host's battery (on Codex's cloud, probably none, which gives `absent`
  or `unavailable`). Check "a non-blank state". The `unavailable` and `error` paths are
  covered by the `derive()` tests.
- **Connectivity:** whatever the host NM reports. The real check is "a non-blank state".
  The `unavailable` path is covered by `derive()` tests.
- **Deadline:** an adapter forced to `"hyprland"` under Sway (with `serviceReadyMs: 1500`)
  goes `loading` → `error`, with the deadline text in `detail.error`.
- **Not testable under Sway:** `auto` with no supported compositor → `unavailable`, since
  Sway always offers ext-workspace. That path is covered by the `derive()` tests only.

Stage 2 specifics (tray; the harness's private session bus, `tests/headless/sni-item.py`):
- An item started **before** the shell registers once the shell's watcher appears; the
  shell's pid owns `org.kde.StatusNotifierWatcher`; item fields come through; the probe
  leaves no error.
- The item's red 24×24 pixmap is drawn inside the bar (pixel count).
- `activate`, `secondaryActivate`, `scroll` and `menu` (over IPC `invoke`, the same
  `contract.invoke()` a click uses) reach the item; an unknown key and a menu without
  coordinates are refused.
- NeedsAttention → level `notice`; a second item appears; an exiting item disappears; no
  items → `empty`.
- No session bus (`DBUS_SESSION_BUS_ADDRESS` bogus) → `error` naming the watcher.
- Allowed in the log: the two popup warnings from opening a menu with no input event (see
  architecture, API notes), and the refusal warnings the test provokes.

Last full run (stage-2x-followups, this machine): 64/64, exit 0.

What this tier **can't** judge: Hyprland behaviour, MangoWC, real battery/NM transitions,
performance, video cost, anything visual beyond "present and in the right place".

## Tier B: manual on the Inspiron under Hyprland (owner, or agent with read-only queries)
Run a test instance with `qs -p <repo>` next to the live bar. Never restart or kill the
live bar. Inspect with `grim -o eDP-1`, then kill the test instance.

Stage 1:
- How to look: `SHELLF_CONFIG=<scratch.json> qs -p <repo> &`, then
  `qs ipc --pid <pid> call shellf dump`, then `qs ipc --pid <pid> call shellf quit`.
- The Hyprland adapter is selected ("socket answered j/version"). The workspace slot follows
  keyboard workspace switching, including right after startup (the null-until-IPC window).
  `outputFocused` is `true` on the focused monitor.
  *Done by the agent once (Stage 1, read-only):* adapter `hyprland`, slot matched
  `hyprctl` (2), `outputFocused: true`, all contracts non-blank; debug strip full height,
  beside the live bar. The switching, startup-window and `usingLua` parts are still open.
  (`usingLua` isn't read in Stage 1; nothing depends on it until workspace actions.)
- A special or named workspace gives `unmapped`.
- Startup: the workspace contract shows `loading` (not blank) until Hyprland's first IPC
  round trip, then `ok`.
- Unplug and replug AC: battery `charging`, `discharging` and `notCharging`, and the
  thresholds by eye at low charge.
- Turn Wi-Fi off and on, and roam: `radioOff`, `offline`, `connecting`, `online`.
- **Connectivity checking:** on this Inspiron NM's check is **on** (`nmcli networking
  connectivity` → `full`; `ConnectivityCheckEnabled` true, Arch's default URI
  `http://ping.archlinux.org/nm-check.txt`), so `limited` and `portal` can be reported. To
  see `portal`, join a captive network; to see `limited`, block that URI upstream. On the
  primary target, check the same two things (`nmcli networking connectivity`, `busctl
  get-property org.freedesktop.NetworkManager /org/freedesktop/NetworkManager
  org.freedesktop.NetworkManager ConnectivityCheckEnabled ConnectivityCheckUri`). If it
  always says `unknown`, checking is off. Then limited/portal detection needs a root-owned
  NM drop-in (`/etc/NetworkManager/conf.d/*.conf`, `[connectivity]` with `uri=`), which
  the owner adds; the agent never changes system config. Until then the contract shows
  `online` with `connectivityChecked: false`.
- Suspend and resume: how long the clock shows a stale minute (expected < 60 s; record it).
- **Time zone while running:** start the test instance, note the clock, then change the
  zone (`timedatectl set-timezone <Zone>`, owner only: it is system config, and change it
  back after). Record whether the label follows: at once, at the next minute, or only
  after a restart. Then check `isoDate` too. If it lags until a restart, the likely cause
  is the JS `Date` keeping its cached offset (see architecture.md, Risks 7), not
  `SystemClock`. Compare `qs ipc ... call shellf dump` with `date`.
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

Stage 2 (after the cutover; docs/cutover.md has the commands):
- `scripts/check-live` after every login: all `ok`.
- **Tray menu by a real click:** right-click a tray icon. The menu opens beside the bar,
  and choosing an entry works. (Over IPC Wayland refuses the popup; see API notes.)
- **Lock without Illuminated:** SUPER+L, lid close and the idle timeout each lock with
  swaylock (all through `loginctl lock-session` → hypridle's `lock_cmd`; after a fresh
  login, so hypridle has read the new `lock_cmd`). While locked, `pgrep -c swaylock` from
  a TTY is 1 (the `pidof` guard: idle and lid can both ask to lock). Unlock with your password.
  Not run by the agent: it would lock the owner's screen.
- **Notifications:** `notify-send test` shows a mako popup.
- **Launcher:** SUPER+R and SUPER+SPACE open fuzzel. SUPER+SHIFT+Q opens the power menu;
  Esc closes it, `lock` locks (don't try reboot/poweroff unless you mean it).
- **Wallpaper:** after login, hyprpaper shows `~/wallpapers/wallpaper_forest_1.jpg`.
- **Readability:** the debug bar is legible from your normal seat.
- `UseQApplication` memory cost: measured on the Inspiron, +2.2 MB RSS (architecture,
  API notes). Tier C judges it.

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

## Dogfooding: the live shell
The daily shell runs from a git worktree at `~/.local/share/shellf-live` on branch `live`,
never from `~/src/shellf`.

**Why a separate worktree:** Quickshell reloads a running shell whenever any QML file it
loaded changes (`Quickshell.watchFiles`, default true; 0.3.2). There is no debounce: each
changed file triggers a reload at once. If the daily shell ran from `~/src/shellf`, every
save of a half-finished file, every `git switch` to a stage branch and every
`git stash` would go straight into the bar on screen. A failed reload keeps the old
generation running, but a reload that *loads* with wrong behaviour replaces it. The
worktree has its own files, and they change only when `live` moves. Agents edit
`~/src/shellf` only. The same reload is what makes promotion work without a restart:
fast-forwarding `live` rewrites the worktree's files, and the running shell reloads
itself (checked under headless Sway: one "Reloading configuration…", then the new code
answered IPC).

**First-time setup (owner):**
```sh
cd ~/src/shellf
git worktree add -b live ~/.local/share/shellf-live b34fe24   # bootstrap commit, no shell yet
scripts/promote             # tests main, fast-forwards live (rollback never returns to b34fe24)
cp dist/shellf.service ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now shellf.service
```
*Done in Stage 2 by the agent, under an explicit exception:* the `live` branch and worktree
(at `b34fe24`, then promoted), and the unit copied in. Switching from the old bar is
`scripts/cutover` (undo: `scripts/uncutover`); see docs/cutover.md.

**`scripts/promote` (owner runs it):** resolves `main` to one commit, checks it out into a
throwaway worktree, and runs `tests/static.sh` and `tests/headless/run.sh` there (not in
`~/src/shellf`, which may be dirty). Only if both pass does it run `git merge --ff-only`
inside the live worktree. It refuses (exit 2) when the move isn't a fast-forward, when
the live worktree has changes to tracked files, or when `live` moved during the tests.
Test failure is exit 1, and the headless artifacts are kept. Each promotion is
appended to `~/.local/share/shellf-live/.promote.log` (git-ignored, never committed).

**`scripts/rollback` (owner runs it):** reads the log as a stack (promote pushes, rollback
pops) and moves `live` back to where it was before the newest promotion that hasn't been
undone yet, with `git reset --keep`. Repeated rollbacks walk further back. It refuses if
`live` isn't where the log says (someone moved it by hand), if the worktree has
changes, or if the target has no `shell.qml`. It runs no tests, because the target
passed them when it was promoted.

**Crash restarts: systemd user unit (recommended) over an `exec-once` wrapper.**
`dist/shellf.service` is a template; the owner installs it.
- Restart with a rate limit is built in (`Restart=on-failure`, 5 starts / 60 s). A wrapper
  loop would have to rebuild that and still get it right for a crash loop at login.
- Logs land in the journal with no extra plumbing (`journalctl --user -u shellf -f`),
  next to the compositor's and portals' logs. A wrapper would need `systemd-cat`.
- `systemctl --user stop|start|status shellf` works without touching the compositor's
  config. The same unit works under MangoWC.
- A deliberate exit (IPC `quit`, code 0) stays stopped; crashes and load failures (255)
  restart.
- It depends on `graphical-session.target` being active with the session environment
  imported. On this machine `start-hyprland` does both (read-only check over the user
  bus: target `active`; `WAYLAND_DISPLAY`, `HYPRLAND_INSTANCE_SIGNATURE`,
  `XDG_CURRENT_DESKTOP` present). If Hyprland is restarted within the same user
  manager, a stale signature is handled by the adapter probe (it falls back).
- Cost: one more file to install, and the shell no longer dies with the compositor by
  itself; `PartOf=` handles that only if the target stops with the session.

Unverified (owner checks after install):
- Whether `graphical-session.target` stops when Hyprland exits. If not, the unit
  restart-loops against a dead display until the rate limit stops it; harmless, but
  check the journal on the first logout.
- `qs -n`'s exit code when a duplicate is already running. If it's non-zero, a manual
  second start burns restarts until the rate limit; harmless.
- The rate limit itself (`kill -SEGV` the live `qs` six times within a minute; expect
  five restarts, then `failed`).

