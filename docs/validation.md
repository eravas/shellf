# Validation

Three tiers. Each stage lists its checks under the tier that can run them. Anything a tier
can't judge is passed down explicitly, never assumed.

**Every stage:** a stage that adds a program call, a D-Bus service or a QML import updates
`dist/arch/PKGBUILD` (or `dist/arch/session/PKGBUILD`) in the same commit, by the policy in
docs/install.md. `tests/scripts/deps.sh` (run by `tests/static.sh`) enforces it.

**Test-only tools** (in no package list; install them to run the tests): `nodejs` (node
tests, the headless driver, `scripts/gen-*.mjs`), `sway` and `grim` (the headless tier),
`wtype` (keyboard input there), `python-gobject` (`tests/headless/*.py`), `stow` and
`shellcheck` (install.sh's sandbox test and the lint; skipped when absent), `makepkg`
(pacman; the package test).

## Tier A: automatic (headless Sway; Codex cloud or this machine)
Run: `tests/static.sh` (static checks and node tests), then `tests/headless/run.sh [out-dir]`
(`QUICK=1` skips the minute-boundary wait, about a minute, and the motion-policy section, about
six; `ONLY=a,b` runs those sections only).

Harness (`run.sh`): `env -u HYPRLAND_INSTANCE_SIGNATURE -u WAYLAND_DISPLAY -u SWAYSOCK -u DISPLAY
dbus-run-session -- env WLR_BACKENDS=headless WLR_LIBINPUT_NO_DEVICES=1 XDG_SESSION_TYPE=wayland
XDG_CURRENT_DESKTOP=sway timeout 2400 sway`. `HEADLESS_TIMEOUT` (seconds) sets the limit: 420
until Stage 10b, 1200 until Stage 10e. The full suite took **1266 s** on the Inspiron
(2026-12-04, nothing else running) and overran 1200 s twice, so the default is 2400. With
brut's sections (Stage 10e) it takes **1712 s** (2026-12-05), still within 2400. Each
section's time is logged as it ends (`time <section>: N s`), listed at the end
(`timings.json`), and printed by `run.sh` on a hang.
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
- `qmllint` on all QML. Reported, not failing; any warning beyond these 36 needs a look.
  The 36 accepted ones are linter limitations, all checked at runtime (6 from Stage 1, then
  more of the same kinds in Stages 3a–5, listed after these):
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
  - Stage 3a: `Compositor.qml` `activate` not found on `QObject` (as `value` above);
    `DebugPopover.qml` `PanelWindow` not creatable (as `Bar.qml`); and its `margins.top` and
    `screen.height`: the core types file declares both `Margins.top` and
    `QuickshellScreenInfo.height`, but the `_Window` module re-declares the two types as
    opaque, so the linter can't see their fields. Both work (the popover sits at its slot's
    height in the screenshots).
  - Stage 3b: `UntypedObjectModel.values` in `NetworkModel.qml` (two more) and
    `BatteryModel.qml` (`UPower.devices`); `LayoutModel.qml` "Failed to import
    Quickshell.Hyprland" (2 lines; the same re-export as `HyprlandAdapter.qml`, which
    loads at runtime); `BluetoothModel.qml` `BluetoothAdapter` type of `defaultAdapter`
    unresolved (the type is in the module's types file; read live). Hyprland switching: 2 more
    unqualified `Hyprland` in `HyprlandAdapter.qml` (`dispatch`, `usingLua`), as above.
  - Stage 4: `PlainPopover.qml` `PanelWindow` not creatable, `margins.top/left/right` and
    `screen.height` (as DebugPopover); `Bar.qml` `hiddenBySkin` and `TrayPlain.qml`
    `visible` on `QObject` (`Loader.item` is typed `QObject`).
  - Stage 5 (11, all the kinds above): `PanelWindow` not creatable in `Bar.qml` (the
    outside-click surface), `PolkitDebug.qml`, `PolkitPlain.qml`, `NotificationsDebug.qml`,
    `NotificationsPlain.qml`; `margins.top` (NotificationsDebug), `margins.top/left/right`
    (NotificationsPlain); `screen.height` in the popovers' new height cap (one each). The
    two new models lint clean.
  - Stage 10a (43 → 39): the popovers' ten (`PanelWindow`, `margins.*`, `screen.height` in
    DebugPopover and PlainPopover) become five in `common/PopoverBehavior.qml`, the same
    kinds; `Bar.qml` gains `screen.width` (the right bar's x for the anchor rect; same
    opaque `QuickshellScreenInfo` as `height`). The count had drifted to 43 on main since
    the list above was written; the kinds are unchanged.
  - Stage 10b (39 → 40): `BackgroundHost.qml` `PanelWindow` not creatable (as Bar.qml).
    Bar.qml's `hiddenBySkin` on `QObject` is gone (the region reads `hidden`); its
    `screen.width` stays. shell.qml's ids are `activeSkin`, `hooks`, `barPresentation`, not
    the property names they're passed as (qmllint's id-shadows-member).
  - Stage 10c (40 → 47), one cause: qmllint doesn't know `FrameMeter` is a singleton
    (Quickshell reads its `pragma Singleton` without a qmldir; a qmldir in `common/` would
    have to list every type there). So: "not declared as singleton in qmldir" once, and
    "member not found on type FrameMeter" for each use (FrameProbe 2, shell.qml 4). The
    level, popover and in-bar changes add none.
  - Stage 10d (47 → 35): `common/qmldir` declares the types in `common/` and FrameMeter as
    a singleton, and static.sh passes it to qmllint (`-i`), which doesn't read a qmldir for
    a file given by a relative path otherwise: the seven FrameMeter warnings go. The four
    windows' views are Items now, their windows the hosts': the `PanelWindow` and
    `margins.*` warnings of the eight old window files become those of `SecretDialog.qml`,
    `LauncherWindow.qml` (2) and `NotificationPopups.qml`, the same kinds; and
    `NotificationPopups.qml` reads the loader's item by name (`["layout"]`), as `QObject`
    lacks it. Views are `var` in the hosts (they read the view's own properties).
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
- `node --test tests/config`: `parse.mjs` on valid JSON, `//` comments, empty text,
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
- **Clock:** the contract changes exactly once across a minute boundary, never before `:00`,
  and under **1.5 s** after it; over 0.5 s is logged as a `WARN`, not a failure (Stage 10e: the
  live check polls IPC every 100 ms, and a loaded HDD machine once saw 978 ms). The hold logic
  itself is deterministic in `tests/model/clocktick.test.mjs` (fake clock: early tick, late
  timer, suspend, a clock stepping back, DST both ways, a zone with a seconds offset). Last
  run: +215 ms.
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

Stage 3a specifics (controls). Every instance runs with `SHELLF_DRY_RUN=1` (set by the
driver after any per-instance env, so a test can't turn it off), stubs first on `PATH`
(`tests/headless/stubs/`: `wpctl` and `brightnessctl` keep fake state in the instance's
`stub-<tag>/`; `loginctl`/`systemctl` refuse and record; `stubs-handoff/` records launches), and
`PIPEWIRE_REMOTE` pointing nowhere. Nothing reaches the host's audio, backlight, power
profile or session. All actions go through IPC `invoke`, i.e. the same `contract.invoke()`
a click or key uses:
- **Volume** (wpctl fallback, as PipeWire is unreachable): reads 40 % and "Stub Sink";
  step +5 → 45 % (`set-volume … 0.45`); mute and unmute; an unlisted step (+7) refused;
  `openMixer` launches the stub; a failing wpctl → `error` with its stderr and `retry`;
  `retry` recovers.
- **Brightness** (stub): reads 50 %; step −5 → 45 %; repeated steps stop at 1 %, never 0 %.
- **Power profile:** if the host has power-profiles-daemon, `setProfile` is logged as a dry
  run and the profile is unchanged; otherwise `profileState` says absent/error, no actions.
- **Power:** lock runs at once (recorded, dry); reboot → `confirm` with `cancel,confirm`;
  confirm runs it (dry); poweroff + cancel runs nothing; an unanswered logout expires after
  `confirmMs` (1.5 s here); `confirm` with nothing pending is refused; closing the popover
  over IPC cancels a pending poweroff.
- **Workspace switch** (ext-workspace): a test window (a second `qs` with a
  `FloatingWindow`, moved to workspace 2 by pid) keeps workspace 2 alive; `activate 2`
  switches Sway; a slot with no workspace is refused.
- **Keyboard** (`wtype -s 300`, popovers opened by IPC as a key bind would): volume popover
  Return mutes (first button), Up steps +5, Tab then Return presses the next button (focus
  kept across the update), Esc closes. Workspace popover Return switches to 2 and closes.
  Power popover: Tab×4, Return → `poweroff?`; Return there hits **cancel** (focus moved to
  the first button); again, then Tab, Return confirms (dry) and closes. Screenshots:
  `popover-volume.ppm`, `popover-power-confirm.ppm`.
- **Missing tools** (PATH holds only `sh` and `busctl`): brightness `unavailable`
  "brightnessctl is not installed", not live; volume `error` naming wpctl; `openMixer`
  disabled with "pavucontrol is not installed"; no warnings.
- **Guards over the whole run:** no stub ever recorded a power command; no `udevadm
  monitor` is left after the instances quit.
- Allowed in the controls log: the refusals the test provokes, the dry-run lines, and
  "Ignoring unexpected wl_keyboard.leave event" (from wtype's per-run virtual keyboard;
  a bare layer surface logs it too). Every instance may log the PipeWire connect ERROR.

Stage 3b specifics (instance `stage3b`; NM and BlueZ are the host's, so their changing
actions are dry-run and checked unchanged; storage moved to Stage 7's section):
- **Network:** `toggleWifi` recorded, Wi-Fi still on; if a known network is listed,
  `connect` recorded; if a new one is, `setup` launches `kitty nmtui connect <ssid>`;
  `nmtui` launches; the popover opens (hidden scan runs) and closes. Screenshot
  `popover-network.ppm`.
- **Bluetooth:** blocked here → power toggle refused with the rfkill reason (on a host with
  a free adapter: toggle recorded, power unchanged); unavailable/absent say why; `pair`
  launches the blueman stub.
- **Microphone:** reads 70 % "Stub Mic" through the wpctl fallback; mute leaves volume alone.
- **Launcher:** click runs the fuzzel stub. **Layout:** `unavailable` under Sway, says why.
- **Missing tools** adds: launcher `unavailable`, storage `unavailable` (no gdbus), nmtui
  hand-off disabled "no terminal".

Stage 4 specifics (instance `plain`, defaults, so plain; pixel checks use the token file's
own colors):
- Skin loaded (`skin.ok`, no error); the bar is the token `bar` color; light icon/text pixels
  on it; the volume popover in the token `popover` color beside the bar; Return mutes, Esc
  closes (and every earlier keyboard check now runs on the plain popover; the `stage3b`
  instance keeps a debug-popover Esc check).
- A `presentation.overrides.volume: "debug"` written live → white debug ground in the dark bar.
- `appearance.scheme: "light"` (no file) → dark tokens, `skin.error` says so.
- Right edge: the popover sits on the bar's left.
- Instance `plain-noicons` (`XDG_DATA_DIRS`, `HOME` pointing nowhere, so no icon theme): labels
  drawn instead of icons, and no icon warnings.
- Screenshots: `plain-left.ppm`, `plain-left-volume.ppm`, `plain-volume-debug.ppm`,
  `plain-right-battery.ppm`, `plain-noicons.ppm`.
- The bar-geometry checks count "not the black background", so they hold for both modes.

Stage 8 specifics (lock; instances `lock`, `lock-restart`, `lock-reload` on a copy of the
repo, `lock-fallback`, `lock-nopam`). PAM is a test stack in the run's artifacts, never the
owner's account: pam_faillock with its own tally directory (deny 3, unlock_time 6 s) around
pam_exec checking "test-pass", shaped like Arch's system-auth (a wrong password is
PAM_AUTH_ERR, as from pam_unix). Every instance's marker directory is its own
(`SHELLF_RUNTIME_DIR`), never the real one:
- `lockCheck` ready; `shellf lock` → locking → locked (the lock surface's colour at a sample
  point), marker written; a second request → `already`; no unlock action exists.
- A notification while locked goes to history; the popup area still shows the lock surface.
- A wrong password by keyboard → "wrong", 2 attempts left, one tally entry. Typing, Esc and an
  empty Enter run no PAM (no new tally entry). A capital without Shift → caps indicator on; a
  small letter → off. The right password → unlocked, marker gone, tally reset.
- Three wrong → lockedOut "Locked out until HH:MM", submit refused; it ends by itself after
  unlock_time; then the right password unlocks.
- SIGKILL while locked → Sway's red abandoned-lock screen, marker kept; a new shellf locks
  again from the marker. A clean quit while locked → still locked. A live reload while locked
  → still locked, then unlocks by password.
- Another client holding the lock → shellf's request isn't granted → after 3 s the fallback (a
  swaylock stub) starts and `lastError` says so; shellf stays unlocked.
- No PAM service → `refused: PAM service … not readable`, never locked.
- The section ends unlocked (checked), so later instances aren't behind a lock.
- Screenshots `lock-*.ppm` (headless output only). Unit tests: `tests/model/lock.test.mjs`.
  Static: the lock presentation never mentions notifications and never unlocks by itself.
  `tests/model/lock-cmd.test.mjs`: lock-cmd's exit codes and bounded waits (confirmed,
  already, timeout, no marker, refused, hung `qs` → 1 within ~1 s).
  `promote-rollback.sh`: both refuse while the marker exists.

Stage 7 specifics (storage; instances `storage`, `storage-automount`, `storage-debug`,
`storage-no-udisks`). One fake UDisks2 (`udisks-fake.py`) on a private bus for the whole run;
every instance's `SHELLF_STORAGE_BUS` points at it (or at nothing), so no test reaches the
host's disks. udisksctl is the real one, pointed at the fake:
- An internal disk (HintSystem) and a HintIgnore stick are left out; a USB stick and a
  locked LUKS stick are listed with their kinds; the monitor runs.
- Add and remove while running: a card appears (73 ms from the fake's signal to the
  contract on the Inspiron) and goes.
- Mount → mountpoint; open → xdg-open on it through systemd-run; a busy unmount → "busy: a
  program still has files open on it" on that volume, level notice, still mounted; unmount
  once free clears it.
- LUKS by keyboard (wtype into our dialog): a wrong passphrase → retry "wrong passphrase";
  the right one → unlocked, dialog closed, mounted; the fake saw both through
  `--key-file` (stdin); neither passphrase in the shell's log. Lock (unmount, lock). Esc
  cancels a prompt.
- Monitor crash (SIGKILL to its gdbus): `restarting` with the reason and "restarting in
  1 s", level notice; back to ok; the new monitor sees a new device.
- Safely remove: Filesystem.Unmount then Drive.PowerOff, and the volume is gone.
- Automount on: a new stick is mounted, a new LUKS one is not unlocked (no prompt), one
  present at start isn't touched.
- No UDisks2 on the bus → `error` "UDisks2 is not running (udisks2.service)".
- Screenshots: `storage-bar.ppm` (plain), `storage-bar-debug.ppm`, `storage-unlock.ppm`.
- Unit tests: `tests/model/storage.test.mjs` (GVariant parsing, volume selection, kinds,
  reasons, contract actions, the passphrase never echoed).

Stage 6x specifics (saved notification history; instances `saved-1` … `saved-3`, one shared
state dir; every other instance gets its own `stub-<tag>/state`, never the real home):
- Two notifications and a transient one (60 s popup, still listed): the file holds the two,
  written within ~1 s, body markup sanitized, no temp file left.
- Restart: both come back as restored entries (no popups, markup kept, only dismiss).
  Dismissing one is saved.
- A truncated file: moved to `notifications.json.corrupt-<time>` unchanged, `storeError`
  says so (level notice), history empty, the rest of the shell starts normally, and the
  next notification is saved into a fresh file.
- Unit tests: `tests/model/history.test.mjs` (caps, transient, image paths, re-sanitizing
  a hand-edited body, corrupt and foreign files, reload duplicates, contract actions).

Stage 6 specifics (launcher; instances `launcher` and `launcher-debug`). Own XDG dirs with
fixture entries and stub programs (`launcherFixture()`), `XDG_CURRENT_DESKTOP=ShellfTest`:
- The list is exactly alpha, override, sub-nested, termy: NoDisplay, Hidden, OnlyShowIn,
  NotShowIn and TryExec (missing program) entries left out; the user copy of `override`
  wins over a system copy with OnlyShowIn=XFCE; a subdir entry gets id `sub-nested`.
- IPC `launcher` opens; typing (wtype) reaches the field; Enter launches the top result
  through the systemd-run stub (field codes stripped) and closes; the desktop action sits
  right under its app and Down, Enter runs it; Esc closes with nothing launched; IPC
  toggles; Terminal=true runs as `kitty termy-app --flag`; an unknown id is refused.
- Outside click (virtual pointer) closes it and is consumed (the window under it gets
  nothing). A popover opening closes the launcher and the reverse.
- A desktop file added at runtime appears; an OnlyShowIn=XFCE one added with it is never
  listed, not even between the list change and the key re-read (polled through the wait).
- The debug presentation: type, Enter launches. Screenshots `launcher-plain.ppm`,
  `launcher-debug.ppm` in the artifacts (headless output only).
- `ONLY=launcher tests/headless/run.sh` runs just this section while developing; only a
  full run counts.

Stage 6 specifics (launching):
- Hand-offs go through a `systemd-run` stub (`stubs-handoff/systemd-run`: records the scope
  request, then runs the program), so no test creates real scopes. Controls: pavucontrol is
  launched with `--user --scope --slice=app.slice --unit=app-shellf-pavucontrol-<hex>
  --collect --quiet`; with the stub refusing, volume's `lastError` has its message (level
  notice) and pavucontrol isn't started. Instance `missing-systemd-run` (PATH: sh, busctl, a
  pavucontrol stub): openMixer fails with "systemd-run: not installed", nothing launched.

Stage 5 specifics. Every instance runs with `SHELLF_POLKIT=off` and `SHELLF_NOTIFICATIONS=off`
(forced by the driver) except where a test turns one on: notifications only on the
harness's private session bus, polkit only when the instance's system bus is the driver's
own private `dbus-daemon`. The plain instance checks both read `off`.
- **Notifications** (instance `notifications`, timeoutMs 1.5 s, historyMax 6, popupsMax 3;
  `notify-client.py` sends and records): the shell owns the name (busctl agrees on the pid);
  capabilities; notify-send arrives as a popup drawn beside the bar; markup sanitized; a
  popup ends after timeoutMs and stays in history with no NotificationClosed; the sender's
  600 ms and 0 timeouts; critical never times out (level critical); replaces-id keeps the id,
  updates in place, pops up again; actions listed, invoke → ActionInvoked + closed (2), an
  unlisted one refused; resident stays; CloseNotification (3); dismiss (2); transient expired
  with its popup (1); dnd from the contract and from the config, critical still pops up;
  history and popups capped. **Real clicks** (`vpointer.py`): left click on a popup runs the
  default action, right click hides it. **History** (`popover notifications`, the SUPER+N
  call): opens, popups hidden meanwhile (pixel strip), Return on the first button turns dnd
  on, Esc closes. **Outside click:** a click-recording window gets a click; with the history
  open, a click outside closes it and the window gets nothing; the next click reaches it.
  **Standby:** a second instance is `unavailable` naming the first's pid, and takes the name
  once the first quits.
- **Ownership probe failures** (Stage 5x; PATH holds only `sh`, so no dbus-monitor either):
  no busctl → `error` "busctl: not installed" in ~1.5 s; a busctl that never answers →
  `error` "busctl did not answer within 1500 ms"; both `live: false`, no warnings.
- **Polkit** (instance `polkit`, `polkit.enabled: true` since the default is false, against
  `polkit-authority.py` on a private system bus; PAM
  through the host's socket-activated helper for uid 65534 only, skipped without the helper
  socket or `nobody`): registers (path, unix-session subject); a request shows the dialog
  (pixels) with action id and message; a wrong password typed with wtype → `retry`,
  failures 1, drawn in the critical color; Esc → polkitd gets `Cancelled`, `last
  cancelled`; withdrawn by the authority → `last withdrawn`; unanswered → cancelled at
  timeoutMs (2.5 s here); two at once: the later is shown (debug dialog), the first isn't
  answered while it is open and is cancelled when it ends (`dropped 1`); submit with nothing
  open refused; the typed text never in the log; `kill -9` mid-request: the agent leaves the
  bus and the open call fails (its children are reaped by hand; systemd kills the cgroup).
  `nobody` collects faillock failures from these runs ("The account is locked…" shows as the
  dialog's info line); harmless, and the checks don't depend on it.
- Screenshots: `notifications-popup.ppm`, `notifications-history.ppm`, `polkit-dialog.ppm`,
  `polkit-retry.ppm`, `polkit-debug.ppm`.

Last full run (stage-5x-polkit-external, this machine): 219/219, exit 0 (clock flip +199 ms).

Stage 10c specifics:
- **Lock marker** (`lockContainment`): kept while an unlock is held (`releasePending`);
  `qs` killed during a held unlock → the marker survives and the restarted instance locks
  again; removed when the lock lets go. The release report is never refused (it was, until
  the model set `releasePending` before its state), and nothing else clears the marker: a
  lost report leaves it, so the next start locks again. In `unlockHold`, after every unlock
  the marker is gone within 1 s.
- **Lock-view containment** (`lockContainment`, `tests/skins/lock-escape`): a careless view
  tries every interface it is given (its lock contract, which takes only submit, caps and
  capsCheck; the clock; the hold handle) to end the lock; all refused, the session stays
  locked, the password still unlocks. The limit: a skin is the owner's code in the shell's
  process and any QML can walk the item tree, so this guards against mistakes, not against
  a skin written to attack the shell.
- **Frames at rest** (`motionPolicy`, `SHELLF_FRAME_METER=1`): every shell window carries a
  FrameProbe counting its `frameSwapped`; the dump has `frames` and the last 64 frame times.
  Counted as repaints (each repaint here is two `frameSwapped` in the same millisecond; a
  window's frames within 30 ms are one repaint). Allowed per 30 s window: one repaint per
  visible window per minute boundary (the clock) plus 2 (live NetworkManager/UPower data).
  Debug, plain, scene-stub pass, idle and after every transition. scene-stub-ticking (a 1 s
  repeating timer bound to something visible) fails it: 31 repaints, while its context
  switches (339) pass the coarse bound. The post-unlock repaints first seen came from the
  5 s marker fallback (removed).
- **Known exemption** (`frameEqualUpdate`): a UDisks2 change that leaves the storage
  contract identical (an ignored device) still makes the bar repaint once, about 65 ms
  later, in both looks; a control window repaints nothing. Unexplained: a probe showed the
  storage contract's output unchanged on every re-derive, and making contract outputs
  stable on equal content didn't change the count. Allowed: exactly that case, 1 repaint;
  the idle allowance is unchanged.
- **Level set** (`levelSet`; wpctl and brightnessctl stubs, PipeWire unreachable so volume
  uses the wpctl path): `set` and `step` on volume, microphone and brightness each make one
  set-to-N call at the stub (`… set-volume @DEFAULT_AUDIO_SINK@ 0.33`, `… set 20%`); `set`
  refuses floats, strings, out of range (brightness 0), missing and extra keys. Coalescing:
  with the stub's writes slowed to 8 s (`slow-set`), 50 sets sent in ~1.9 s → 2 writes (the
  first, then the newest), the last value applied, for both back ends. The debug slider
  (`vpointer.py` gains `drag` and `wheel`): opens at the level; Home 0, Up 5 (the up role),
  Right 6, Left 5, End 100, Down 95; a click at a quarter 25, a drag to three quarters 75,
  two wheel notches up 85; an outside change (stub file edited, re-read) moves it to 42.
  Each step also checks where the handle is drawn (pixels, ±3 %). PipeWire's own write path
  (one property write per event-loop turn) isn't reachable headless: Tier B.
- **PopoverCore in a plain window** (`popoverCoreHost`, `tests/headless/popover-host`, no
  shellf, a fake contract): focus starts on the first button; Up/Down run the roles; Tab
  visits every button in order and scrolls; Shift+Tab; a list change puts focus on cancel;
  Esc asks the host to close. The 10a popover checks pass unchanged on the split.
- **In-bar expansion** (`inBarExpansion`, `tests/skins/scene-stub-inbar`): clicks just outside
  the collapsed bar strip pass through `PanelWindow.mask` to the window beneath; a right click
  on volume expands it in the bar (no popover surface) with zero window resizes (`widthLog`
  empty); the usable area and a tiled window are unchanged; the panel is 340 across from the
  module's top and network is pushed down by what it adds; the look's surface is drawn and the
  shadow image is loaded and shown; Up steps the volume (it has the keyboard); a click off it
  closes it and the window under it gets nothing, then clicks beside the strip pass through
  again; every region is back. Power (bottom group) grows upward to its own bottom,
  brightness moves up by what it adds, config stays; the panel stays on the output; Esc
  closes. Volume then the tall network (90 long) while open: zero resizes for the whole
  visit. `appearance.motion` reduced: the geometry never moves, it fades; none: no fade; both
  zero resizes.
- **Mask click-through** (`maskClickThrough`): on `brut` at both `left` and `right` edges and
  both `96` and `56` thicknesses, pointer clicks just beside the bar strip pass through to a
  window beneath before opening and after collapsing, while clicks outside an open panel are
  caught without leaking.

Stage 10d specifics (the four windows behind the skin API; `tests/skins` as for 10b):
- **Plain and debug unchanged** (dev-only, `ONLY=windowsCompare BASE=<a tree of a09d11a>`):
  every state the tests reach, in debug and plain, from 10c's tree and this one, compared
  pixel by pixel (tolerance 40 a channel, the bar strip apart): launcher empty, a query, a
  query with a desktop action; storage prompt and wrong passphrase; polkit prompt, checking
  and retry; popups normal, critical, stacked. Last run: 21 of 22 identical; debug's polkit
  retry differed only by PAM's info line "(10 minutes left to unlock)": `nobody`'s faillock
  count had risen between the two trees' runs, so the contract's `detail.info` differed, not
  the view. The existing polkit (stand-in authority),
  storage (fake UDisks2), launcher (fixtures) and notification (`notify-client.py`) checks
  pass unchanged.
- **The same behaviour against scene-stub's views** (`windowsSkinned`): those four sections
  run again with every instance on scene-stub-inbar (its flat views for all four windows,
  and in-bar expansion): keys, focus, outcomes at the stand-in authority and the fake
  UDisks2, the popup mouse rules (now also a click on × and on an action button, found from
  the view's `hitRole` areas in the dump), and the one-keyboard-owner rules: a polkit
  request or a storage prompt closes the popover or collapses the expanded module, a storage
  prompt closes the launcher, `shellf launcher` is refused during either.
- **Secrets:** the typed polkit password, storage passphrases and the lock password appear in
  no log, dump or IPC output, under plain and scene-stub. `secret-escape` (polkit, storage)
  and `lock-escape` (lock) log every value their API and their own slot reach while a
  secret is typed and after each state change; the test asserts the secret is in none.
- **Fallbacks** (`windowsFallback`): a skin providing none of the four (scene-stub-ticking)
  gets plain's view for each; `window-broken`: a launcher view that doesn't compile → plain's
  for the launcher only (reason in `skin.windows` and `windows.launcher`), polkit keeps the
  skin's; a card that compiles but can't be created (a required property no host gives) →
  plain's at run time, reason in the dump.
- **Group frame, shadow, right edge** (`shadowFramesEdge`, `scene-stub-inbar-light`): the
  bottom group's frame is around its regions (margin 3), under them, its colour in the gap
  between two; it follows an expanding bottom module (up with the pushed regions, around
  the panel) and returns after. Over the light background the pixel beside the open panel
  darkens (232 → 185) while one far away doesn't. A right-edge bar keeps its regions at
  the right while wide.
- **Several active slots** (`activeSlots`, `SHELLF_WORKSPACE_FIXTURE`): two active slots on
  one output, `slot` the focused one; a third becomes active live; plain, scene-stub and
  scene-stub-inbar render it with no warnings.
- **`compositor: "none"`** (`compositorNone`): the shell starts, workspace and layout are
  unavailable, every other component works; then in-bar expansion, the lock screen and the
  four windows' sections (on scene-stub-inbar) run again, all on compositor none.
- **Storage repaint:** the exemption stays (1 repaint), now with a second pass where a stick
  is shown. Traced further: both frames have no dirty item (`QT_LOGGING_RULES=
  qt.quick.dirty=true`: `updateDirtyNodes` lists nothing) and no Wayland event comes before
  them (`WAYLAND_DEBUG=client`): something asks the window for a frame without changing
  anything; not found which.
- **Memory** (on demand, not in the suite): `tests/memory/measure.sh [-r rounds] [-k skin]
  [-e VAR=value] [-x launcher|expansion] label=commit…` is the one method for memory figures
  from Stage 10d on (architecture, "Memory"). It measures commits (git archive), never the
  working tree, in its own headless Sway with isolated inputs. Compare USS; PSS is reported
  but moves between sessions.

Stage 11 specifics (built-in `presentation/ui/`, `bar.tiles`, `SystemTile`/`Decor`, and 4-edge horizontal bar):
- **Static (`tests/static.sh`):**
  - `node tests/scripts/ui-tokens.mjs` lints `presentation/ui/*.qml` (no colour literals,
    non-0/1 numeric literals, curves, or font families outside `tokens.json`).
  - `node --test`: covers `config/tiles.mjs` (`tests/config/tiles.test.mjs`), 4-edge
    `bar.edge`/`bar.thickness` parsing (`tests/config/parse.test.mjs`), 4-edge `layoutTiles()`,
    `expandTiles()`, `onEdge()`, `anchorRect()` (`tests/presentation/expand.test.mjs`,
    `popover.test.mjs`), dynamic `Canvas` pattern drawing (`patterns.test.mjs`), and token
    schema/fallback (`tokens.test.mjs`).
  - `qmllint` validates QML imports with `presentation/ui/qmldir` at 0 errors.
- **Headless suites (`tests/headless/run.sh`, 528/528 checks):**
  - `uiBar` / `uiExpand` / `uiSurfaces` / `uiDefault` / `uiTray`: built-in UI views in light &
    dark schemes, token fallback to `DEFAULT_TOKENS`, malformed glyph recovery, dynamic Canvas
    patterns, 0 warnings, and keyboard/pointer interaction.
  - `uiTiles`: duplicate `clock` tiles, weighted `decor` tiles, subset `system` tile
    (`["battery", "volume"]`), standalone `power`/`theme` toggle, collapsible `decor` reflow,
    and live `bar.tiles` hot-reload.
  - `uiHorizontal`: `top` (`44`/`34` px) and `bottom` (`44` px) exclusive zones & pixels,
    downward workspace panel expansion with horizontal `decor` collapse, horizontal `SystemTile`
    sub-item expansion, custom `bar.tiles`, and live `top -> bottom -> left -> top` edge
    switching with zero QML binding-loop warnings.
  - `motionPolicy`: verifies `idle 0` frames at rest and return to idle after transitions.

Stage 10e specifics (historical UI checks folded into Stage 11 above):
- **Static** (`static.sh`): `node tests/scripts/brut-tokens.mjs`, the token lint (colour,
  number other than 0/1, curve and font-family literals in `skins/brut/**/*.qml`; a line is
  exempt only with `// token-lint: allow (reason)`; its own node tests in
  `tests/skins/brut-lint.test.mjs`); `node scripts/gen-patterns.mjs --check` (the pattern
  tiles match tokens.json); node tests for the tokens loader and glyph parser
  (`tests/skins/brut.test.mjs`, which also keeps skin.json's thickness, panel width and
  motion equal to tokens.json); deps.sh resolves each font family a skin names (vendored, or
  its package).
- **Headless `brutBar`**: brut active in light and dark, on both edges, at 96 and 56: no
  fallback, no skin notices, no warnings at all (plain, probed as the fallback, notes that it
  has no light tokens as information since milestone 6); each region brut's own view; the dock frame for the bottom
  group only, ending above power; the rail in the span between the groups; the ground, the
  workspace casing and the clock monolith in the scheme's colours. A copy of brut with a
  malformed glyph still loads and logs that glyph once. The bar strips are saved as PNG; the
  ones in `docs/design/brut/shots/` are from this section.
- **Headless `brutExpand`** (milestone 4): at both edges and both widths every module
  transforms in place: the panel starts at the module's plate inside its region, begins
  where the module is (no header row), the collapsed view has faded out (row 0, content 1)
  and is back after the close; the panel is 268 wide, flush at the bar padding (no offset,
  and expanding `volume` does not clip `battery` above it), with brut's
  shadow (border 40), entirely on the output (the power menu at the bottom: 566–713 of
  720); no warnings. The level rows: focus on the slider, the content over the
  row, the dock frame still the bar's width. `appearance.motion: none`: the hand-over is
  instant. The volume control by keyboard (Right, Left, Home, End, Down; Shift+Tab to the
  mute toggle, Space), Esc; power's reboot asks to confirm with cancel focused, Esc cancels.
  Shots of every module expanded in both schemes, with two volumes (one LUKS) and two
  notifications (one critical); `brut-transform-workspace.png` is a slowed (×6) open and
  close, made with a throwaway section (not committed).
- **Headless `brutSurfaces`** (milestone 5): the behaviour sections again with every
  instance on brut (`WSKIN`, as `windowsSkinned` does for scene-stub-inbar): notifications,
  polkit, launcher, storage and the lock screen (wrong and right password, Caps Lock,
  lockout, a notification while locked, kill and takeover, reload). Under brut the lock
  check reads the clock monolith (440, 300), which only the lock draws; the popup area is
  checked against the lock ground. brut creates no background surface (the compositor's
  wallpaper shows).
- **Headless `brutDefault`** (milestone 6; the harness gives plain to every other instance
  whose config names no skin, so the plain sections are unchanged; this one uses the real
  defaults): no config → brut, light, every surface brut's, no warnings; a config naming
  plain keeps plain; a brut copy with an invalid manifest → plain, the reason, config
  `degraded`; a brut copy whose launcher view doesn't compile → plain's launcher only, the
  reason. Nothing rendered over 10 s at rest collapsed, with a module expanded, and after
  it closed (FrameMeter; one frame per minute boundary allowed: the clock).
- **Motion policy with brut:** `motionPolicy` runs brut too. Its instances, and
  `brutDefault`'s idle one, get an unreachable system bus (as `tests/memory/measure.sh`):
  the motion rules are about motion, and the host's real Wi-Fi signal is data that changes.
- **Headless `seeThrough`** (the owner's report, after the merge): a magenta window fills
  the screen under the bar; while a module expands, is open and collapses (brut at both
  edges, and scene-stub-inbar), the screen away from the panel and right beside it reads
  magenta. Before the fix it read black (the bar's surface had no alpha), and one closing
  frame showed the ground across the whole screen. `inBarExpansion` now checks the pixel
  beyond the panel is what was there before it opened.
- **Headless `brutTray`**: nine test items at 96 and 56: collapsed the tray fits the bar
  with a preview and "+N"; a click expands it in place showing every icon; a real click on
  an icon activates that item. `ONLY=tray` selects the plain tray section (it always ran in
  the full suite, but wasn't selectable).
- **Memory:** brut vs plain at idle: architecture, "Memory".
- **Section times** (Inspiron, `QUICK=1`, one at a time): brutBar 20 s, brutExpand 122,
  brutSurfaces 132, brutDefault 57, brutTray 10, tray 7; motionPolicy 605 for its seven
  skins (brut included). The full suite's total is measured in milestone 7.

Stage 10b specifics (the skin API; test skins from `tests/skins`, `SHELLF_SKIN_DIRS` set for
every instance):
- **Static:** the layer rule covers `skins/` and `tests/skins/` (no service, model or
  `Quickshell.Hyprland` import); no skin file (shipped, test, plain, debug) mentions the
  session lock, assigns `locked`, `armed` or `held`, or names the unlock action. Node tests:
  manifests (every error kind, switcher as a warning), layouts, the shipped and test skins'
  files, the chain (fallback, plain, debug, cycles), bar geometry, `stack()`, `direction()`,
  config keys (`appearance.skin`, `bar.compact`, `lock.transitionMaxMs` clamped with a
  notice, `plain` as an alias with a notice).
- **Fallbacks** (`skinFallbacks`): `bad-manifest` (version 2), `scene-stub-missing` (requires
  `Shellf.NoSuchModule`), `scene-stub-broken` (a view that doesn't compile), `no-such-skin`:
  each ends on plain with its reason as the first chain step, and the config contract is
  `notice`, naming it. The missing-module one: plain's bar, no background, only the skin's
  own log lines. `presentation: "plain"` → `skin` with one notice per key.
- **scene-stub** (`skinSceneStub`): its layout's order and groups (power, clock, workspace at
  the top; volume, battery, network centred; storage, config at the bottom, flush with its
  padding); every region's rect from its regions object; 48/24 px from its manifest, said in
  the dump; one background surface in its colour, under the transparent bar. **Compact**
  (IPC `bar compact`): the exclusive zone goes 48 → 24, a tiled test window's x 48 → 24 and
  24 px wider; regions move only as the skin sets them (x + 4); toggle/expand back, a bad
  argument refused. **Hooks:** workspaces 1 → 2 → 6 → 1 of 6 log clockwise,
  counterclockwise (2 steps), clockwise, equal to `transitions.mjs`; the background marker
  ends one step right of centre and stays; popoverOpened (with its anchor) then
  popoverClosed; compactChanged both ways. **Plain:** no background surface (Sway's black
  shows), today's order, compact keeps 56 (nothing declared).
- **Unlock hold** (`unlockHold`, the lock test's PAM stack): scene-stub at 1000 ms: released
  by the view at ≥ 500 and < 1000 ms (seen: 501); scene-stub-stuck: by the deadline at
  1000–1300 ms (seen: 1003); a lock request during that hold keeps it locked past the
  deadline, then the password unlocks; `transitionMaxMs: 0` and plain: 0 ms. In the first
  dump where the model says unlocked, a held unlock still shows `locked`, an unheld one
  doesn't. In every case `surfacesBuilt` doesn't change between locking and unlocking: the
  lock was never let go and taken again.
- **Motion policy** (`motionPolicy`): for debug, plain, scene-stub and scene-stub-animating:
  settle 15 s, voluntary context switches over 30 s summed per thread (a thread that starts
  in the window counts in full; a plain sum of the live threads went negative when one
  exited) (idle), then every
  transition once (workspace 2 and back, compact and back, the volume popover open and
  closed, lock and unlock with the test password), 3 s, then 30 s again. Pass: idle ≤ 500
  (`MOTION_IDLE_CAP`; nothing animates at rest, before any transition either) and after ≤
  idle + 500 (`MOTION_TOLERANCE`). scene-stub-animating starts an endless animation on its
  first workspace change (a transition that never ends) and must fail: after > 20 × the
  tolerance. **Calibration** (Inspiron, three runs of the section, idle → after, in 30 s):
  debug 4 → 48, 31 → 29, 159 → 26; plain 20 → 29, 17 → 48, 5 → 45; scene-stub 18 → 31,
  6 → 47, 18 → 21. Idle at most 31 except one 159 (the section's first, cold instance
  after an 8 s settle; 15 s since). A first bound of +100 / 300 then failed debug in a full
  run (22 → 226: nothing in debug animates; outside events, the live NetworkManager's
  signal updates and the minute tick, are the likely cause). So both bounds are 500: above
  every event-driven reading seen, 40 times below a running animation. A
  running animation: about 22 000 (always-animating variant: 22 096 → 22 093, 21 806 →
  21 989; the transition-leak variant: 25 → 22 316). The method can't see an animation
  shorter than the 3 s pause, which is allowed anyway. A fourth run with the per-thread
  count: debug 25 → 41, plain 53 → 31, scene-stub 24 → 46, transition leak 55 → 22 293.
- **Unchanged plain:** the full suite as before (one assertion changed: the default mode
  reads `skin`), and `popoverCompare` against the 10a commit (bar strip included).

Stage 10a specifics (one popover behaviour, `presentation/common/PopoverBehavior.qml`; the
dump's `popovers[]` now carries the open popover's `placement`, `anchor`, `top`, `side`,
`height`, `contentHeight`, `viewHeight`, `scrollY`, `focus` (action id and argument) and
`focusInView`):
- **Static:** `presentation/common/` imports no look, skin or model (`debug`, `plain`, `real`,
  `skin`, `model` in an import path) and has no colour literal, `Qt.rgba`-style colour,
  `pixelSize` or `skins/` path. The pure rules (`common/popover.mjs`: rows, focus after a
  list change, disabled reasons, height, placement, anchor rect) have node tests.
- **Both looks** (instances `popover-plain`, `popover-debug`; twelve fake USB sticks, so the
  storage popover has twelve sections and is taller than the output): Up/Down run volume's
  `up`/`down` roles (+5, −5); Esc closes; focus starts on the first enabled button; power
  → poweroff… changes the action list and focus goes to `cancel`; Esc then closes and the
  `dismiss` role cancels the confirm; in storage, Tab visits every enabled button in
  `rows()` order and never a section header, the focused button is in view at every step
  and the list has scrolled by the end; Shift+Tab goes back one; a click outside
  (`vpointer.py`) closes the popover and the window under it gets nothing. Plain only (the
  timer is shared): open with no input at 29 s, closed by 32 s.
- **Unchanged look, dev only:** `BASE=<an export of main> ONLY=popoverCompare
  tests/headless/run.sh` opens every component's popover in debug and plain, plus storage
  scrolled to its last button, first from BASE's tree and then from this one, and compares
  each frame. The bar strip is reported apart (the clock can turn a minute). A pixel counts
  only past 40 levels a channel: two instances of the *same* tree differ by a few dozen
  antialiased text pixels, every one under 32 levels (`NEW=$BASE` measures that floor).
  Not in the suite: it needs the export, and the network popover shows the live scan.

What this tier **can't** judge: Hyprland behaviour, MangoWC, real battery/NM transitions,
performance, video cost, anything visual beyond "present and in the right place".

## Tier B: manual on the Inspiron under Hyprland (owner, or agent with read-only queries)
Run a test instance with `qs -p <repo>` next to the live bar. Never restart or kill the
live bar. Inspect with `grim -g` on the test instance's own surfaces only (geometry from
`hyprctl -j layers`; CLAUDE.md: never the full screen of the live session), then kill the
test instance.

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
  is the JS `Date` keeping its cached offset (see architecture.md, Risks 8), not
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

Stage 2 (manual desktop checks; setup in `install.sh` / `README.md`):
- `scripts/check-live` after every login: all `ok`.
- **Tray menu by a real click:** right-click a tray icon. The menu opens beside the bar,
  and choosing an entry works. (Over IPC Wayland refuses the popup; see API notes.)
- **Lock without Illuminated:** SUPER+L, lid close and the idle timeout each lock with
  swaylock (all through `loginctl lock-session` → hypridle's `lock_cmd`; after a fresh
  login, so hypridle has read the new `lock_cmd`). While locked, `pgrep -c swaylock` from
  a TTY is 1 (the `pidof` guard: idle and lid can both ask to lock). Unlock with your password.
  Not run by the agent: it would lock the owner's screen.
- **Notifications:** `notify-send test` shows a mako popup (until the Stage 5 handover).
- **Launcher:** SUPER+R and SUPER+SPACE open fuzzel. SUPER+SHIFT+Q opens the power menu;
  Esc closes it, `lock` locks (don't try reboot/poweroff unless you mean it).
- **Wallpaper:** after login, `awww.service` restores the last wallpaper (or plain black until images are placed in `~/.config/shellf/wallpapers`).
- **Readability:** the debug bar is legible from your normal seat.
- `UseQApplication` memory cost: measured on the Inspiron, +2.2 MB RSS (architecture,
  API notes). Tier C judges it.

Stage 3a (controls; a dev instance next to the live bar, or after promotion):
- **Hyprland dispatch:** *done by the owner:* `hyprctl dispatch 'hl.dsp.focus({ workspace = 3 })'`
  opened a new empty workspace. Still to check, after promotion: click the workspace item,
  pick 3 (and an existing one): the bar's slot label shows that number and the popover
  closes. With a second monitor: which monitor a new workspace appears on (known gap).
- **Done by the agent (dev instance, `SHELLF_DRY_RUN=1`, read-only):** Hyprland adapter;
  volume via PipeWire (47 %, muted, "Built-in Audio Analog Stereo"); brightness 23 %
  `intel_backlight`, `live: true`; profile `balanced` with all three; power `dry`;
  workspace actions disabled (then) with the dispatch-check reason; the battery popover opened
  beside the dev bar with keyboard focus on its first button (screenshot), closed over IPC.
- **Mouse on the bar:** left-click volume mutes and unmutes; the wheel over volume and
  brightness steps 5 %; right-click volume opens its popover; a click on battery, power,
  workspace, clock opens theirs. Clicking the same item again closes it.
- **Keys in a popover on Hyprland:** Tab/Shift+Tab, Enter/Space, Up/Down on volume and
  brightness, Esc. While a popover is open other windows get no keys (Exclusive); after
  30 s idle it closes itself. Bind keys if you want them, e.g.
  `qs ipc -p ~/.local/share/shellf-live call shellf popover volume ""` (your hyprland.lua; the
  agent doesn't edit it).
- **Outside changes show up:** brightness keys (hyprland.lua's brightnessctl binds) and
  volume keys (wpctl binds) update the bar's percentages within a moment, without opening
  anything.
- **Power profile:** pick power-saver in the battery popover; `powerprofilesctl get` says
  `power-saver`. Pick balanced again. (With `power.dryRun` it only logs.)
- **Power, first with `"power": { "dryRun": true }`** in your config (bar shows `dry`): each
  action logs `shellf power: dry run…` (`journalctl --user -u shellf`). Then for real:
  **lock** (from the live unit, which has no session of its own: this checks the display
  session lookup), **suspend** (expect the hypridle `before_sleep_cmd` lock first), and when
  convenient **logout** (terminates the Hyprland session), **reboot**, **poweroff**, each
  only after its confirm. A refusal (e.g. polkit) must show as `error` with the message.
- **pavucontrol hand-off:** not installed here, so the button is disabled with the reason.
  If you install it, it should launch.

Stage 3b (dev instance, or after promotion):
- **Done by the agent (dev instance, dry run, read-only):** Wi-Fi `online` on its network,
  the list after a scan in the headless run (11 networks); Bluetooth `blocked` (rfkill);
  storage `empty` (nothing plugged in); microphone 27 % on the built-in source; charge
  limit 90; layout `dwindle`; launcher `run`. No warnings.
- **Wi-Fi:** open the network popover: networks appear within a few seconds (scan). Turn
  Wi-Fi off and on. Disconnect and reconnect your network (known). Pick a new network: a
  kitty window with `nmtui connect <ssid>` opens. A wrong password → `lastError`.
- **Bluetooth:** `rfkill unblock bluetooth` (your call), then turn it on from the popover;
  pair a device through `pair…` (bluetoothctl in kitty: `scan on`, `pair <addr>`,
  `trust`, `connect`); then disconnect and connect it from the popover; its battery shows
  if it reports one.
- **Layout:** click `dwindle` → `scrolling` and back (`hyprctl eval`, unverified on 0.57.2).
  A Hyprland config reload puts the configured one back and the bar follows.
- **Storage:** Stage 7 manual checks below.
- **Microphone, output choice:** mute the mic; with a second output (headphones, HDMI),
  choose it as default in the volume popover.
- **Launcher button:** click `run`: fuzzel opens.

Stage 4 (after promotion; the plain skin is the default):
- **Done by the agent (dev instance on Hyprland, dry run):** plain bar beside the live one,
  left and right edge; battery and network popovers; real tray icon (Steam); no warnings.
  Screenshots inspected (paths in the stage summary).
- **Glance test** from your normal seat on the 1366×768 panel: battery, network and volume
  readable at a glance (icon state, percentages). If not, raise `icon.bar` / `type.label` in
  `skins/plain/tokens-dark.json`: the running shell restyles on save.
- Click, right-click, wheel and keyboard as in Stage 3a/3b, now on the plain items.
- Low battery: the icon and percentage turn red at the critical threshold.
- `"presentation": { "default": "debug" }` in your config brings the debug bar back.

Stage 6 (launching; live, by the agent):
- `tests/live/scoped-launch-survives.sh` (creates and removes its own transient units):
  passed: the scoped app survived `systemctl --user restart` of its parent unit, the plain
  child died. Run it again after changes to `scoped-launch.sh`.
- After promotion: open pavucontrol or an nmtui hand-off, then `systemctl --user restart
  shellf`: the window stays.
- Launcher latency and memory: architecture, "Launcher (Stage 6)" (headless Sway on the
  Inspiron).

Stage 8 (in-shell lock screen; live only with the owner's approval, swaylock installed,
and TTY recovery in `README.md` read first):
- Before the handover, from a dev instance (agent, once approved): `qs ipc --pid <dev> call
  shellf lock` → shellf's lock screen; one wrong password → "Wrong password. 2 attempts left
  …" and one entry in `faillock --user $USER`; the right one unlocks and clears it.
- After the handover (owner): SUPER+L, idle (5 min), lid close (suspend waits for the lock;
  on resume the lock screen is already up), `loginctl lock-session`. One lock each time
  (`pidof swaylock` empty).
- Caps Lock on: the indicator (hyprctl path). Esc clears the field; no faillock entry.
- `systemctl --user restart shellf` while locked (from a TTY or ssh): Hyprland's lockdead
  screen for a few seconds, then shellf's lock screen again; the password unlocks.
- `systemctl --user stop shellf` while locked: the session stays locked; the TTY recovery
  with swaylock works.
- `scripts/promote` while locked (from a TTY): refused.
- **Run 2026-12-03** (owner, after the lock handover the same day; live at `a6d712e`): the lock
  screen tests passed ("lock screen tests work fine"). Not reported separately: idle, lid
  close, restart or stop while locked, promote while locked.

Stage 7 (storage; manual, owner, with a real USB stick and a LUKS stick):
- Plug in the USB stick: a stick icon appears on the bar within a second, dimmed
  (unmounted). Click it: the popover lists it with "mount" and "safely remove". Mount →
  bright icon, "mounted at /run/media/$USER/…". Open → your file manager (it survives a
  `systemctl --user restart shellf`).
- With a file on the stick open in an editor, unmount → the popover says "unmount: busy: a
  program still has files open on it", the icon has a warning frame. Close the editor,
  unmount again: fine.
- Safely remove: the icon goes; the stick's LED goes off (powered off); pull it out.
- Plug in the LUKS stick: a framed icon with a closed padlock, no dialog of its own. Click
  → unlock…: our dialog, cursor in the field. A wrong passphrase: "Wrong passphrase. Try
  again.", field cleared. The right one: dialog closes, padlock opens, it's mounted.
  Lock, then safely remove.
- If UDisks2 asks for authentication (it shouldn't for removable media in an active
  session), the external polkit agent (`lxqt-policykit`) handles it when `polkit.enabled` is false.
- `ps -ef | grep udisksctl` during an unlock never shows the passphrase (it's on stdin).
- `pkill -f "gdbus monitor --system --dest org.freedesktop.UDisks2"` (only shellf runs one):
  the popover says the monitor is restarting; a second later plugging a stick works again.
- With `"storage": { "automount": true }`: a new plain stick is mounted on its own; the
  LUKS stick still waits for you.

Stage 6 (launcher; manual, owner):
- SUPER+SPACE opens it on the focused output with the cursor in the field; type, Enter
  launches; Esc closes; a click outside closes and doesn't reach the window under it.
- A Terminal=true entry (e.g. htop, nvim) opens in kitty; a desktop action (e.g. a
  browser's "New Private Window") is listed under its app.
- Open latency on Hyprland with the GPU path feels immediate (headless measured ~100 ms
  warm, key to frame).
- Apps started from it survive `scripts/promote` (it restarts shellf).
- With shellf stopped, SUPER+SPACE falls back to fuzzel.

Stage 5x: the external agent (`lxqt-policykit`, or any registered session polkit agent):
- With `lxqt-policykit.service` active: `pkexec true` from a launcher shows its dialog; your
  password runs it. `scripts/check-live` says `polkit agent: off` (shellf's, by config).
- Two requests at once (two `pkexec true` from a launcher): the second waits for the first.

Stage 5 (in-shell notifications & polkit when enabled in `config.json`; the polkit items apply
only when `lxqt-policykit` is stopped and `polkit.enabled: true`):
- **Done by the agent (dev instance on Hyprland, read-only to the live shell):** the agent
  registered with the real polkitd from a non-session shell; `pkexec true` showed the dialog
  (action `org.freedesktop.policykit.exec`, polkit's message), a cancel reached pkexec at once
  ("Request dismissed", exit 126); `kill -9` of the dev instance mid-prompt → "Not authorized"
  114 ms later. Notifications on a private session bus, drawn on Hyprland: popups at the top
  of the right-edge bar, critical outlined with its action button, the theme icon from
  `notify-send -i`, the history popover. Screenshots inspected. Each cancel counted toward
  faillock on your account (two at 09:07–09:09); no third was risked.
- **Password, for real:** `pkexec true` from a terminal → the dialog; type your password,
  Enter → it runs (`echo $?` = 0). Then once (only once: faillock) a wrong password → the red
  retry line, then the right one.
- **A GUI requester:** something that asks through polkit over D-Bus, not pkexec (a USB stick
  in a file manager that mounts internal disks, `gnome-disks`, or
  `busctl --allow-interactive-authorization=yes call org.freedesktop.systemd1
  /org/freedesktop/systemd1 org.freedesktop.systemd1.Manager ResetFailedUnit s
  systemd-journald.service`, a no-op even when authorized). The agent's permission check
  blocked that last one for the agent; it isn't run. NM doesn't prompt here (wheel rule).
- **Timeout on the live session:** leave a `pkexec true` dialog alone: it cancels itself
  after 120 s (counts as a failed login).
- **In-shell notifications (when `notifications.enabled: true`):** verify `scripts/check-live`
  (`notifications: shellf owns org.freedesktop.Notifications` after stopping `swaync`), a
  Firefox/Chrome download notification with actions, a replacing notifier, and
  `notify-send -u critical`.
- **SUPER+N:** on MangoWC toggles `swaync` (`swaync-client -t -sw`); on Hyprland opens
  the notification history popover when in-shell notifications are enabled.
- **Outside click on Hyprland:** open any popover, click a window beside it: the popover
  closes and the window does *not* get that click; the next click does.
- **dnd from the bar:** the bell's popover, "do not disturb": `notify-send x` shows nothing,
  `notify-send -u critical x` pops up; both are in the history.

Stage 10b (skin API; dev instances as above, plus `SHELLF_SKIN_DIRS=~/src/shellf/tests/skins`):
- **Compact on Hyprland:** with scene-stub (`"appearance": {"skin": "scene-stub"}` in the dev
  instance's own config), `qs ipc --pid <pid> call shellf bar toggle`: tiled windows reflow to
  the 24 px zone and back to 48; nothing else on screen moves.
- **Background on Hyprland:** with scene-stub, the dev instance's flat blue covers `awww`'s
  wallpaper and sits under every window (both are Background-layer surfaces: which one is on
  top between them is the compositor's order, unverified). Quit the dev instance: the
  wallpaper is back. With plain: no `shellf-background` in `hyprctl -j layers`.
- **Unlock hold with the real `login` stack** (a dev instance can lock the real session, so
  only when you're at the machine; lift the idle/lock inhibitor first): scene-stub with
  `"lock": {"transitionMaxMs": 1000}`, `qs ipc --pid <pid> call shellf lock`, type your
  password: the screen fades for half a second, then unlocks. `dump` → `lockView.lastHoldMs`
  about 500, `releasedBy` view.
- **Suspend still waits for the lock:** with scene-stub on the dev instance standing in as
  the locker is not possible without changing hypridle's lock_cmd (yours); instead, after the
  next promotion, close the lid: Hyprland's lock-notify must hold suspend until the lock is
  up (hypridle `inhibit_sleep = 3`), unchanged by the hold, which only acts after PAM.

Stage 10a (popover behaviour in `common/`; a dev instance, `SHELLF_POLKIT=off
SHELLF_NOTIFICATIONS=off SHELLF_DRY_RUN=1 qs -p ~/src/shellf`, addressed by its PID):
- **Keyboard on Hyprland:** `qs ipc --pid <pid> call shellf popover volume ""`: the keys work
  at once without a click (Tab, Up/Down, Esc), in plain and with `"presentation":
  {"default": "debug"}`; power → poweroff… puts focus on cancel.

Stage 10c (dev instance as above with `SHELLF_SKIN_DIRS=~/src/shellf/tests/skins`; config
changes only in the dev instance's own `SHELLF_CONFIG`):
- **In-bar on Hyprland** (`"appearance": {"skin": "scene-stub-inbar"}`): right click volume.
  Tiled windows don't move while the bar widens and narrows; the keyboard comes to the panel
  at once (Up steps the volume) and goes back to the window you were in after Esc (the
  runtime focus change is verified only under Sway); a click on a window while it is open
  closes it and the window doesn't get that click. Repeat with `bar.edge: "right"`, and with
  `"motion": "reduced"` and `"none"` under `appearance`. Screenshot only the dev bar
  (`hyprctl -j layers`, namespace `shellf`; it is 1366 wide while open).
- **Level slider with real back ends** (debug presentation, `"presentation": {"default":
  "debug"}`): open volume, drag the slider quickly end to end: the level follows without
  lag or a pile-up of late changes after you let go (PipeWire's path); `wpctl get-volume
  @DEFAULT_AUDIO_SINK@` agrees. The same on brightness (the panel's real backlight; it never
  goes below 1 %). Change the volume with the keyboard keys while the popover is open: the
  slider follows.
- **Lock marker on Hyprland:** with scene-stub and `"lock": {"transitionMaxMs": 1000}`, lock
  the dev instance, type the password, and `kill` the dev `qs` during the half-second fade:
  `$XDG_RUNTIME_DIR/shellf/locked` (or the dev instance's `SHELLF_RUNTIME_DIR`) is still
  there; Hyprland shows its lockdead screen; starting the dev instance again locks at once.
  Only when you're at the machine.

Stage 10d (dev instance as for 10c, `SHELLF_POLKIT=off SHELLF_NOTIFICATIONS=off` except
where a check needs one; config `"appearance": {"skin": "scene-stub-inbar"}`):
- **Storage unlock:** with a LUKS stick plugged in, open volume (in-bar), then run the
  stick's Unlock from the storage module: the prompt takes the keyboard (type, Enter) and
  the volume module collapses. Esc cancels.
- **Launcher:** SUPER+SPACE is bound to the live shell; call the dev one with `qs ipc --pid
  <pid> call shellf launcher` while a module is expanded: the module collapses, the
  launcher has the keyboard; type, Enter launches.
- **Popups** (`SHELLF_NOTIFICATIONS=on` only if mako/the live shell isn't the notification
  server at the time; skip otherwise and say so): `notify-send a b` shows scene-stub's card at
  the bar's edge on the focused output; expanding the notifications module hides it.
- **Group frame:** open config (bottom group): the frame around brightness, power and
  config grows up with them and wraps the panel; it returns after.
- **Polkit** with shellf's agent: only if you stop `lxqt-policykit.service` and set `polkit.enabled: true`; note it and
  skip if not.
- **Long uptime:** start `tests/live/uptime-sample.sh 6 ~/shellf-uptime.csv &` on the live
  shell (read-only: it reads /proc of shellf.service's main process every 10 minutes) and
  leave it a few hours; attach the CSV. Columns: time, pid, uptime_s, pss_kb, rss_kb,
  rss_anon_kb, uss_kb, qt_sharers. A changed pid means the unit restarted.
- **MangoWC** (once installed): the same list, plus several active tags on one output (the
  workspace item shows every active one, `1+3`, since Stage 10e; nothing errors); expand and
  contract several modules (no bar flash); expand `volume` (flush with the dock edge, no
  clipping of `battery` above it); click `05 // NTF` or press `SUPER+N` with `swaync` running
  (the blank `268×400` panel expands smoothly and `swaync` draws cleanly on top of it, and
  closing `swaync` collapses the bar panel).

Later stages (listed now so they aren't forgotten):
- Lock: **what happens if `qs` is killed while locked** on Hyprland.
- MangoWC: install, run the same Stage 1 checklist with the ext-workspace adapter, and
  check multi-tag view. With two monitors, the same tag active on both shows on both bars.

## Stage 3a checklist: Illuminated's interactions
From Illuminated's source and config on disk (read-only): the default skin's rail
(`skins/default/Rail.qml`, each part's `onClicked`/`onWheelStep`), `skin/Actions.qml`, the
card adapters (`cards/kinds/Adapters.qml`, `artifacts/ServiceCard.qml`), `services/*State.qml`
and `config/defaults.js` merged with `~/.config/illuminated/config.toml`.
| Illuminated | what it did, how | shellf |
|---|---|---|
| Tray icon, left | deal the Tray sheet (item list) | tray icons on the bar: left activate (or menu), right menu, middle secondary, wheel scroll (Stage 2) |
| Launcher icon, left | open its launcher | `launcher` item: click runs `apps.launcher` (fuzzel) (3b); the shell's own launcher is a later stage |
| Workspace numeral, left | `HyprlandWorkspace.activate()` (Quickshell sends `hl.dsp.focus({workspace="N"})` in Lua mode); Mango: Ctrl/Shift-click adds a tag | popover slot buttons, `activate {slot}`: **ext-workspace and Hyprland (`hl.dsp.focus`)**. Multi-tag Ctrl/Shift: **deferred** (MangoWC isn't installed to check) |
| Layout icon, left | toggle dwindle/scrolling: `hyprctl eval 'hl.config({ general = { layout = … } })'` | `layout` item: click goes to the next of `layout.cycle`, same command (3b, Hyprland only; eval unverified) |
| Volume icon | left: Levels cards; **middle: mute**; wheel: ±5 % (PipeWire `audio.volume`) | **left: mute** (as asked); right: popover; wheel ±5 % (PipeWire, wpctl fallback) |
| Levels cards: Sound | Return/click mutes; drag or wheel sets level; back: output list, click sets `preferredDefaultAudioSink`; "Mixer" opens its own audio page (sliders, mic mute/level, output/input choice) | popover shows level and default sink, mute, ±5 %, pavucontrol hand-off; choosing the output; `microphone` item with mute, ±5 %, choosing the input (3b) |
| Levels cards: Light | drag or wheel sets brightness: `brightnessctl --class=backlight --device D --min-value=1 set N%` | wheel ±5 % on the bar and popover, floor 1 % (same tool) |
| Network icon, left | Connections cards: Wi-Fi toggle, network list, Bluetooth toggle and devices | network popover: Wi-Fi toggle, list, connect known, disconnect, new → nmtui; `bluetooth` item: power, paired connect/disconnect, pair → blueman/bluetoothctl (3b) |
| Battery icon, left | Battery cards: Charge (status, profile, remaining, charge limit from `charge_control_end_threshold`); Profile card: click cycles power-saver → balanced → performance | popover: state, percent, estimate, profile, a button per profile, charge limit (3b) |
| Power icon, left | Power cards: Sleep (back: Lock, Log Out; Log Out asks inline), Shut Down and Reboot (confirm after a 400 ms arm delay); commands `systemctl suspend`, `reboot`, `poweroff`, lock `illuminated lock`, logout `hyprctl dispatch hl.dsp.exit()` | popover: lock, suspend (at once), logout, reboot, poweroff (confirm, cancel first, 10 s expiry) via loginctl/systemctl. Suspend's lock comes from hypridle's `before_sleep_cmd`, not the shell |
| Removable media (rail) | click mounts/opens, right-click device sheet, wheel cycles devices (UDisks2) | Stage 7: one object per volume on the bar (icon by kind, LUKS framed with a padlock); click → popover with mount, open, unmount, lock, unlock (our dialog), safely remove per volume |
| Clipboard icon, left | clipboard history sheet | **deferred:** no history back end here (cliphist not installed; Illuminated kept its own) |
| Bell icon / clock, left | Correspondence cards (history, quiet-hours toggle) | **deferred to the notifications stage:** mako is interim and has no config (no do-not-disturb mode to switch); clock opens a status popover |
| Dock | click focuses a window, Shift/middle brings it here, wheel scrolls | dropped by design (no taskbar) |
| Cards, keyboard | Up/Down select, Return activate, Right/Left flip, PgUp/PgDn page, Esc back/close | popover: Tab/Shift+Tab, Return/Space, Up/Down (level or move), Esc |
| Binds it owned | SUPER+SPACE launcher, SUPER+A Levels, SUPER+N history, SUPER+SHIFT+Q Power; XF86 volume/brightness/mic keys | XF86 keys: hyprland.lua (wpctl, brightnessctl); popovers: IPC `popover <name>`, for binds the owner adds |

## Stage 10e manual checks (owner; each on Hyprland and on MangoWC unless it says)
- **Launch focus without an activation token** (deferred). shellf launches with no
  `XDG_ACTIVATION_TOKEN`: Quickshell 0.3.2 has no way to request one (no xdg-activation in
  its types or in `src/wayland` at v0.3.2). Compare with fuzzel: with Chrome (fully quit),
  kitty and pcmanfm-qt, launch each from shellf's launcher and from fuzzel while another window
  is focused. Expected, and to record: whether the new window takes focus and is raised the
  same way both times. Blocked on a Quickshell xdg-activation API; with one it becomes
  feasible (the launcher's own layer surface and the key press that launched give the
  surface and serial a token request needs).
- **A launch lands in its own scope and survives a shellf restart** (headless only checks
  the systemd-run call, through a stub: Tier A never touches the live user manager). Run
  `tests/live/scoped-launch-survives.sh`, or by hand: launch kitty from the launcher,
  `systemctl --user status app-shellf-kitty-*.scope` shows it under `app.slice`, then
  `systemctl --user restart shellf` (dev machine: after a promote) and kitty is still open.
- **MangoWC and `~/.local/bin` (dev mode only).** After `install.sh --dev --apply`, mango's
  binds call `shellf …` from mango's PATH, which comes from the login shell (ly sources
  `~/.bash_profile`) and can't be extended from mango's config. Check: `tr '\0' '\n' <
  /proc/$(pgrep -xo mango)/environ | grep ^PATH=` contains `~/.local/bin` (expanded);
  SUPER+SPACE opens shellf's launcher (not fuzzel) and SUPER+N the notification history.
  If not: `export PATH="$HOME/.local/bin:$PATH"` in `~/.bash_profile`, log out and in.
  Packaged installs (`/usr/bin/shellf`) don't need this.
- **Session environment:** after login, `hyprctl clients` for a Chrome web app launched from
  shellf's launcher shows `xwayland: 0` and the window tiles. With the import order
  reversed (Hyprland: comment out the start hook's import, log in), shellf's journal says
  `XDG_SESSION_TYPE arrived in the user manager …` or warns, and launches still get it.
- **Binds:** SUPER+SHIFT+Q opens shellf's power module; volume, mute, mic mute and brightness
  keys change shellf's items; with shellf stopped they still work (the direct commands).
  MangoWC: SUPER+SHIFT+1–6 move a window to tags 1–6 (shifted keysyms, as dwl does: an
  inference). `scripts/check-live` under MangoWC lists the shellf layer from
  `mmsg get all-layers` (its format is unverified).
- **brut as the default:** with no `appearance` in the config the bar is brut, light. A
  config naming `"skin": "plain"` keeps plain. On the Inspiron, `"bar": {"compact": true}`
  keeps the compact width (the defaults don't set it).
- **Built-in UI & tiles on real hardware** (the Inspiron, and the primary target at 1440p/60):
  - each module expands in place and back across all four edges (`left`, `right`, `top`,
    `bottom`), smoothly at 60 Hz, collapsing `decor` tiles before shifting sibling tiles; the
    level rows' sliders against real PipeWire and backlight;
  - the lock on Hyprland and MangoWC: idle lock, lid close, wrong then right password, Caps
    Lock, crash takeover;
  - dynamic Canvas patterns (edges, stipple, dashed outlines) at fractional scale (`1.25`, `1.5`);
  - live config changes (`bar.edge`, `bar.thickness: 0`, `bar.tiles`) and token customization
    (`presentation/ui/tokens.json` / `$SHELLF_TOKENS_PATH`) with clean `journalctl --user -u shellf`.
- **Tray:** with real tray apps (e.g. `nm-applet`, `blueman-applet`), the collapsed preview
  and `+N`; click to expand; left click activates, right click opens the app's menu next
  to the icon (on left/right/top/bottom edges), middle and wheel reach it.
- **Lock:** idle lock; lid close (stop Remote Control first: its inhibitor blocks lid
  suspend): the screen is locked before the machine sleeps (`shellf lock` waits for the
  confirmed lock). Crash takeover while locked: kill -9 shellf's PID while locked; systemd restarts shellf and it restores the session lock from `$XDG_RUNTIME_DIR/shellf/locked`.

## MangoWC checklist (owner, after installing it)

MangoWC is in Arch's extra repository as `mangowm` (and `mangowm-git` in AUR). Config syntax
is verified automatically (`mango -c session/config/mango/.config/mango/config.conf -p`), and
the `ext-workspace` + `ext-session-lock` paths are exercised against headless Sway (another
wlroots compositor). Live hardware items below still need confirming in a real MangoWC session.

**Tier A, already automatic (headless Sway, `tests/headless/run.sh`):** the ext-workspace
adapter (compositor `auto` without `HYPRLAND_INSTANCE_SIGNATURE`), layer-shell bars and
popovers, the session lock (lock, kill, takeover, reload), outside clicks, the launcher,
storage and notifications. Nothing here is MangoWC-specific; if a Tier B step fails, the
first question is what MangoWC does differently from Sway.

**Tier B, manual on the Inspiron under MangoWC.** Keep Hyprland as the session to go back to;
swaylock installed.
1. Session and unit. Log in to MangoWC (`mango-session.target` imports `WAYLAND_DISPLAY` and
   starts `graphical-session.target`; `config.conf` imports `XDG_SESSION_DESKTOP`, `QT_QPA_PLATFORMTHEME`,
   and `PATH`). Check `systemctl --user is-active graphical-session.target` and
   `systemctl --user show-environment | grep -E 'WAYLAND_DISPLAY|QT_QPA_PLATFORMTHEME'`.
2. Bar: one per output, on the configured edge, `exclusiveZone` respected (windows tile beside
   it). `shellf ipc call shellf dump | jq .compositor` → `ext-workspace`.
3. Workspaces: the indicator shows MangoWC's tags; switching a tag moves the highlight; a click
   on a slot activates it. Several active tags at once: note what the indicator shows (the
   model has the set; the presentation is undecided: requirements, open questions).
4. Layout button: unavailable, says "Hyprland-only" (expected).
5. Launcher: `SUPER+SPACE` (`session/config/mango/.config/mango/config.conf`) runs `shellf`
   launcher with `fuzzel` fallback. Opens on the focused output, takes the keyboard, Esc
   closes, an outside click closes and isn't passed through, and launched apps survive
   `systemctl --user restart shellf`.
6. Popovers: keyboard focus inside them (Tab, Enter, Esc); outside click closes.
7. Notifications: `notify-send` pops up beside the bar; history opens by bind.
8. Tray: an SNI app (e.g. a network applet) shows and its menu opens.
9. Storage: a USB stick appears; mount, open, safely remove.
10. Lock: `shellf ipc call shellf lock` → the lock screen on every output, the password field on
    the focused one; wrong password, then right. Then kill shellf while locked (from a TTY):
    **verify** MangoWC keeps the session locked and lets a new client take over (swaylock or a
    restarted shellf). If it unlocks, or refuses the takeover, stop: shellf must not be the
    locker on MangoWC until that is solved; write down what happened.
11. Idle and suspend: with `swayidle` calling `~/.config/swaylock/lock.sh`, idle locks and
    lid/suspend locks first within logind's `InhibitDelayMaxSec`.
12. Polkit (`lxqt-policykit`, styled via `qt6ct`) and the volume/brightness keys behave as on Hyprland.
    Check `pkexec true` opens `lxqt-policykit-agent` with the active `brut` palette and only one agent is running.
13. MangoWC externalized subsystems & live theme sync (when `shellf-session` configs are linked):
    - Reload MangoWC config (`SUPER+CTRL+R`) and verify no duplicate `swaync`, `lxqt-policykit-agent`, `swayidle`, or `awww-daemon` processes spawn.
    - Idle / `SUPER+L` / lid-close suspend locks immediately with `swaylock` styled to match the active scheme and inheriting the slightly blurred active `awww` wallpaper (`~/.cache/shellf/lock-wallpaper.png`) when set.
    - `notify-send` pops up on the left edge via `swaync` (brut stipple/critical markers) and `SUPER+N` toggles the `swaync` control center (`swaync-client -t -sw`).
    - Removable drive / LUKS unlock opens and mounts cleanly in `pcmanfm-qt` (`SUPER+E`) via `gvfs`/`udisks2`.
    - Toggling dark/light via the `theme` bar tile updates `shellf`, `swaylock` (next lock), `swaync` immediately (`swaync-client -rs`), `fuzzel`, and `qt6ct` (`pcmanfm-qt` / `lxqt-policykit` when newly opened; already-open Qt6 apps may need reopening); editing `presentation/ui/tokens.json` and restarting/reloading (`shellf ipc call shellf theme sync`) regenerates the external configs automatically.
14. Exit MangoWC: shellf stops with the session (the unit is PartOf graphical-session.target),
    or, if it ran from autostart, exits with the compositor; nothing is left running
    (`pgrep -a qs`).

Record the outcome per step in this file (date, MangoWC version), and move anything that
failed into requirements' open questions or a fix.

**Tier C:** nothing MangoWC-specific; the primary-target timing checks below apply to whichever
compositor is in use.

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
*Done in Stage 2:* the `live` branch and worktree (at `b34fe24`, then promoted), and the unit
copied in. Desktop session setup is now handled by `install.sh` (`install.sh --dev` on a dev machine).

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

