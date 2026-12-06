# Architecture

Status: **MangoWC-first externalized session, `brut` default skin, `awww` wallpaper switcher,
unified theme sync**: core persistent shell chrome (bar, workspaces/tags, launcher, quick
controls, clock/calendar, tray, wallpaper switcher with blurred `awww` lockscreen cache,
light/dark theme toggle regenerating `qt6ct`/`swaylock`/`swaync`/`fuzzel`, cheat sheet
`SUPER + /`). Notifications (`swaync`), polkit (`lxqt-policykit`), removable drives
(`pcmanfm-qt` + `udisksctl`), and session lock (`swaylock`) are externalized by default in
`session/config/shellf/.config/shellf/config.json`, while remaining built-in for Hyprland
and standalone setups.

## Layers
```
services (UPower, NM, PipeWire, compositor IPC, ...)  ← wrapped, never reimplemented
   │  Quickshell service modules / Process fallback
model/        state machines, bounded waits, no visual types
   │  plain values
contract/     per component: level, state, label, detail, actions (pure derive())
   │  Contract objects only
presentation/ debug/ (plain text, always present), plain/, and skins/ (brut is default)
```
Rules:
- `presentation/` imports nothing from `Quickshell.Services.*`, `Quickshell.Networking`,
  `Quickshell.Hyprland` or `Quickshell.WindowManager`, and nothing from `model/`. It
  receives Contract objects from `shell.qml` and reads only those. Both rules are checked
  mechanically (see validation).
- The logic that maps a model to a contract is a pure `derive(input, cfg)` function
  taking plain values, so it can be unit-tested without services or a compositor.
- Pure logic lives in `.mjs` ES modules with no `Qt.*` calls and no QML imports. The
  same file is loaded by QML (`import "derive.mjs" as D`) and by `node --test`.
  Verified both ways, including a relative `import` between two `.mjs` files (see API notes).
- `model/` holds no `Item`s or windows. `Timer`, `Process` and service singletons are fine.
  Model files use `Scope` as their root and `LazyLoader` (not the visual `Loader`).
- **Qt 6.12's QML engine rejects object spread** (`{ ...x }`) in `.mjs`, though node
  accepts it. Use `Object.assign`. Array spread is fine. `tests/static.sh` greps for it.

## Directory layout
```
shell.qml                     top-level wiring: Config, Services, ShellContracts, Variants(screens) → Bar,
                              overlay hosts, ShellIpc
ShellIpc.qml                  IpcHandler "shellf" (dump, invoke, popover, powerMenu, key, launcher,
                              cheatsheet, lock, lockCheck, bar, theme, quit)
config/
  Config.qml                  FileView (text) → parse.mjs, last-good, `values` + `status`
  parse.mjs                   pure: JSON text → {config, errors}, per-key defaults
  defaults.mjs                every key with its default (one source for QML and node)
model/
  Services.qml                all shared service models instantiated in one Scope
  ClockModel.qml              SystemClock (minute precision)
  BatteryModel.qml            UPower.displayDevice
  NetworkModel.qml            Networking singleton
  TrayModel.qml               SystemTray (SNI watcher + host), one bounded busctl probe, act()
  AudioModel.qml              default sink: Quickshell PipeWire; wpctl fallback; act()
  BrightnessModel.qml         brightnessctl (bounded) + `udevadm monitor` for changes; act()
  ProfileModel.qml            power-profiles-daemon: busctl probe, then PowerProfiles; act()
  PowerModel.qml              session actions via loginctl/systemctl, confirm step, dry run; act()
  BluetoothModel.qml          BlueZ: busctl probe, then Quickshell.Bluetooth; act()
  StorageModel.qml            UDisks2 via gdbus call + gdbus monitor (backoff); actions; unlock via udisksctl stdin
  gvariant.mjs                pure: GVariant text (gdbus output) → JS values
  LockModel.qml               the session lock's state machine: PAM, faillock, marker, fallback, caps
  faillock.mjs                pure: faillock.conf and `faillock --user` output → attempts left, lockout end
  udisks.mjs                  pure: managed objects → removable volumes; error text → reason
  LayoutModel.qml             Hyprland general:layout via hyprctl getoption / eval; act()
  WallpaperModel.qml          awww wallpaper switcher (FolderListModel, awww query/img/clear) + lib/sync-lock-bg.sh
  lib/sync-lock-bg.sh         caches slightly blurred lock-wallpaper.png in $XDG_CACHE_HOME/shellf via ffmpeg (bounded, idempotent)
  ThemeModel.qml              light/dark scheme toggle + startup/reload external theme regen (externalThemes.mjs + sync-theme.sh)
  externalThemes.mjs          pure: renders qt6ct, swaylock, rofi, waybar, mango, and hypr configs from tokens.json for gen-themes & runtime sync
  lib/sync-theme.sh           syncs qt6ct.conf, swaylock/config, rofi, waybar, mango/colors.conf, and hypr/colors.lua (+ --regen atomic update); no-ops if absent
  LauncherModel.qml           the launcher: DesktopEntries + desktop-keys.sh, open/query/launch
  apps.mjs                    pure: desktop-keys output → keys; OnlyShowIn/NotShowIn/TryExec filter
  lib/desktop-keys.sh         reads the three keys DesktopEntries doesn't expose (bounded)
  PolkitModel.qml             Quickshell PolkitAgent + request deadline, helper-failure stop,
                              outcome, registration deadline, cancels flows Quickshell drops
  NotificationModel.qml       Quickshell NotificationServer + popups, dnd, history cap,
                              name owner (busctl status; dbus-monitor NameOwnerChanged)
  markup.mjs                  pure: body markup → b/i/u + escaped text; icon fields
  compositor/
    Compositor.qml            the workspace model: probes, picks an adapter (LazyLoader),
                              re-exposes its `value`; kind "none" → unavailable
    HyprlandAdapter.qml       Quickshell.Hyprland
    ExtWorkspaceAdapter.qml   Quickshell.WindowManager (ext-workspace-v1): MangoWC, Sway
    FixtureAdapter.qml        tests only: workspaces from SHELLF_WORKSPACE_FIXTURE (Stage 10d)
  normalize.mjs               pure: raw service values → normalized model values
  levels.mjs                  pure: level ranges, stepTarget() (Stage 10c)
  lib/Deadline.qml            single-shot bounded-wait helper (Timer, no polling)
  lib/Command.qml             one bounded command: run(argv, cb), SIGTERM/SIGKILL on deadline
  lib/LatestWins.qml          coalesces level writes: one in flight, the newest waiting (Stage 10c)
  lib/Tool.qml                a hand-off program: one `command -v` probe, launch() via ScopedLaunch
  lib/ScopedLaunch.qml        the one way programs are started: scoped-launch.sh, bounded, errors reported
  lib/scoped-launch.sh        systemd-run --user --scope --slice=app.slice --unit=app-shellf-<name>-<rand>
contract/
  ShellContracts.qml          all shared Contract instances derived from Services
  Contract.qml                base type: level, state, label, detail, actions, handler,
                              invoke() (shape.validate, then handler.act), snapshot()
  shape.mjs format.mjs        common shape, shared states, action(), validate(); date tokens
  level.mjs                   pure: the hidden `set {percent}` action and its validate() (Stage 10c)
  clock.mjs battery.mjs network.mjs workspace.mjs config.mjs tray.mjs
  volume.mjs (volume + microphone) brightness.mjs power.mjs
  bluetooth.mjs storage.mjs layout.mjs launcher.mjs
  fuzzy.mjs                   pure: the launcher's fuzzy matcher and ranking
  notifications.mjs polkit.mjs                     pure derive() (+ tray, polkit validate())
  <Name>Contract.qml          one per component; TrayContract and PolkitContract keep their own validate()
presentation/
  Bar.qml                     PanelWindow per screen: the bar host. Regions from the skin's layout, the
                              region protocol, the skin's popover (by URL); thickness/ground from the skin
  ExpansionState.qml          in-bar expansion state machine, animations, and 500 ms widen deadline
  ExpandedPanel.qml           in-bar expanded shadow, growing panel, look frame, and PopoverCore
  SkinHost.qml                appearance.skin → the active skin: manifest, modules, files, data; fallback chain
  BackgroundHost.qml          the skin's background surface (Background layer), only if the skin provides one
  common/skinmanifest.mjs     pure: manifest and layout validation, resolveChain(), barGeometry()
  common/regions.mjs          pure: default region rects (the old Column's rules), layout order, expand()
  common/Transitions.qml      the transition hooks (workspaceChanged, compactChanged, popover…, lock…)
  common/transitions.mjs      pure: workspace change direction (shortest way round, ties clockwise)
  debug/DebugItem.qml         generic: any Contract as text; click/right-click/wheel by action roles
  common/PopoverCore.qml      the popover's behaviour, an Item for any window, contract and look (Stage 10c)
  common/PopoverBehavior.qml  its layer-surface host (no colours, sizes, skins)
  common/LevelSlider.qml      a level slider's behaviour for contracts with `set` (no look)
  common/FrameMeter.qml       frames per window for the idle test (on with SHELLF_FRAME_METER=1)
  common/FrameProbe.qml       one per shell window: counts its frameSwapped into FrameMeter
  common/shadow.png           the 9-slice drop shadow (scripts/gen-shadow.mjs)
  common/popover.mjs          pure: rows, focus after a list change, reasons, height, placement, anchor rect
  common/SurfaceView.qml      loads a window's view (skin → plain → debug), says which and why (Stage 10d)
  common/SecretField.qml      the host's text field over a view's slot; QueryField.qml: the same, not secret
  common/SecretDialog.qml     the polkit and storage-unlock host: window, keys, field, handle
  common/qmldir               the types in common/ (FrameMeter a singleton), for qmllint
  debug/DebugPopover.qml      the debug look of the popover: geometry numbers and delegates
  debug/TrayDebug.qml         tray: icons and clicks (the generic view can't show either)
  plain/Skin.qml              the plain skin's data (files.data): tokens-<scheme>.json + icons.json; ok/error; bar
  plain/skin.mjs              pure: rules → icon/tint/text, popover lines and meter, token check
  plain/PlainItem.qml         generic plain bar item; PlainPopover.qml (the plain look); TrayPlain.qml
  PolkitDialog.qml            the polkit dialog's host while a request is open (view: the skin's, plain's or debug's)
  StorageUnlock.qml           the storage unlock's host while a prompt is open (Stage 10d split, as polkit)
  LockScreen.qml              WlSessionLock (always there) bound to the lock contract; the lock skin's view by
                              URL (plain: LockPlain) or debug/LockDebug per screen; the unlock hold
  LauncherWindow.qml          the launcher's host while open (keys, query field, selection) and its outside-click catcher
  NotificationPopups.qml      the popups' host at the bar's edge: stack, placement, every click; the view is one card
  DismissSurface.qml          shared top-layer outside-click catcher (popovers, launcher, cheat sheet)
  CheatsheetWindow.qml        SUPER+/ keybind cheat sheet overlay (LazyLoader, keybinds.mjs)
  modes.mjs                   pure: a component's presentation mode (as Bar.modeFor)
skins/brut/
  skin.json layout.json      manifest (default skin) and bar region order
  tokens.json tokens.mjs      brut tokens + pure checker/resolver; read by Brut.qml, gen-patterns, gen-themes, ThemeModel
  patterns/ fonts/            generated pattern tiles (scripts/gen-patterns.mjs) + vendored Germania One
  WorkspacePanel.qml TaskbarPanel.qml  expanded 3-column workspace tile grid & horizontal scrollable window cards
skins/plain/
  skin.json layout.json       the manifest (its QML is presentation/plain) and today's bar order
  tokens-dark.json            colors, spacing, radii, type sizes, icon sizes, popover (data)
  icons.json                  per component: icon rules, tint, text, hide, popover lines (data)
tests/
  static.sh                   layer/pure/rest checks, node tests, scripts test, qmllint count
  scripts/promote-rollback.sh promote/rollback in a throwaway repo
  headless/sni-item.py        a test SNI item (PyGObject) for the tray checks
  headless/notify-client.py   a scripted notification sender; logs ActionInvoked/NotificationClosed
  headless/polkit-authority.py a stand-in polkitd on a private system bus (refuses the real one)
  headless/vpointer.py        a wlr virtual pointer (raw Wayland wire protocol): real clicks headless
  live/scoped-launch-survives.sh  live only: a scoped launch survives a restart of its parent unit
  live/uptime-sample.sh       manual, read-only: the live shell's memory every 10 min into a CSV
  memory/measure.sh inner.mjs the one memory method: commits in their own headless Sway (Stage 10d)
  headless/stubs-handoff/systemd-run  records the scope request, runs the program (no real scopes)
  headless/stubs/             wpctl, brightnessctl (fake state); loginctl, systemctl (refuse)
  headless/udisks-fake.py     a fake UDisks2 on a private bus (every instance's storage back end)
  headless/stubs-handoff/     pavucontrol, kitty, fuzzel, xdg-open, blueman-manager (record launches)
  contract/ model/ config/    node tests (*.test.mjs)
  headless/run.sh driver.mjs  Tier A under headless Sway (see validation)
  skins/                      test skins (SHELLF_SKIN_DIRS): scene-stub and its variants; never installed
```
Every model and contract exposes one plain `value`/`out` object, so a binding re-derives
the whole contract on any change. Changes are event-driven and rare, so this is cheap.
One generic `DebugItem` satisfies "every component keeps a debug presentation". A component
gets its own debug file only if the generic view hides something it needs to show.

## Packaging (Stage 9; the session since session-setup)
- **An Arch package (PKGBUILD) for shellf:** pacman owns every installed file, so removal is
  exact and never touches anything unrelated; it never writes to a home directory, so config
  and state survive an uninstall; every dependency is in the official repositories.
- **The desktop around it** (docs/install.md): `shellf-session`
  (`dist/arch/session/PKGBUILD`), a meta-package with no files whose `depends=` is the
  desktop (AUR packages only in `optdepends=` and `aur.txt`); configs in `session/config/`
  linked by `install.sh` with `stow --no-folding`; system services in `session/system.md`.
  `install.sh` records each change in `$XDG_STATE_HOME/shellf-install/install.log` and
  `--remove` undoes only those. Dry run by default; no AUR without `--with-aur`.
- **Dev mode** (Stage 10e, `install.sh --dev`; docs/install.md): the session configs call only
  `shellf <subcommand>` on PATH, never a path inside a tree. `~/.local/bin/shellf`
  (`session/dev/`) runs the live worktree's `dist/shellf` with `SHELLF_ROOT` set, so the same
  configs serve a packaged and a development machine. `shellf lock` runs the tree's
  lock-cmd; `session-env.sh` fails on any path inside a tree.
- **Dependency policy:** shellf `depends` = what it can't start or run its core without
  (quickshell, qt6-declarative, dbus, systemd, pam, the shell utilities). `optdepends` =
  what it does without, showing a state or disabling an action, each with the model that
  degrades. `shellf-session` = the full set the desktop uses. `tests/scripts/deps.sh` maps
  every program, D-Bus service, QML import and runtime file of the shipped code to its
  package (`pacman -Qo`) and fails on an unlisted or a stale entry.
- `dist/install-tree.sh <src> <destdir>` is the one place that decides the layout:
  `/usr/share/shellf/` (the QML tree and `scripts/lock-cmd`), `/usr/bin/shellf` (`dist/shellf`:
  start, or `shellf ipc …` for this install), `/usr/lib/systemd/user/shellf.service`
  (`dist/arch/shellf.service`: ExecStart=/usr/bin/shellf), `/usr/share/doc/shellf/`.
- `dist/arch/PKGBUILD` packages the committed HEAD (`git archive`), never uncommitted files;
  version `r<count>.<hash>`. `scripts/build-package` runs makepkg on a temporary copy (makepkg
  rewrites the pkgver line). `dist/arch/shellf.install` prints the per-user steps: enable
  the unit; before removal disable it (the enable link is in the user's home); after removal,
  where config and state remain.
- The dogfooding unit (`dist/shellf.service`, installed in `~/.config/systemd/user`) has the
  same name and takes precedence over the packaged one (user search path, checked with
  `systemd-analyze --user unit-paths`), so a package installed on the development machine
  doesn't change what runs.
- `scripts/lock-cmd` asks the tree it lives in (`$(dirname $0)/..`): the live worktree or
  `/usr/share/shellf`.
- Config docs: `config/doc.mjs` describes every key; `scripts/gen-config.mjs` writes
  `docs/config.md` and the commented `dist/config.example.json` from it and `defaults.mjs`;
  static.sh fails when either is stale, and a unit test fails when a key has no
  description (or a description has no key). The config parser accepts `//` comments.
- Generated asset: `scripts/gen-shadow.mjs` writes `presentation/common/shadow.png` (Node's
  zlib only); static.sh fails when it is stale. `install-tree.sh` installs `*.png` (10c).
  `scripts/gen-themes.mjs` writes `qt6ct` (palette with QPalette `Accent` slot 21 + `palette(accent)` QSS),
  `swaylock`, `rofi`, `waybar`, `mango` (`focus_color` from `focusAccent`), and `hypr`
  (`active_border` from `focusAccent`) light/dark configs under `session/config/` from
  `skins/brut/tokens.json` (`--check` in `static.sh`), `install.sh` resolves absolute `qt6ct.conf`
  paths at stow time, and `ThemeModel.qml` re-renders and syncs them automatically via
  `externalThemes.mjs` + `lib/sync-theme.sh --regen` on `shellf` startup, restart,
  `config.json` scheme change, or `shellf ipc call shellf theme sync` (replacing changed
  managed files atomically without mutating stow targets, reloading/updating running
  MangoWC/Hyprland/waybar only outside dry-run, and running `systemctl --user try-restart lxqt-policykit.service`
  only when `qt6ct` files actually changed outside dry-run). Already-open Qt6 apps
  (`pcmanfm-qt`) may need reopening to pick up `qt6ct` palette changes.
  `org.freedesktop.impl.portal.Settings=gtk` is wired in `portals.conf` and `hyprland-portals.conf`
  (keeping `FileChooser=lxqt` and `Access=lxqt`) so `ThemeModel`'s `gsettings` `color-scheme`
  propagates to Chrome, Firefox, Electron, and Flatpak apps. `cliphist.service` runs
  `wl-paste --watch cliphist store`, relying on `wl-clipboard >= 2.3`'s native
  `CLIPBOARD_STATE=sensitive` protocol for `x-kde-passwordManagerHint` entries.
  `~/.config/swaylock/lock.sh` launches `swaylock` with the cached blurred
  `awww` wallpaper (`~/.cache/shellf/lock-wallpaper.png`) when present, falling back to `lockGround`.
  `storage.enabled: false` disables `StorageModel`'s UDisks2 monitor/UI when `pcmanfm-qt` +
  `udisksctl` handle removable drives.
- `tests/scripts/package.sh`: the layout (nothing outside /usr, no tests or dev scripts, nothing
  from `session/`, modes), the wrapper, lock-cmd, a real makepkg build whose files equal the
  layout, and a `shellf-session` build with no files and no AUR package in `depends`.
  `scripts/build-package --session` builds the meta-package (same versioning, `r<count>.<hash>`).
- `tests/scripts/install-sandbox.sh`: `install.sh --apply` twice, then `--remove --apply`
  twice, in a throwaway HOME with stubbed sudo, pacman, systemctl and yay and the real stow.

## Contract shape (common)
| field | type | meaning |
|---|---|---|
| `state` | string | component-specific, plus the shared states `loading`, `absent`, `unavailable`, `error` (below) |
| `level` | `normal` \| `notice` \| `warning` \| `critical` | how loudly the presentation may speak |
| `label` | string | shortest glanceable text (what the debug bar prints) |
| `detail` | object | named fields below; always has `error` (string, empty unless `state` is `error` or `unavailable`) |
| `actions` | list of `{id, label, enabled, arg?, role?, closes?, reason?}` | invoked via `contract.invoke(id, arg)`; see "Actions" below. Clock, connectivity and config have none |

Shared states, which never overlap:
- **`loading`**: started, with no usable answer yet. This includes startup emptiness: the
  Hyprland singleton is null before its first IPC round trip, UPower `ready` is false
  before `GetAll`, and NM devices are empty before NM answers. It is bounded by
  `deadlines.serviceReadyMs`.
- **`error`**: the deadline passed while the model was still `loading` (`"<service> did not
  become ready within N ms"`), or the service answered with something unusable, or an IPC
  call failed. If real data arrives later, the model recovers to it.
- **`unavailable`**: the back end positively reports that it isn't there. Examples: NM
  backend `None`, or no supported compositor detected. *Limitation:* Quickshell's UPower
  module can't tell "UPower missing" from "UPower slow", so a missing UPower shows as `error`
  after the deadline.
- **`absent`**: the back end works, but the thing isn't there. Examples: no laptop battery,
  or no Wi-Fi or wired device.

A component never shows blank. Each of these states has its own `label`.

### Actions (Stage 3a)
An action is `{ id, label, enabled, arg?, role?, closes?, reason? }`. `arg` is the exact
argument a plain press sends, so one id can be listed several times (`step` +5 and −5,
`activate` for slots 1..N). The hints let any presentation drive a component without
knowing it: `role` is `primary` (a click on the bar item), `up`/`down` (wheel notches and
arrow keys), `open`/`dismiss` (run when a popover opens/closes); `closes` says a popover
should close after it; `hidden` means no button (only its role runs it: network scanning);
`reason` says why it is disabled.
- **One path in:** `contract.invoke(id, arg)` runs the pure `shape.validate()` (the call must
  match a listed action, id and argument exactly, and it must be enabled), and only then the
  model's `act(id, arg)`. The tray keeps its own `validate()`: its arguments are per item and
  per click. IPC `invoke` and every click and key go through the same function.
- **Failures after acceptance** (a command that exits non-zero, a deadline) come back as
  contract state: `detail.lastError` and level `notice`, or state `error` if the reading
  itself failed. Readings with no event source (the wpctl fallback, brightnessctl) offer a
  `retry` action in `error`.
- **Bounded commands:** `model/lib/Command.qml`. One run at a time per instance, deadline
  `deadlines.processMs`, SIGTERM then SIGKILL after 1 s. Every argv goes through
  `sh -c 'command -v "$1" || exit 127; exec "$@"'`, so a missing program is exit 127 and
  "<name>: not installed" in the contract. Without it, `Process` only logs a warning and
  never emits `exited` (FailedToStart, process.cpp 0.3.2). `busy` is "a callback is
  pending", not `Process.running`: Process emits `runningChanged` after `exited`, so a
  binding on `running` still reads true inside the callback and a chained run is refused
  (seen in the smoke run: the wpctl `inspect` after `get-volume` never started).
- **Dry run:** `SHELLF_DRY_RUN=1` or `dryRun: true` (top level; Stage 3a had it under
  `power`). Every action on a system service the tests can't stub is logged and recorded
  (`detail.last`), never done: session actions, power profile, Wi-Fi on/off and
  connect/disconnect, Bluetooth power and connect/disconnect, layout. The power label reads
  `dry`, so the mode shows on the bar. The harness forces it for every instance. Tools that
  can be stubbed by `PATH` (wpctl, brightnessctl, hand-offs) aren't dry-run; storage acts
  on the fake UDisks2 in tests.
- **Hand-offs** (`lib/Tool.qml`): a program probed once with `command -v`, enabled only if
  found, started through `ScopedLaunch` (Stage 6, below). `apps.terminal` (default `["kitty"]`) is
  an argv prefix for terminal programs: nmtui, bluetoothctl.

### Volume (Stage 3a)
- **Back end:** `Pipewire.defaultAudioSink` with a `PwObjectTracker`; `audio.volume` (0–1,
  can exceed 1) and `audio.muted` are written directly. Events, no polling.
- **Fallback:** if Quickshell's PipeWire isn't ready by `serviceReadyMs` (it connects once at
  start and doesn't retry: an ERROR line and `ready` false, probed with a bogus
  `PIPEWIRE_REMOTE`), `wpctl get-volume`/`inspect`/`set-volume`/`set-mute` on
  `@DEFAULT_AUDIO_SINK@`, bounded. Read once, and again after each action, so outside
  changes aren't seen in that mode (`detail.backend` says which is in use).
- **States:** `loading`, `ok`, `muted`, `absent` (PipeWire ready, no default sink), `error`
  (neither path works; the message names both). **Label:** `47%`.
- **Fields:** `percent`, `muted`, `sink` (description), `sinkName`, `backend`, `lastError`.
- **Actions:** `toggleMute` (primary), `step {delta: ±volume.step}` (up/down; a step up never
  lowers a level above 100 %, a step down clamps to 100 %), `openMixer` (launches
  `pavucontrol` detached; enabled only if `command -v pavucontrol` found it at start;
  **not installed on the Inspiron**), `retry` in `error`.
- **Exact level (Stage 10c):** `set {percent}`, hidden, role `set`, listed last; enabled only
  while the reading is usable (`ok`/`muted`). `detail.setMin`/`setMax` (0/100) give the range
  it takes; `contract/level.mjs` validate() accepts only an integer in it (no fixed argument
  to match, so the exact check can't), every other action is checked exactly as before. IPC
  `invoke volume set '{"percent":40}'` goes the same way. `step` and `set` end in one model
  path, `setPercent()`; step's target is `model/levels.mjs` `stepTarget()` (today's rules,
  node-tested against the old formula over every level and delta).
- **Coalescing** (`model/lib/LatestWins.qml`): at most one write in flight, only the newest
  target waiting, older ones dropped. PipeWire: one property write per event-loop turn (the
  write reports no completion). wpctl: one `set-volume` run at a time, then one re-read.
  Measured with a stub whose writes take 8 s: 50 sets during one write → 2 writes, the last
  value applied.

### Brightness (Stage 3a)
- **Back end:** `brightnessctl -m --class=backlight info` and `… -d <device> set N%`, bounded.
  Changes from elsewhere (keys bound in hyprland.lua) arrive through a long-running
  `udevadm monitor --kernel --subsystem-match=backlight`: the kernel emits a `change` uevent
  on every sysfs brightness write (`backlight_device_set_brightness` →
  `backlight_generate_event`), and each line triggers one re-read (a change during a read
  queues one more). No polling. Without udevadm, `detail.live` is false and it re-reads
  only after its own actions.
- **States:** `loading`, `ok`, `unavailable` ("brightnessctl is not installed", or no
  backlight device), `error` (+ `retry`). **Label:** `23%`.
- **Actions:** `step {delta: ±brightness.step}` (up/down), floor **1 %** so the panel never
  goes black. No primary: a click opens the popover.
- **Exact level (Stage 10c):** `set {percent}` as for volume, range 1–100 (the floor holds
  for set too); one `brightnessctl set N%` in flight, the newest target waiting, one re-read
  after (the uevent watch also reports each write). Same 50-set measurement: 2 writes.

### Power profile and estimate (on the battery contract, Stage 3a)
- `ProfileModel`: Quickshell's `PowerProfiles` can't say whether power-profiles-daemon
  exists; it only logs. So one bounded `busctl --system get-property
  org.freedesktop.UPower.PowerProfiles … ActiveProfile` first. "Not provided by any .service
  files" → `absent`; other failures → `error`; success → the singleton is loaded (LazyLoader).
- Battery `detail` gains `timeText` (`2h 05m left`, `40m to full`), `profileState`,
  `profile` (`power-saver`/`balanced`/`performance`), `profiles`, `profileError`.
- **Actions:** `setProfile {profile}` per available profile (the current one disabled). They
  exist whatever the battery state, so a machine with no battery still gets them.
- *Unverified:* before PowerProfiles' first `GetAll` returns, `profile` may read its default
  for a moment.

### Power (Stage 3a)
- **Commands** (logind, the standard service): lock → `loginctl lock-session <display
  session>`; logout → `loginctl terminate-session <display session>`; suspend, reboot,
  poweroff → `systemctl <verb>`. shellf runs as a user unit outside any logind session (no
  `XDG_SESSION_ID`; cgroup `user@1000.service/app.slice`, checked on the live instance), and
  `loginctl lock-session` with no id locks "the session of the caller" (loginctl(1)). So the
  display session is looked up first: `loginctl show-user "$(id -un)" -p Display --value`.
- **Confirm:** `logout`, `reboot`, `poweroff` set `pending`. The contract then lists only
  `cancel` (role `dismiss`, first) and `confirm`. It expires after `power.confirmMs` (10 s),
  and closing the popover cancels it. `lock` and `suspend` run at once.
- **States:** `idle`, `confirm`, `running`, `error` (`detail.error` = the command's stderr;
  actions stay enabled). **Label:** `pwr`, `dry` in dry run, `reboot?` while confirming.

### Network actions (Stage 3b)
- **Back end:** `Quickshell.Networking`. `Network.connect()` uses NetworkManager's saved
  settings, so only `known` networks connect directly (network.cpp: `requestConnect`);
  `connectionFailed(reason)` gives `detail.lastError` (`connect X: NoSecrets`, etc.).
- **detail.networks:** one entry per SSID (the strongest access point), hidden networks
  dropped, sorted connected → known → signal: `{name, connected, known, signal, secure, state}`.
  The connection fields of Stage 1 are unchanged.
- **Actions:** `toggleWifi` (dry), `disconnect {name}` (current), `connect {name}` (known),
  `setup {name}` (new: `nmtui connect <ssid>` in the terminal, which asks for the
  password), `nmtui`, and hidden `scan {on}` with roles `open`/`dismiss`: the Wi-Fi device
  scans (`scannerEnabled`) only while the popover shows the list. Up to 10 networks listed.

### Bluetooth (Stage 3b)
- **What 0.3.2 offers** (types file, source): `Bluetooth.defaultAdapter` (`enabled` rw →
  BlueZ `Powered`; `state` Disabled/Enabled/Enabling/Disabling/Blocked; `discovering`,
  `pairable`; `devices`), `BluetoothDevice` (`name`, `address`, `paired`, `connected`,
  `state`, `battery` 0–1 with `batteryAvailable`; `connect()`, `disconnect()`, `pair()`,
  `cancelPair()`, `forget()`). No pairing agent: pairing that needs a PIN or confirmation
  has nowhere to ask, so pairing is a hand-off.
- **Readiness:** Quickshell only logs when BlueZ is missing, so one bounded `busctl --system
  status org.bluez` goes first; failure → `unavailable` ("bluetooth.service is not
  running"). With BlueZ but no adapter by `serviceReadyMs` → `absent`.
- **States:** `off`, `on`, `connected` (label: the device name, or `bt N`), `blocked`
  (rfkill; power toggle disabled with "rfkill unblock bluetooth"), plus the shared ones.
- **Actions:** `togglePower` (dry), `connect`/`disconnect {address}` for paired devices
  (dry), `pair` → `blueman-manager` if installed, else `bluetoothctl` in the terminal.
  **The Inspiron's adapter is rfkill-blocked** (seen live), so power can't be toggled there.

### Microphone and output choice (Stage 3b)
- `AudioModel { source: true }` is the default source; it derives through `volume.mjs` as
  contract `microphone` (mute on click, ±step on the wheel, wpctl fallback on
  `@DEFAULT_AUDIO_SOURCE@`).
- Both list hardware nodes in their direction (`Pipewire.nodes`: `audio`, not `isStream`) as
  `detail.devices`, with `setDevice {name}` writing `Pipewire.preferredDefaultAudioSink` /
  `…Source`. PipeWire path only: the wpctl fallback has no node list.
- `set {percent}` (Stage 10c) as for volume, on the default source (`@DEFAULT_AUDIO_SOURCE@`
  in the wpctl fallback); its own coalescing (one model per direction).

### Battery charge limit (Stage 3b)
`detail.chargeLimit`: `/sys/class/power_supply/<laptop nativePath>/charge_control_end_threshold`
read once with a FileView (Inspiron: 90), null if the driver has none. Firmware config,
read-only here.

### Layout (Stage 3b + Hyprland per-workspace & MangoWC)
- **Hyprland:** Read `hyprctl -j activeworkspace` (`tiledLayout`, falling back to `hyprctl -j getoption general:layout` if absent) at start, after a set, and on `configreloaded`/workspace/monitor focus events. Set per-workspace via `hyprctl eval 'local w = hl.get_active_special_workspace() or hl.get_active_workspace(); ... hl.workspace_rule({ workspace = sel, layout = "<name>" })'` in Lua mode (or `hyprctl keyword workspace <sel>, layout:<name>` in legacy mode), checked by reading back. Names come from `layout.cycle` (default `["dwindle", "scrolling"]`), validated as lowercase letters and underscores.
- **MangoWC:** Detected when `kind === "ext-workspace"` and `MANGO_INSTANCE_SIGNATURE` is set. Reads layout symbols from `mmsg get layouts` and current layout from `mmsg get all-monitors`, follows live changes via `Monitor` on `mmsg watch all-monitors`, and sets via `mmsg dispatch setlayout,<name>` using `layout.mangoCycle` (default `["tile", "scroller"]`).
- **Other compositors:** `unavailable` ("layout switching requires Hyprland or MangoWC"). A left-click cycles to the next layout (`primary`); right-click expands the panel.

### Storage (Stage 7; UDisks2)
- **Back end:** UDisks2, wrapped, not reimplemented; our own mount policy (udiskie was
  evaluated and declined: it would open its own LUKS dialog on plug-in, send duplicate
  notifications, and launch the file manager from its own process; see requirements).
- **Reading:** `gdbus call … org.freedesktop.DBus.ObjectManager.GetManagedObjects` (gdbus's
  `--timeout 3`, Command's `processMs`), parsed by `model/gvariant.mjs` (GVariant text: tuples,
  dicts, arrays, variants, typed scalars, `b'…'` bytestrings; throws on anything else, which
  becomes an `error` state). `model/udisks.mjs` `volumes()` keeps a block that has a
  filesystem or is a LUKS container, on a drive that is removable, has removable media, is
  ejectable or sits on usb/sdio/ieee1394, and has neither `HintIgnore` nor `HintSystem`. A
  cleartext device is never its own entry: it shows through the container it opens.
  Partition tables, swap and loop devices (no drive) are left out. Kind, for the icon: usb
  (stick), sd, disk (external, not removable media), optical, other (phone icon). Reads
  coalesce (one in flight, one queued). This laptop: 9 objects, parsed in 4 ms; no
  volume shown (the internal disk's partitions carry HintSystem; the DVD drive is empty).
- **Monitor:** `gdbus monitor --system --dest org.freedesktop.UDisks2`, long-lived. Any line
  after its header (a signal, or the name changing owner when udisksd restarts) triggers a
  read; the start triggers one too, for anything between the last read and the
  subscription. If it exits it is restarted after 1, 2, 4 … 60 s (the backoff starts over
  only after a 30 s run), `detail.monitor` is `restarting` with the exit code and stderr
  (level notice) until it is back; without gdbus it is `absent` and the whole contract
  `unavailable`. Single-shot timers only. `busctl monitor` can't be used: BecomeMonitor on
  the system bus needs root (seen: "Access denied").
- **Actions** (each `gdbus call … --timeout 120`, Command at 125 s: an authentication prompt
  waits on you): `mount`/`unmount` (Filesystem, on the cleartext device for LUKS), `lock`
  (unmount first if mounted, then Encrypted.Lock), `remove` = safely remove: unmount every
  mounted filesystem on the same drive, lock every unlocked container, then Drive.PowerOff
  (or Drive.Eject if the drive can't power off), stopping at the first failure; `open`:
  xdg-open on the mountpoint through ScopedLaunch. One action at a time; while it runs the
  others are disabled with "busy: <action> <volume>". A failure's reason
  (`udisks.mjs` `reason()`: "busy: a program still has files open on it", "not authorized
  …", "wrong passphrase", else UDisks2's own message) goes into `lastError` and that
  volume's section (level notice) until the next action. Authorization, when UDisks2's
  polkit rules ask for it, is the session agent's (hyprpolkitagent): the calls don't set
  `auth.no_user_interaction` (*inference*: udisksd then lets polkit prompt; Tier B).
- **Unlock:** our dialog (`StorageUnlock.qml` → `debug/StorageUnlockDebug.qml`,
  `plain/StorageUnlockPlain.qml`; Overlay, keyboard Exclusive; Enter unlocks, Esc cancels,
  Tab moves; a wrong passphrase clears the field and says so; the field is cleared only
  when the prompt's state changes, not on every re-derive). The passphrase goes to
  `udisksctl unlock --object-path … --key-file /dev/stdin` on its **stdin** (Command's new
  `input`: written once the process has started, then stdin closed), never on a command line
  (`/proc/<pid>/cmdline` is readable by your other processes). `storage.mjs` `validate()`
  checks it without echoing it. On success the cleartext filesystem is mounted. A prompt
  whose volume disappears closes. LUKS is never unlocked automatically.
- **Automount** (`storage.automount`, default false): a volume that appears while running
  (never on the first read), unencrypted, not mounted, with UDisks2's `HintAuto`, is
  mounted once.
- **Contract `storage`:** `loading | unavailable | error | empty | ok`. `detail.volumes`
  (with `sizeText`, `status`, `busy`, `error`), `detail.sections` (one per volume:
  "label · size (LUKS)", its status, what's running, its error), `detail.unlock`,
  `detail.monitor`/`monitorError`, `lastError`, `automount`. Actions carry
  `{key}` and their section; `unlockSubmit {key, passphrase}` / `unlockCancel` are hidden.
- **Bar objects:** `plain/StoragePlain.qml` / `debug/StorageDebug.qml` (registered like the
  tray's): one object per volume, icon by kind (media-removable, media-flash,
  drive-harddisk-usb, media-optical, phone), LUKS framed with a padlock badge (closed,
  notice color: locked; open: unlocked); unmounted ones dimmed, a busy one faded, one
  whose last action failed in a warning frame. Click opens the storage popover. With none,
  or on error, the generic item (hidden when empty).
- **SHELLF_STORAGE_BUS** (a D-Bus address) replaces the system bus for all of the above
  (and `DBUS_SYSTEM_BUS_ADDRESS` for udisksctl): the tests' fake UDisks2.
- **Cost** (Inspiron, headless Sway, a dev instance reading the real UDisks2, settled 45 s):
  shellf RSS 275.0 MB / PSS 117.4 MB (within noise of Stage 6x's 279.0 / 121.4). The one
  `gdbus monitor` child: RSS 8.4 MB, PSS 0.75 MB (nearly all shared GLib libraries), 0 CPU
  ticks over a further 60 s idle. It replaces two children (udevadm monitor, findmnt
  --poll). The fake's plug-to-contract latency: 73 ms.

### Session lock (Stage 8)
- **Rule: fail locked.** Nothing unlocks except PAM returning Success in the model. There is
  no unlock action in the contract; the presentation binds `WlSessionLock.locked` to
  `detail.wantLocked`, and a static check makes sure it never unlocks by itself.
- **Model** (`model/LockModel.qml`): unlocked → locking (`lock()`) → locked (the presentation
  reports the compositor's grant, `secured {ok: true}`) → checking (submit) → unlocked |
  wrong | lockedOut | error. A lock not granted within 3 s, refused, or lost (`secured {ok:
  false}`) hands over to `lock.fallback` (default `["swaylock"]`) through ScopedLaunch and
  says so in `lastError`; it never carries on unlocked.
- **PAM:** `PamContext` with the `login` service in /etc/pam.d (what swaylock's own PAM file
  includes, faillock and all). Started only on Enter, the prompt answered at once, run to
  its result: typing, clearing and Esc never touch PAM, so only a submitted wrong password
  counts as a failed login. `abort()` is never used. PAM's other messages (faillock's "The
  account is locked …", "(1 minute left …)") are shown, every line of the conversation. A
  second prompt (not in the login stack) becomes the field's prompt. Preflight: shellf
  refuses to lock (`refused: …`, so lock_cmd runs swaylock) when the PAM service file isn't
  readable.
- **faillock** (`model/faillock.mjs`): `faillock --user $USER` (bounded; the user's own tally
  file is readable) plus faillock.conf (here all defaults: deny 3, fail_interval 900,
  unlock_time 600) give the failures in the window, attempts left ("2 attempts left before a
  10-minute lockout") and the lockout end. During a lockout submit is disabled ("Locked out
  until 14:32"); a single-shot timer ends it, then the tally is read again. The count
  includes failures from sudo and other logins, as faillock's own does.
- **Marker** `$XDG_RUNTIME_DIR/shellf/locked` (tmpfs; `SHELLF_RUNTIME_DIR` overrides it and the
  harness always sets it): written on lock. Since Stage 10c it is removed only when the
  presentation reports that the compositor's lock has gone (`released`, a hidden action,
  enabled while `releasePending`, which the model sets before it turns `unlocked`): so it
  survives a held unlock, and a crash during the hold leaves it and the next start locks
  again. Nothing else removes it (the old 5 s fallback is gone): a lost report fails locked.
  A shellf that starts and finds
  it locks again at once, before the config is read, taking the abandoned lock over
  (Hyprland: `misc:allow_session_lock_restore`, set in the owner's config); without PAM it
  starts the fallback instead. `scripts/promote` and `scripts/rollback` refuse while it
  exists.
- **Entry points:** all through `logind` (`loginctl lock-session`) and `swayidle` (`lock` and
  `before-sleep`): SUPER+L, idle, and sleep/lid close. On MangoWC `swayidle` runs
  `~/.config/swaylock/lock.sh` directly (immediate lock, cached blurred `awww` wallpaper when
  available); on Hyprland it runs `shellf lock || ~/.config/swaylock/lock.sh` (`scripts/lock-cmd`
  waits up to 1 s for `shellf lock` and confirms within `SHELLF_LOCK_TIMEOUT_MS`, default
  `2000` ms, on `locking`/`already`). In-shell lock also falls back on missing PAM / refused lock.
- **Caps lock:** on Hyprland `hyprctl devices -j` (main keyboard `capsLock`), read at lock
  and 150 ms after a Caps Lock press; everywhere, inferred from typed letters (a capital
  without Shift, or a small letter with it).
- **Presentation** (`LockScreen.qml`): `WlSessionLock` is always instantiated (destroying it
  while locked leaves the session locked with no client). One `WlSessionLockSurface` per
  screen: time and date on each; the field, caps indicator, wrong/attempts, lockout, errors
  and PAM's messages on the focused output (or the first). Enter submits, Esc clears the
  field. It reads only the lock and clock contracts; popups are suppressed while locked (the
  compositor hides every other surface anyway). Locking closes popovers and the launcher. A
  reload or a takeover finds the lock already secure: the presentation reports that when the
  model asks (`locking`), not only on `secureChanged`.

### Launcher (Stage 6)
- **Data:** Quickshell's `DesktopEntries.applications` (chosen over Elephant; see
  requirements). It scans the XDG application dirs on a thread, watches them (100 ms
  debounce), masks `Hidden=true`, leaves out `NoDisplay=true`, strips `%f`/`%u` field codes
  and exposes `runInTerminal` and desktop actions. It does **not** expose `OnlyShowIn`,
  `NotShowIn` or `TryExec`, so `model/lib/desktop-keys.sh` reads just those (awk over the
  same dirs, in XDG order; `command -v` for TryExec). It runs at start and whenever the
  list changes, one run at a time, bounded by `processMs`. `model/apps.mjs` applies them
  against `$XDG_CURRENT_DESKTOP` (exact names, per the spec); the first file per id wins,
  as in Quickshell. While a re-read is pending, ids the keys don't know yet are held back,
  so a new `OnlyShowIn=XFCE` file never flashes into the list. If the script fails, the
  list is shown unfiltered and `filterError` says so (level notice). This machine: 38
  apps, the script 93 ms.
- **Contract `launcher`:** state `loading | closed | open`. The bar button toggles (primary
  `open` while closed, `close` while open). While open, `detail.results` is the ranked
  list (`contract/fuzzy.mjs`, at most 50), so a presentation only lists it. Actions:
  `query {text}` (free text up to 200 characters, its own check in `launcher.mjs`
  `validate`), `launch {id}` / `launch {id, action}` for every listed app and desktop action
  (exact, hidden), and `external`: apps.launcher (fuzzel), disabled with a reason if
  missing. `lastError` (a failed launch) and `filterError` raise the level to notice.
- **Ranking** (`fuzzy.mjs`, pure, unit-tested; tiers since Stage 6x): fields are tiers,
  not weights. Per query word, a contiguous match (exact 1000, prefix 900, word-start
  substring 800, substring 600) ranks by field first: Name > GenericName > Keywords > the
  Exec name; only then by how well it matched. So a Name match always beats a keyword-only
  one, and an Exec name never beats a Name prefix. Subsequence matches ("ffx" → Firefox,
  1–499) rank below every contiguous match, in the same field order (*choice:* otherwise a
  stray letters-in-order name match would beat kitty's "Terminal emulator" for "term").
  Comment isn't matched. Every word must match; per-word keys add up. The Exec name
  (`apps.mjs` `execName`) skips VAR=value, options, `--` and wrappers (env, nice, ionice,
  prime-run, gamemoderun, firejail, pkexec, uwsm app, app2unit, steam-run, mangohud,
  dbus-run-session), reads the command inside `sh -c`, and takes the last part of a flatpak
  app id. Desktop actions match by their own name (Name tier) and their app's (GenericName
  tier) and sit right under their app when it's listed. Empty query: all apps,
  alphabetical. No launch history (not yet asked for).
- **Launching:** through `ScopedLaunch` (own scope in app.slice; above), in the entry's
  `Path=`. `Terminal=true` runs as `apps.terminal + command`. The launcher closes once the
  launch is accepted; a failure arrives in `lastError`.
- **Presentation:** `LauncherWindow.qml` creates the window only while open (LazyLoader:
  no surface or timer at rest), on the focused output, centred, layer Overlay, keyboard
  Exclusive. The search field keeps focus: type to search; Up/Down, Ctrl+P/N, Tab/Shift+Tab
  move; PageUp/PageDown move a page; Enter launches; Esc closes. A click on a row launches
  it. Outside click closes and is consumed, as with popovers: a transparent layer-Top
  surface under the launcher takes the press. One keyboard owner at a time: opening the
  launcher closes popovers, opening a popover closes it, and a polkit prompt closes it
  (`shellf launcher` is refused while one is up). The selection resets when the query
  changes (the contract re-derives a new results array on any launcher change, so it can't
  follow the array).
- **IPC:** `shellf ipc call shellf launcher` (or `qs ipc -p ~/.local/share/shellf-live call
  shellf launcher`) toggles it (`open` / `closed` / `refused`); bound to `SUPER+SPACE` with `fuzzel` fallback.
- **Open latency** (Inspiron, headless Sway 1920×1080 with the real 38 apps and icons, so
  software rendering; the GPU path on Hyprland is Tier B). From the request reaching the
  shell to the window's first frame: first open after start 240 ms, then 44–48 ms (10
  opens). The `qs ipc` client call adds 44–69 ms (181 ms the first time), so key to frame
  is about 100 ms warm. Logged by `--log-rules "shellf.launcher.debug=true"`.
- **Memory** (same setup, settled): idle +4.6 MB RSS / +4.4 MB PSS against main (276.7 MB
  / 119.2 MB vs 272.1 / 114.8). Use adds a bounded amount: plain +17 MB over the first 40
  opens, then flat to 120; debug +9 MB. A bare LazyLoader `PanelWindow` toggled 60 times
  didn't grow, so this is the content's caches (decoded icons, glyphs, compiled
  delegates), not window churn. *Inference:* mostly Qt's image cache; not traced further.

### Plain presentation (Stage 4)
- **Data, not QML:** `skins/brut/
  skin.json layout.json      manifest (default skin) and bar region order
  tokens.json tokens.mjs      brut tokens + pure checker/resolver; read by Brut.qml, gen-patterns, gen-themes, ThemeModel
  patterns/ fonts/            generated pattern tiles (scripts/gen-patterns.mjs) + vendored Germania One
  WorkspacePanel.qml TaskbarPanel.qml  expanded 3-column workspace tile grid & horizontal scrollable window cards
skins/plain/tokens-<scheme>.json` holds every color, spacing, radius,
  type size, icon size and popover dimension the plain QML reads (no literal colors or sizes
  in `presentation/plain/`). `skins/brut/
  skin.json layout.json      manifest (default skin) and bar region order
  tokens.json tokens.mjs      brut tokens + pure checker/resolver; read by Brut.qml, gen-patterns, gen-themes, ThemeModel
  patterns/ fonts/            generated pattern tiles (scripts/gen-patterns.mjs) + vendored Germania One
  WorkspacePanel.qml TaskbarPanel.qml  expanded 3-column workspace tile grid & horizontal scrollable window cards
skins/plain/icons.json` holds, per component, ordered rules:
  `when` (state, level, detail comparisons) → `icon` (a freedesktop symbolic name; `{percent:10}`
  for battery's tens), `tint` (a color token) and `text` (label, none, or a detail field),
  plus `hide` (never applied in state `error`), `style`/`sub` (clock: time over date), and
  `popover.lines`/`popover.meter`. `presentation/plain/skin.mjs` applies them, purely; node
  tests check the shipped files, including that every icon name a rule can produce exists
  in Adwaita.
- **Color:** a non-normal level wins over the rule's tint (a critical battery is red whatever
  the rule says). Symbolic icons are tinted with a static `MultiEffect` (brightness 1, then
  colorization to the token color); nothing animates.
- **Icons:** `Quickshell.iconPath(name)` through the icon theme (pragma `IconTheme Adwaita` in
  shell.qml). `Quickshell.hasThemeIcon(name)` false → the item shows the contract label (also
  when the skin asked for no text), and the missing icon is never requested (no warning).
- **Scheme:** `appearance.scheme` (default `dark`) names the token file. A missing file → dark
  with `skin.error` in the dump and a log line; an unreadable or incomplete one (token check)
  → `ok` false → every plain component is debug. A light scheme is one more token file.
- **Bar:** its own color is the token `bar` when the default mode is plain. A debug item
  draws its own white ground, so a debug override (or fallback) stays readable on it.
  Hidden items (battery absent, storage empty, config ok, layout unavailable) take no room.
- **Popovers:** one window per style per bar; the open component's mode chooses. The plain
  look (Stage 10a: only the look; behaviour is `common/`) shows a header (icon, name,
  label, state), a meter, the skin's detail lines and the actions; a disabled action with
  reason `current` is drawn selected.
- **Cost** (Inspiron, dev instances on Hyprland, defaults, 30 s after start, two alternating
  rounds): debug 252.2/260.3 MB RSS, 98.8/106.8 MB PSS; plain 261.0/251.5 MB RSS,
  107.9/98.5 MB PSS. The order flipped between rounds: no difference above the noise
  (~±5 MB). Voluntary context switches at idle under 25 per 10 s for both.

### Skins (Stage 10)
The boundary stays at the contract (what Stage 4's plain skin showed: no contract or model
changed for it). A skin is presentation only: it reads contracts, the transition hooks and
its own files, and drives everything through `actions` and their roles.
- **Manifest** `skins/<name>/skin.json`, checked by `presentation/common/skinmanifest.mjs`
  (pure, node-tested): `name` (= its directory), `version: 1`, `provides` (`bar`, `lock`,
  `background`, `switcher`; since 10d the four windows `polkit`, `storageUnlock`,
  `launcher`, `notificationPopups`), `requires.qmlModules`, `fallback`, `qml` (the
  directory of its QML, relative: plain's is `../../presentation/plain`, so its files didn't
  move), `files` (`item`, `items: {component: file}`, `popover`, `lock`, `background`,
  `regions`, `data`; since 10d `groupFrame` and one per window, named as in `provides`), `bar` (`thickness: {expanded, compact}`, `ground: self | background`; since 10c
  `expansion: popover | inBar`, `expansionWidth` 120–1200 (default 360), `motion: {expandMs,
  collapseMs, fadeMs, easing}`), and free
  `options` for its own QML. Unknown keys are errors. `switcher` is accepted with a warning
  (no host yet).
- **Selection and fallback** (`presentation/SkinHost.qml`): `appearance.skin` (default
  `brut` since Stage 10e, with `appearance.scheme` `light`; was `plain`). A config that names
  a skin keeps it. A skin is usable if its manifest (and `layout.json`, if any) is valid, every
  required QML module imports (API notes, "QML module presence"), every file it declares
  (except the four windows' views, below) compiles (`Qt.createComponent`, nothing instantiated), and its data object, if any, says
  `ok` (plain: its token files). Otherwise its `fallback` is tried, then `plain`, then
  `debug` (`resolveChain()`; a fallback already tried is skipped, so cycles end). Every step
  is logged, listed in the dump (`skin.chain`), and each failed step is a config notice
  (`config` state `degraded`, level notice; named apart from the level since 10c). Skins are searched in the shipped `skins/`, then
  in `SHELLF_SKIN_DIRS` (colon-separated; the tests' `tests/skins`, never installed). Skin
  QML is loaded by URL from its directory (no import of a skin anywhere in the shell).
- **Modes:** `presentation.default`/`overrides` are `skin` or `debug`; `plain` is accepted as
  the old name of `skin`, turned into it with a config notice. `real` is gone (it never had
  files). The four windows follow their component's mode (`polkit`, `storage`, `launcher`,
  `notifications`).
- **Layout** `skins/<name>/layout.json`: `groups` (`top`, `middle`, `bottom`, each at most
  once) with ordered components; `padding`, `gap` (else the skin data's `bar`, else debug's
  4/8). An unknown or repeated component is an error; one left out isn't on the bar.
  Plain's layout is the old bar: one `top` group, all sixteen in the old order.
- **Regions** (`Bar.qml`): one per component in the layout, a Loader with the skin's view
  (its own file, else `files.item`) or debug (debug mode, or the view failed to load). The
  default rects are `regions.mjs` `stack()`, the old Column's rules (hidden or empty takes no
  room and no gap; `top` down from the padding, `bottom` up from the far end, `middle`
  centred). A skin's regions object (`files.regions`, one per bar, given `host` and
  `transitions`) may set `rects` (name → rect in bar coordinates) at any time; a scene skin
  would project them. The protocol, replacing `hiddenBySkin`:
  - view → host: `hidden` (takes no room), `preferredLength` (along the bar, else its
    height), `popoverAnchor` (a rect in the view's coordinates, else the region's rect;
    used by the popover's placement, Stage 10a)
  - host → view: `compact`, `edge`; every bar view declares both.
- **Bar geometry:** `bar.thickness: {expanded, compact}` from the skin wins over the config's
  `bar.thickness` (the default); without a compact value compact equals expanded (plain
  declares none, so compact changes nothing there). The dump's `bar` gives the effective
  values and who set each. `ground: background` leaves the bar transparent over the skin's
  background surface. **Compact** is presentation state: IPC `bar compact|expand|toggle` (all
  bars), `bar.compact` (config) sets it at start; it changes the exclusive zone.
- **Surfaces:** `bar` (above); `lock`: `LockScreen.qml` loads the lock skin's view by URL
  (the active skin if it provides `lock`, else plain's), else LockDebug; a view that fails
  to load leaves LockDebug in its place. Plain's lock view is LockPlain, as before.
  `background`: `BackgroundHost.qml`, one PanelWindow per screen on the Background layer,
  anchored to every edge, ignoring exclusive zones; created **only** if the active skin
  provides `background` (none shipped does), so an external wallpaper is untouched.
- **The four windows** (Stage 10d): the polkit dialog, the storage unlock, the launcher and
  the notification popups are skin surfaces, split like the lock: **behaviour, keyboard,
  secrets and deadlines stay in the host; the view only draws.** Plain and debug are views
  on the same hosts and look as before (compared pixel by pixel with 10c, validation).
  - **Which view:** `SkinHost.windows[w]` = `{skin, url, data, reason}`: the active skin's
    file if it provides the window and the file compiles, else plain's (with the reason),
    else debug. A window's file that doesn't compile costs only that window, not the skin
    (the probe skips the four). At run time `common/SurfaceView.qml` loads it and falls back
    the same way (skin → plain → debug) if creating it fails, e.g. a required property no
    host gives; `windows` in the dump says which view each window shows and why.
  - **Hosts:** `PolkitDialog.qml` and `StorageUnlock.qml` (both on `common/SecretDialog.qml`),
    `LauncherWindow.qml`, `NotificationPopups.qml`. Each keeps the window (layer, keyboard
    mode, placement, namespace), the keys, timeouts, every `invoke`, and the one-keyboard-
    owner rules (`shell.qml`): a polkit request or a storage prompt closes a popover or
    collapses an expanded module and closes the launcher; the launcher closes popovers and
    collapses modules; `shellf launcher` is refused while either dialog is up.
  - **What a view gets** (each host's header has the full API): `contract`, a facade with
    state, level, label and detail, no actions and no `invoke`; `skin` (its data object, null
    for debug); `ui`, the host's state (dialogs: `focus` field/cancel/submit, `canSubmit`,
    `empty`, `fieldFocused`; launcher: `selected`, `empty`, `fieldFocused`; a card:
    `hovered`, `hoverRole`, `pressed`); and a `handle` with named operations: polkit and
    storage `cancel()`, `submit()` (sends the host's field; the brief named only cancel, but
    plain's Authenticate/Unlock buttons are clickable); launcher `launch(index)`; cards get
    none. A view sets `secretSlot`/`secretStyle` (dialogs, lock) or `querySlot`/
    `queryStyle` and `pageRows` (launcher), and card metrics (`stackWidth`,
    `stackSpacing`, `marginTop`, `marginSide`, read from the first card).
  - **`SecretField` / `QueryField`** (`common/`): the host's TextInput, drawn over the slot
    the view places and sizes (it follows the slot through every ancestor's move, resize,
    visibility and opacity). The host owns the echo mode, clearing (a state change of the
    prompt), Enter and Esc; style comes from the view (`color`, `font`, `padX`,
    `selectionColor`, `top`). No view API carries the text; a view knows only `ui.empty`.
    The lock views use it too since 10d. **Threat model** as for the lock: skins are trusted
    code in the same process; this keeps a view from getting a secret by mistake. A view that
    walks the item tree can find the field. `tests/skins/lock-escape` and `secret-escape` log
    everything their API reaches while a secret is typed; the tests assert no secret is in it.
  - **Notification cards:** the host keeps the window (Overlay, top of the bar's edge, no
    keyboard), the stack (`detail.popups`, capped by the model at `popupsMax`), hiding
    while the history is open (the popover, or the notifications module expanded in the
    bar), and the mouse: an input wrapper over each card takes every click. Left: the
    default action, else dismiss; right: hide to history; a left click on an item the view
    marks `hitRole: "dismiss"` dismisses, on one marked `hitRole: "action:<id>"` runs that
    action if the notification has it. A view says where its parts are, never what a click
    does.
- **Group frames** (Stage 10d, `files.groupFrame`): one instance per layout group, behind the
  group's regions (z −1), laid out around the union of the group's visible regions as they
  are now (`rectFor`, so it follows a push or an expansion), reaching `margin` beyond them
  (the view's). An expanded region and its panel draw above it. View API: `group`, `skin`,
  `expanded` (a region of this group is expanded). scene-stub-inbar frames its bottom group.
  Since 10e a frame view that declares `rects` gets its group's shown regions relative to
  itself, and one that declares `compact` the bar's compact state (brut's dock monolith ends
  above the power button and drops its strip in compact).
- **Frame mode** (Stage 10e, a `layout.json` group's `frame`: `wrap`, the default, or
  `overflow`): `wrap` fits the frame round the group's regions, an expanded panel included.
  `overflow` keeps the frame the bar's width and grows it only along the bar, while an
  expanded panel overflows it sideways; a bottom-anchored group grows upward. The host
  computes the rect (`regions.mjs` `frameRect`, `onEdge`); a skin only declares the mode.
- **Group gap** (Stage 10e): a `layout.json` group may set `gap`, used between that group's
  regions instead of the layout's (brut's dock rows touch: 0).
- **Spacer** (Stage 10e, `files.spacer`): one view per bar in the free span after the top
  group (`regions.mjs` `freeSpan`: to the next group's first shown region, else the far
  padding), the bar's width, behind the regions, no input; it follows a push or an expansion.
  View API: `skin`, `compact`, `edge`. brut's decal rail.
- **brut** (Stage 10e, `skins/brut`; the design is `docs/design/brut/`, `changes.md` first):
  - **Tokens:** every visual value is in `tokens.json` (`schemes.light|dark.color` by role;
    type, radius, border, space, bar, edge, fill, shadow, motion, glyphs, codes, icons,
    patterns). `tokens.mjs` checks and resolves it (node-tested); `Brut.qml`, the skin's data
    object, reads it synchronously, watches it, and fills the `Tokens` singleton (the skin's
    `qmldir`) that every view reads. `appearance.scheme` picks light or dark at once; an
    unknown scheme is light, with a note.
  - **Token lint** (`tests/scripts/brut-tokens.mjs`, in static.sh): no colour, number other
    than 0/1, curve or font family in brut's QML; a line is exempt only by a comment that
    gives its reason.
  - **Patterns:** small tiles generated from the tokens per scheme by
    `scripts/gen-patterns.mjs` (committed; static.sh fails if stale), drawn with
    `Image.Tile`. A pattern inside a rounded element (edge markers, the muted and urgent
    fills, dashed outlines) follows its corners: the generator bakes them into 9-slice
    images (tokens `rounded`: each element's corner radius; a marker under a cargo strip
    rounds only its bottom corner), which `RoundTile` draws with `BorderImage`. Icons are
    token path data drawn by Qt Quick Shapes. No shaders, no masks.
  - **Whole pixels:** views report whole-pixel lengths and plates place their content at
    whole-pixel offsets, so the 1.5 px plate border doesn't put the borders inside it on
    half pixels (they render uneven).
  - **Network row:** Wi-Fi shows four dots and a fill in quarters, never a percentage (that
    is in the expanded panel). The shown step moves only once the signal is
    `row.signalMargin` (5) past an edge (`signal.mjs`, node-tested), so a signal hovering
    on an edge repaints nothing.
  - **Fonts:** IBM Plex Sans Condensed and Mono from `ttf-ibm-plex` (a hard dependency);
    Germania One vendored unmodified in `skins/brut/fonts/` with its OFL, loaded by
    `FontLoader`. Tabular figures from `font.features`.
  - **Bar:** per component a view of its own (`Clock`, `Workspace`, `Storage`, `Tray`,
    `Notifications`, `DockRow` for the six levels, `Power`; `Small` for the rest), the dock
    monolith as the bottom group's frame (`overflow`, gap 0), the decal rail as the spacer.
    Workspace slots come from `activeSlots`/`urgentSlots`/`existingSlots` (names from
    `slotNames`), never the label;
    each draws its 5×5 glyph (`Glyph5x5`), or its number if the glyph is malformed.
  - **Expanded modules** (milestone 4, `Popover.qml` as the look, every module transforming
    in place): each panel keeps its module's colours (`panels`, `panelKind`), a Germania One
    title and the strip code; the level rows become their control (`LevelControl`: the
    cobalt fill, the 2 px marker, the value large, the icon as mute toggle, the host's
    LevelSlider for every input; mute, the steps and `set` get no buttons); battery,
    network, Bluetooth details and lists; the month calendar (`calendar.mjs`, the locale's
    first day); workspace rows (glyph, number, `slotNames`, state tag); power's two-column
    buttons with the contract's confirm; storage rows (encrypted: the striped edge) and
    notification cards as section heads. Motion from tokens: the grow and close curves, the
    crossfade, the lift; the two-layer shadow generated from `shadow` (`shadow.png`).
  - **Other surfaces** (milestone 5; all views only, the hosts unchanged): the lock screen
    (`Lock.qml`: the concrete ground with the decal marks, the clock monolith with the time
    in Germania One, the pass plate on the primary screen stating checking, wrong + attempts
    left, Caps Lock, locked out, error and PAM's text; it never holds an unlock), the polkit
    and storage-unlock dialogs (`Dialog.qml`, one view for both: strip, title, what is asked,
    the host's field, CANCEL and AUTHENTICATE/UNLOCK, the hazard edge on a retry), the
    launcher (`Launcher.qml`), the notification cards (`NotificationCard.qml`: stipple edge,
    critical stripe, actions and × marked by hitRole). No background: the owner keeps the
    compositor's wallpaper (hyprpaper); brut drew one until `b33cd21`. No switcher: it has no host,
    and declaring it would warn on every start; deferred by the owner (Stage 10e).
    The tray (`Tray.qml`) takes any number of items: collapsed, a preview (`tray.preview`: 3
    icons, 1 in compact) and "+N"; a click expands it in place into every icon
    (`TrayGrid.qml` in the panel body, 7 columns), each with the item's input. The menu opens
    relative to the bar's window (`pop.host`): brut always expands in the bar. The contract's
    tray actions need an item, so the panel draws no buttons for them (`omit`). qmllint warns once for Background's
    `transitions` (the host's property name shadows `Item.transitions`).
- **Transition hooks** (`presentation/common/Transitions.qml`, presentation state, not a
  model or contract): `workspaceChanged(output, fromSlot, toSlot, direction)` per output
  from its workspace contract (direction: `transitions.mjs`, the shortest way round the
  slots, ties clockwise, clockwise = increasing slot); `compactChanged`; `popoverOpened(
  component, anchor)` / `popoverClosed`; `lockShown` / `unlockRequested`. The last 32 events
  are in the dump (`transitions`).
- **Unlock hold** (`lock.transitionMaxMs`, 0–3000, default 0): after PAM's success a lock
  view that called `hold.hold()` may keep the screen locked to play a transition, until it
  calls `hold.release()` or the deadline passes (a single-shot timer in LockScreen, wall
  time, whatever the view does). `WlSessionLock.locked` is `lockWanted = want || armedHold`;
  `armedHold` doesn't read `want`, so `locked` depends on it along one path (API notes,
  binding order) and can only add to the contract's `wantLocked`. It is armed when a lock
  begins, so it is already true when `want` turns false (no frame in between). A new lock
  request during the hold keeps it locked. When `lockWanted` turns false the presentation
  reports `released` (the marker goes then).
- **What a lock view is given** (Stage 10c): `contract` (a facade: state, level, label,
  detail, the enabled actions; its `invoke` takes only `submit`, `caps`, `capsCheck`),
  `clock`, `skin`, `primary`, and `hold` (`hold()`, `release()`, `lockShown`/
  `unlockRequested`, read-only `options` and `maxMs`). `tests/skins/lock-escape` tries every
  one of them to end the lock early; all refuse. **The limit, stated plainly:** a skin is the
  owner's own QML in the shell's process, and any QML can walk the item tree; this guards
  against mistakes, not against a skin written to attack the shell. A skin can also hang the
  shell outright (an infinite loop), which no interface prevents. **The presentation may delay an unlock, never cause one**; static.sh
  fails if any skin file (shipped, test, plain or debug; not the lock-escape fixture, which
  misuses it on purpose) mentions the session lock, assigns `locked`, `armed` or `held`, or
  names the unlock action. A crash during a hold leaves the compositor's lock up without a
  client (Hyprland's lockdead screen) and the marker in place: still locked, and the next
  start locks again.
- **Motion policy:** a skin may animate a transition, never at rest. The headless test runs
  every transition once per skin and compares voluntary context switches over 30 s with
  the same instance's idle 30 s before (validation, Stage 10b). Since 10c it also counts
  repaints: `common/FrameMeter.qml` (a singleton, on only with `SHELLF_FRAME_METER=1`) and a
  `FrameProbe` in every shell window count `frameSwapped`; allowed per 30 s, one repaint per
  visible window per minute boundary plus 2. A 1 s timer bound to something visible passes
  the context-switch bound and fails this one. **Known exemption:** a UDisks2 change that
  leaves the storage contract identical still repaints the bar once (cause not found: the
  contract's output was unchanged on every re-derive, and making outputs stable on equal
  content didn't change it); exempted as exactly that case, the idle allowance unchanged.
- **In-bar expansion** (Stage 10c; `bar.expansion: "inBar"`, components in skin mode): an
  opened component expands inside the bar's own window instead of a popover surface.
  - **Surface:** for an `inBar` skin the bar window stays at the output's width (`wideWidth`)
    from creation so expanding, contracting, and compact toggles never resize the Wayland
    layer surface (zero swapchain reallocation or flash). Anchors stay one edge plus top
    and bottom, and the width is set explicitly (`implicitWidth`); anchoring both left and
    right instead would make the compositor size it, but the exclusive zone would then
    apply to a full-width surface (inference, not tried). `exclusiveZone` stays the
    thickness: windows never reflow (tested). The window stays transparent (`opaque: false`)
    and draws its ground as a `thickness`-wide strip along the bar edge.
  - **Input:** while collapsed (`exp.name === ""`), `PanelWindow.mask` (`Region`) covers
    only the `thickness`-wide bar strip so pointer clicks, hover, and scroll outside the
    strip pass straight through to windows underneath; while open, the mask covers the full
    window so the click-outside catcher closes the panel. `keyboardFocus` changes at runtime,
    None → Exclusive while open (API notes), and drops back to None while an external overlay
    (`swaync`) holds its panel open on top of the blank host panel. Keys as in the popover.
  - **Layout** (`regions.mjs` `expand()`): the module's region keeps its size and is the
    panel's header row; `top`/`middle` hang down and push later regions; `bottom` grows
    upward and pushes earlier ones up; then the panel is clamped to [padding, length −
    padding], so the header never leaves the output, and taller content scrolls. Any
    colliding other group is pushed out of the way as a block (offscreen if needed, honoring
    `GroupFrame.topOverflow` headroom such as `brut`'s dock cargo strip) and glides back on
    collapse; `ExpandedPanel` sits at `z: 2` above collapsed regions (`z: 0`).
  - **Content:** `PopoverCore` with the delegates of the look that would have drawn the
    popover (the skin's popover file, else debug's), laid out once at its final size and
    revealed by the panel's clip; nothing re-lays out per frame.
  - **Motion:** `appearance.motion` × the skin's tokens (`motionPlan()`): `full` animates the
    geometry (`expandMs`/`collapseMs`, `easing`), `reduced` doesn't move and fades the
    panel (`fadeMs`), `none` is instant. The transition hooks carry `motion` too.
  - **Widening timeout** (Stage 10d): if the compositor hasn't applied the wide size within
    500 ms, the module doesn't open: no half-drawn panel clipped to the narrow bar. The bar
    goes back to its own width as it was, and `expNotice` ("the compositor did not apply the
    wide bar within 500 ms; X was not opened") is logged and in the dump (`popovers[].notice`)
    until the next open that succeeds. A configure arriving later is ignored. Tested by
    stopping the harness's Sway (SIGSTOP) for a second: a really stalled compositor.
  - **Right edge** (fixed in 10d): regions and frames are placed from the bar's edge
    (`edgeX`), so a right-edge bar's regions stay at the screen's right while the window is
    wide. Before, they jumped to the left side during an expansion (never tested headless:
    every in-bar test used the left edge).
  - **Shadow:** `common/shadow.png`, a 9-slice `BorderImage` (border 16) around the panel,
    generated by `scripts/gen-shadow.mjs` (black, gaussian falloff; 34×34, 516 bytes, 4.6 KB
    decoded; static.sh fails if it is stale). One small texture; no shader, no per-frame
    blur. Since 10e a skin may ship its own (`files.shadow`, a PNG in its directory, square,
    2·border + 2 px, offsets baked in); one that fails to load falls back to common's.
  - **Transforming modules** (Stage 10e; the owner's rule: a module grows into its expanded
    form, never opens a panel beneath itself). A view that declares `expandedOverlay`:
    - the panel starts at the rect the view declares as `expandFrom` (its plate, in its own
      coordinates; else its region) and grows to the expanded size, pushing the group's other
      regions as before; there is no header row, the content starts at the panel's top and
      the panel is as tall as the content;
    - the look's frame fills the panel as it is at each moment (not the content's final
      size), so the plate keeps its border and corners while it grows;
    - the hand-over: the collapsed view stays in place and fades out while the expanded
      content (PopoverCore's `contentOpacity`, not its frame) fades in, with the skin's
      `bar.motion.crossfade` timings (rowOutMs, contentInDelayMs, contentInMs; on close
      contentOutMs, rowInDelayMs, rowInMs). `reduced`: the row fades over fadeMs while the
      panel fades in; `none`: at once. A view that declares `expanded` is told it is open.
  - **Motion extras** (Stage 10e, `bar.motion`): `expandCurve`/`collapseCurve` (a CSS
    cubic-bezier, replacing `easing` for that direction), `lift: [dx, dy]` (the open panel
    sits dx px out from the bar and dy along it, by progress).
  - **PopoverCore for looks** (Stage 10e): a look may `omit` actions it draws in its body
    (they keep their roles), ask focus to start in the body (`bodyFirst`, on the body's
    `focusTarget`), ask for per-component panel width (`panelWidth(contract, maxWidth)` on
    `PopoverBehavior`, used by `brut`'s horizontal `taskbar` row to widen across the output up
    to `wideWidth` less bar padding on both edges while keeping `ScreencopyView` static once
    captured), and every delegate's `ctx` carries the contract (the frame's too).
- **Cost** (10b's method, superseded by "Memory" below: dev instances with defaults and the
  real UDisks2, settled 45 s, alternating, two rounds; RSS/PSS in MB): main 273.8/272.4,
  158.7/157.4; Stage 10b with plain 275.3/277.7, 159.8/162.1; with scene-stub 280.4/280.9,
  165.5/165.9: about +7 MB, its background surface (a full-screen window).
- **What Stage 4 taught, and where it went:** rules as data carried most of plain's look and
  the rule language stays plain's own (`skin.mjs`; another skin brings its own data and
  QML). The icon theme is still a launch-time pragma (a skin can't choose it). Behaviour
  stays out of skins (the popover since 10a, the four windows since 10d). Debug is the
  fallback per region and needs its own ground.

### Launching programs (Stage 6)
- **Why:** shellf runs as `shellf.service`, and the unit sets no `KillMode`, so systemd's
  default `control-group` applies. `Quickshell.execDetached` (and `DesktopEntry.execute()`)
  detach from the process but not from the cgroup (seen live: the shell's children are in
  `app.slice/shellf.service`). So `systemctl --user restart shellf`, which promote runs, killed
  every app the shell had started.
- **How:** every launch goes through `model/lib/ScopedLaunch.qml` → `scoped-launch.sh`:
  `systemd-run --user --scope --slice=app.slice --unit=app-shellf-<name>-<rand> --collect
  --quiet -- <program>`. The script returns once the process is in its scope (it reads
  `/proc/<pid>/cgroup`), or with systemd-run's message and exit code; a missing program is
  127 "<name>: not found". Bounded twice: 2 s for the scope (then the process is killed and
  the launch reported failed, so nothing appears after an error), and `processMs` from
  Command. **No fallback:** without systemd-run (127, "systemd-run: not installed") or when it
  refuses, the error goes into the model's `lastError` (contract level `notice`) and nothing is
  started in our own cgroup. The program's stdout/stderr go to /dev/null, as before.
- **Live check** (`tests/live/scoped-launch-survives.sh`): an app started by a throwaway
  transient service through the script survived `systemctl --user restart` of that service;
  a plain background child of the same service (the control) died.
- **Cost** (Inspiron, HDD): until the process is in its scope, median 30 ms (10 runs, 30–31)
  against 3 ms for a plain background start; the first scoped launch of the session (cold
  from disk) took 141 ms.

### Polkit agent (Stage 5; off by default since 5x)
- **Default off** (`polkit.enabled: false`): an external session agent (`lxqt-policykit`,
  enabled by `install.sh` with conflicting `hyprpolkitagent.service` disabled) keeps working
  across shell reloads or crashes. Only one agent can register per session, so turning shellf's
  on requires stopping the external one. Everything below applies when it is on.
- **Back end:** Quickshell's `PolkitAgent` (libpolkit-agent-1). It registers with polkitd
  for the user's graphical session; the unit runs outside any logind session, and polkit
  128 falls back to `sd_uid_get_display` on both sides (verified in source, and live: a dev
  instance from a non-session shell registered). polkitd sends a request; Quickshell runs
  the PAM conversation through `polkit-agent-helper-1` (socket-activated here) and starts a
  fresh one by itself after a wrong password.
- **What the model adds** (Quickshell has none of it):
  - **Every request is bounded:** `polkit.timeoutMs` (default 120 s, restarted per attempt)
    cancels it. polkitd itself waits forever on an agent (`BeginAuthentication` with
    `G_MAXINT`), and so does the requester.
  - **Helper failure ≠ wrong password:** a failure before any response was sent ends the
    request (`last: error`) instead of letting Quickshell restart the conversation forever.
  - **Two requests at once:** Quickshell 0.3.2 replaces the open flow with the new one and
    never answers the first (API notes). The model keeps the replaced flow and cancels it as
    soon as nothing is open (so within `timeoutMs`), and counts it in `detail.dropped`.
  - **Registration:** Quickshell only logs a failure; `serviceReadyMs` turns it into state
    `error` (another agent registered for the session, or polkitd missing).
  - **Outcome** of the last request: `authorized`, `cancelled` (by the user), `timeout`,
    `withdrawn` (the requester left or polkitd cancelled), `error`.
- **A crash needs nothing:** polkitd cancels the sessions of an agent that leaves the bus.
  Live: `kill -9` of a dev instance mid-prompt → `pkexec` answered "Not authorized" 114 ms
  later.
- **States:** `off`, `loading`, `error` (level warning: every password prompt fails), `idle`,
  and while a request is open `waiting` (no prompt yet), `prompt`, `retry` (after a wrong
  password; `detail.failures`), `checking` (PAM deciding). **Fields:** `actionId`,
  `message`, `prompt`, `echo`, `info`/`infoIsError` (PAM's messages, e.g. faillock),
  `failures`, `timeoutMs`, `last`, `lastAction`, `dropped`.
- **Actions:** `cancel` (role `dismiss`, first), `submit {response}` (hidden; enabled at a
  prompt). The contract's own `validate()` never echoes the response, and nothing logs it
  (the headless run greps for the typed text).
- **Dialog** (`PolkitDialog.qml`; mode from `presentation` for `polkit`): a centred Overlay
  layer surface with the keyboard (Exclusive), created only while a request is open, on the
  focused output. Password field focused; Enter authenticates, Esc cancels, Tab moves; a
  wrong password clears and refocuses the field under a red "Wrong password" line. Opening it
  closes any bar popover (both want the keyboard). The bar item (plain: hidden when idle)
  shows `error` loudly.
- **Failed logins:** each wrong password *and each cancelled or timed-out prompt* counts
  toward `pam_faillock` (observed for uid 65534: one wrong password and two cancels → "The
  account is locked due to 3 failed logins"). Arch defaults: 3 in 15 min lock the account
  for 10 min, swaylock included. Inherent to polkit with this PAM stack (the conversation
  starts with the request); README.md ("Recovery") explains how to unlock with `faillock --reset`.
- `polkit.enabled` (default false) turns it on; `SHELLF_POLKIT=off` (env) forces it off
  whatever the config says: test instances (unless on the harness's private system bus) and
  dev instances next to the live shell.

### Notifications (Stage 5)
- **Back end:** Quickshell's `NotificationServer` owns `org.freedesktop.Notifications`
  (Notify with replaces-id, CloseNotification, ActionInvoked, NotificationClosed,
  GetCapabilities). Capabilities: `body`, `body-markup`, `actions`, `icon-static`,
  `persistence`. `keepOnReload`: a live reload keeps history (no popups again).
- **What the model adds:**
  - **Popups:** shown for the sender's `expire_timeout` (ms; 0 = until dismissed; −1 =
    `notifications.timeoutMs`, default 5 s); critical ones never time out. When a popup ends
    the notification stays in history, and the sender gets no NotificationClosed: it is
    closed (reason 1) only when the history drops it. At most `popupsMax` (4) at once, the
    oldest go to history. A replacement updates the entry in place and pops up again.
  - **History:** every tracked notification, newest first, at most `historyMax` (50; the
    oldest are expired). `transient` ones are never kept.
  - **Saved history** (Stage 6x, `model/history.mjs`): written to
    `$XDG_STATE_HOME/shellf/notifications.json` (default `~/.local/state/shellf/`;
    `SHELLF_STATE_DIR` overrides, and the test harness always sets it) 1 s after the history
    changes, while shellf owns the name. A single-shot timer, so nothing runs at rest; an
    unchanged list (only popups came and went) isn't rewritten. FileView with
    `atomicWrites` (QSaveFile: a temp file renamed over). Kept: app, summary, sanitized
    body, urgency, icon name, an image only if it is a file path, time, the server id (to
    spot duplicates). Not kept: transient ones, actions (the sender can't receive them
    after a restart), popups. Capped by `notifications.savedMax` (50; 0 = don't save) and
    `savedDays` (7), on write and on read. Loaded once at start into restored entries:
    negative ids, no actions, never a popup, only `dismiss`; the body is sanitized again on
    read (sanitize is idempotent), so a hand-edited file can't inject markup. They count
    towards `historyMax` and go first when it's exceeded. A live QML reload keeps the
    server's own notifications, so a restored copy with the same server id, app and
    summary is hidden. An **unreadable file** (not JSON, wrong shape, unknown version) is
    moved to `notifications.json.corrupt-<time>`, reported in `detail.storeError` (level
    notice) and in the journal, and history starts empty; saving resumes only after the
    move succeeded, so the evidence is never overwritten. A failed write sets `storeError`
    too. A notification that arrives less than 1 s before a crash isn't saved.
  - **Do-not-disturb:** no popups except critical; everything still goes to history.
    `notifications.dnd` sets it at start and whenever the config changes; the bar toggles it
    at runtime (not written back; a restart returns to the config's value).
  - **Markup** (`model/markup.mjs`): b, i, u kept; links keep their text, images their alt
    text, every other tag is dropped; text that isn't a tag stays literal; entities decode
    once and are re-escaped. Summary and action labels are plain text.
  - **Who owns the name:** Quickshell takes it if free, and again whenever its owner leaves,
    but only logs when it can't. A bounded `busctl --user status` (owner pid vs our pid)
    runs once after start and on every NameOwnerChanged for the name (`dbus-monitor` with an
    `arg0` match: no polling). Another owner → state `unavailable` naming it (e.g.
    `swaync (pid …); shellf takes it over when that exits`).
- **States:** `off`, `loading`, `ok`, `dnd`, `unavailable` (standby), `error`. **Label:** the
  history count (`dnd 3` under dnd). **Level:** `critical` while a critical one is in history.
  **Fields:** `items` ({id, app, summary, bodyRich, bodyText, urgency, icon, image, actions,
  resident, time, popup}), `popups` (ids), `sections`, `count`, `dnd`, `owner`.
- **Actions:** `dnd {on}`, `clear`; per notification (exact arguments, `section`):
  `invoke {id, action}` (closes the popover), `dismiss {id}`, and `hide {id}` for popups
  (hidden: back to history). Resident ones stay after an action.
- **Presentation:** popups (`NotificationPopups.qml`) are an Overlay layer surface at the top
  of the bar's edge on the focused output, without keyboard; left click runs the default
  action (else dismisses), right click hides to history, × dismisses, buttons run actions
  (the host's input wrapper since 10d; "The four windows"). They are hidden while the
  history popover is open, or the notifications module is expanded in the bar. The **history** is the generic popover
  (`popover notifications`, the SUPER+N bind), keyboard-operable like every popover.
- **Ownership probe, bounded and visible:** busctl is checked first (missing → `error`
  "busctl: not installed"); `--timeout=1` plus Command's `processMs` kill bound it (a busctl
  that never answers → `error` "busctl did not answer within N ms"); without dbus-monitor,
  `detail.live` is false (the owner is read once, not followed). All three are checked
  headless.
- **External `swaync` mirror (`notifications.external: "swaync"`):** used by the MangoWM
  session config (`notifications.enabled: false, external: "swaync"`). `NotificationModel`
  leaves `NotificationServer` inactive (never claiming `org.freedesktop.Notifications` or
  writing `notifications.json`), subscribes via `Monitor` to `swaync-client -s` for live
  `{count, dnd, visible, inhibited}`, bounds startup readiness with `serviceReadyMs`
  (settling at `unavailable` if `swaync` is not answering), and sends `openPanel`/`closePanel`/
  `dnd`/`clear` via bounded `Command` (`swaync-client -op/-cp/-dn/-df/-C -sw`). In `brut`, the
  `05 // NTF` plate stays visible and expands into a blank `268×400` panel (`space.panel.externalHeight`);
  once expanded (`exp.phase === "open"`), `Bar` triggers `openPanel` and releases `keyboardFocus`
  so `swaync`'s `overlay` control center draws on top of the blank panel; `shell.qml` syncs
  external opens/closes (`SUPER+N`, click-outside, Esc) both ways.
- **Not supported yet:** clickable links (`body-hyperlinks`) and inline images
  (`body-images`), action icons, inline reply, sounds (`sound-file`, `sound-name`,
  `suppress-sound`), the `x`/`y` position and `category` hints, the progress `value` hint,
  urgency `low` (shown as normal), actions on history restored after a restart, grouping or per-app rules,
  popups on more than one output, keyboard focus on popups (use the history), and a
  persistent dnd toggle.

### Popovers: sections, scrolling, outside click (Stage 5)
- An action may name a `section`; `detail.sections` ([{key, title, body, level}]) gives each
  a header. The popover lists unsectioned actions first, then each section's header row
  (not focusable) and its buttons (`popover.mjs` `rows()`). A popover taller than the output
  scrolls and keeps the focused button in view.
- **Outside click:** while a popover is open, `Bar.qml` maps a transparent full-screen layer
  surface (layer Top, under the popover's Overlay; notification popups and the polkit dialog
  are Overlay, so they stay clickable). A press on it closes the popover and goes no further.
  It exists only while a popover is open, and covers only the bar's own output. Headless:
  closed and consumed (a window under it got nothing; the next click reached it).

### Popover (Stage 3a; one behaviour, two looks since Stage 10a)
- **Behaviour:** `presentation/common/PopoverCore.qml` (an Item since 10c: keys, focus,
  sections, scrolling, idle close, delegates), hosted by `PopoverBehavior.qml`, one per look
  per bar, a layer surface (Overlay, exclusive zone 0, so it sits beside the bar's zone)
  with `keyboardFocus: Exclusive`, or by the bar's own window (in-bar expansion). The host
  sets its size (from the surface's implicit size: the window's own size changes only once
  configured) and `active`. `tests/headless/popover-host` runs it in a plain test window
  with a fake contract. It renders any contract through the look's delegates and knows no
  component and no skin. Focus in the body (a slider) stays there while the action list is
  unchanged. `tests/static.sh` keeps `common/` free of looks, skins,
  models, colour literals and type sizes.
- **Opening:** left click on a bar item runs its `primary` action if enabled, otherwise opens
  the popover; right click always opens it; the wheel runs `up`/`down`. By keyboard: IPC
  `popover <component> <output>`, meant for a compositor key bind (the bar itself takes no
  keyboard). All three go through `Bar.openPopover`, which passes the item's rect in output
  coordinates (`anchorRect`; a slot the skin hides anchors at the top of the item column).
  Tab/Shift+Tab move, Enter/Space press, Up/Down run `up`/`down` (or move when there are
  none), Esc closes. Focus starts on the first enabled button; when the action list changes
  (ids and arguments, `actionsKey()`) it goes back to the first (power's `cancel`),
  otherwise it stays put (`focusAfter()`). `open`/`dismiss` roles and `closes` as in
  "Actions".
- It closes itself after 30 s without input, so a forgotten popover can't hold the
  keyboard. Esc, the same bar item, the IPC toggle, or (Stage 5) a click outside it close it.
- **The look** (`debug/DebugPopover.qml`, `plain/PlainPopover.qml`) derives from the
  behaviour and sets geometry numbers (`popWidth`, `padding`, `edgeGap`, `rowSpacing`,
  `buttonSpacing`), `surfaceColor`, and six delegates. Each delegate's root
  declares `property var ctx`, which the behaviour keeps current through a `Binding`
  (`Loader` can't set required properties on a `sourceComponent`):
  `frame` (optional, fills the window), `header` and `body` (`{contract, width}`),
  `sectionHeader` (`{head, index, width}`), `button` (`{action, label, enabled, focused,
  pressed, reason, current, width}`; `current` = disabled with reason "current") and
  `footer` (`{reasons, width}`, loaded only when some button is disabled for a reason).
  Clicks, keys and focus stay on the behaviour's own row item; the button delegate only
  draws. DebugPopover went from 232 lines to 111, PlainPopover from 304 to 199: what is
  left is look.
- **Placement** (`popover.mjs` `place()`, `fitHeight()`): the look's `edgeGap` from the
  bar's inner edge, top at the item's top clamped to the output, at most the output height
  less two paddings. (10a's `expandFromAnchor` was removed in 10c, unused by any look or
  skin: in-bar expansion supersedes it.)
- **Level slider** (`common/LevelSlider.qml`, Stage 10c): behaviour only, for any contract
  with `set`: click jumps, drag follows, wheel and Up/Down run the step roles, Left/Right
  ±1 % through `set`, Home/End the range ends. It keeps no copy of the level (`fraction`
  follows `detail.percent`), so outside changes move it. The debug popover draws one.
- **Unchanged look:** every popover in both looks, compared with main frame by frame
  under headless Sway (validation, Stage 10a), matches except: the clock (time), the
  network list (live scan), and plain's `layout` popover under Sway. There the item is
  hidden, and main anchored it at the hidden slot's stale y (that of an item that had
  been visible while loading); it now opens at the top of the item column, as specified.
- **Cost** (Inspiron, headless Sway, dev instances with defaults and the real UDisks2,
  settled 45 s, main and this branch alternating, two rounds): main 268.0/272.1 MB RSS,
  152.9/157.2 MB PSS; Stage 10a 273.6/271.4 MB RSS, 158.5/156.3 MB PSS. No difference
  above the noise (~±5 MB). The Loaders add a few objects per open popover, none at rest.

## Normalization (model layer)
The model hands the contract clean, unit-consistent values. `derive()` never sees raw
service quirks. The normalizing code is a pure module, `model/normalize.mjs`, so it's
unit-tested like `derive()`.
- **UPower:** `percent = round(percentage * 100)`. Quickshell reports 0–1.
- **UPower:** `minutesToEmpty` is null unless the state is `Discharging` and the value is > 0.
  `minutesToFull` is null unless the state is `Charging` and the value is > 0. This throws
  away the bogus `timeToEmpty` seen while full on AC.
- **Networking:** `signal = round(signalStrength * 100)`.
- **Hyprland:** `index = id` when `id > 0`, otherwise null (named or special workspace).
  **ext-workspace:** the index rule under "Compositor adapter".

### Clock
- **States:** `ok`. (`loading` lasts only until the first binding. `absent`, `unavailable`
  and `error` don't occur.)
- **Fields:** `hours`, `minutes`, `isoDate`, `weekday`, `timeText` (per `clock.format`), `dateText`.
- **Label:** `timeText`. Minutes take priority over the date.
- **Level:** always `normal`.
- **Actions:** none in Stage 1. The almanac comes later.
- **Trigger:** `SystemClock { precision: SystemClock.Minutes }`, then a hold in `ClockModel`.
  `SystemClock` can report the coming minute up to 0.5 s early, and it has no offset
  property (see API notes). So when the reported minute hasn't started yet, the model
  holds it with one single-shot `Timer` until the boundary plus 50 ms. On expiry it shows
  the **wall clock's** current minute, not the held value, so a clock step during the hold
  isn't overwritten. If the hold itself fired early (≤ 1 s) it waits again; more than 1 s
  early means the clock stepped back, and it shows the wall clock as it is. The label flips
  0–0.5 s **late, never early**. The headless run measured +55 ms.
- **Trace (debug only):** `qs -p <dir> --log-rules "shellf.clock.debug=true"` logs one
  line per SystemClock change and per hold expiry: wall time to the ms, offset from the
  minute's `:00`, and the decision (`show`, `hold N ms`, `early, hold again`, `wall clock
  stepped back`). Category `shellf.clock`, off by default. Example (Hyprland, 0.3.2):
  `tick at 05:36:59.948, offset -52 ms from 05:37:00 → hold 102 ms`, then
  `hold fired at 05:37:00.052, offset +52 ms … → show 05:37`.

### Battery
- **States:** `loading`, `absent` (UPower is ready but there's no laptop battery),
  `charging`, `discharging`, `full`, `notCharging` (plugged in, `PendingCharge`),
  `unknown`, `error` (not ready by the deadline, or bad data). There's no `unavailable`:
  see the limitation above.
- **Fields** (already normalized by the model): `percent` (integer 0–100), `onAC`,
  `minutesToEmpty`, `minutesToFull` (nullable), `upowerState` (raw name).
- **Label:** `"87%"`, or `"—"` with `state` saying why.
- **Level:** `critical` when discharging at ≤ `battery.criticalPercent`, `warning` at ≤
  `battery.warnPercent`, `notice` for `error` or `unknown`, otherwise `normal`.
- **Actions:** `setProfile` (Stage 3a, below).
- **Trigger:** UPower D-Bus property changes, delivered by Quickshell. No polling.

### Connectivity
- **States:** `loading`, `online`, `limited` (NM connectivity Limited), `portal` (captive),
  `connecting`, `offline` (no device connected), `radioOff` (Wi-Fi disabled and no wired
  link), `absent` (NM has no Wi-Fi or wired device), `unavailable` (backend `None`),
  `error` (not ready by the deadline).
- **Fields:** `kind` (`wired`/`wifi`/`none`), `interface`, `ssid`, `signal` (0–100, normalized),
  `connectivity` (raw NM value), `connectivityChecked` (from `canCheckConnectivity`).
- **Label:** the SSID, `"wired"`, or `"offline"`.
- **Level:** `normal` when online, `warning` for limited, portal or offline, `notice` for
  radioOff, absent, unavailable or error.
- **Actions:** none in Stage 1. `toggleWifi` is a later candidate (`Networking.wifiEnabled`
  is writable).
- **Trigger:** NM D-Bus events via `Quickshell.Networking`. No polling.
- **Connectivity source:** `Networking.connectivity` is bound to NM's global `Connectivity`
  property (verified in source), the same value `nmcli networking connectivity` prints
  without `check`. So no `nmcli` fallback is needed. Mapping, when a device is connected:
  `Full` → `online`; `Limited` → `limited`; `Portal` → `portal`; `None` → `offline`;
  `Unknown` → `online` with `connectivityChecked` false (NM's check is off or hasn't run).
- **Readiness:** the backend is chosen synchronously when `Networking` is created
  (`None` → `unavailable` at once). Devices arrive asynchronously, so "no devices yet" is
  `loading` until `serviceReadyMs`. If there are still no Wi-Fi or wired devices then, the
  contract says `absent`, not `error`, and it recovers if one appears later (e.g. a USB
  adapter). The trade-off: an NM that is merely very slow also shows `absent` until its
  devices arrive.
- **Loopback:** NM lists `lo` here (`nmcli -t -f DEVICE,TYPE device` → `lo:loopback`, plus
  `p2p-dev-wlp1s0:wifi-p2p`). Quickshell 0.3.2 never shows it: `registerDevice` only creates
  Wi-Fi and Ethernet devices. The model still keeps only those two types, in case that
  changes.
- **Choosing the device:** Quickshell does **not** expose NM's `PrimaryConnection`. The
  model approximates it: a connected wired device beats Wi-Fi. If nothing is connected, a
  device that is `Connecting` gives `connecting`. *Known gap:* with wired and Wi-Fi both
  up and Wi-Fi holding the default route, the label says `wired`. If that matters later,
  read `PrimaryConnection` with a bounded `Process` (`gdbus`/`busctl`) on NM's
  `PropertiesChanged`; not in Stage 1.

### Current workspace
- **Per output:** `derive(input, cfg, output)` takes the bar's output name. Each bar
  (one per screen, from `Variants`) gets its own `WorkspaceContract` instance bound to its
  screen's `name`. The contract describes the workspace shown **on that output**, not the
  globally focused one. The model is shared; only the contract is per bar.
- **States:** `loading`, `ok`, `unmapped` (this output's active workspace isn't one of the
  configured slots, e.g. a named or special workspace), `unavailable` (no supported
  compositor detected), `error` (an adapter was chosen but wasn't ready by the deadline,
  or IPC failed).
- **Fields:** `slot` (the active one on this output, 1..N or null), `name`, `output`,
  `outputFocused` (whether this output holds focus), `activeSlots` (the set of active
  slots on this output; can hold more than one on MangoWC, because the model exposes every
  active tag), `urgentSlots` (on any output, so a bar can hint at urgency elsewhere),
  `slotCount`, `compositor`, `existingSlots` (the slots with a workspace on this output),
  `slotNames` (Stage 10e: each slot's configured name, `workspaces.names`, "" where none).
  Several active slots: debug and plain show the label (`1+3`), brut marks each slot.
- **Slot meaning differs by compositor** (verified, see API notes): on Hyprland and Sway a
  workspace number is global and lives on one output at a time, so slot 3 shows on at most
  one bar. On MangoWC tags are per output, so slot 3 can be active on two bars at once
  with different windows.
- *Inference:* the adapter's `output` strings (Hyprland monitor names, ext-workspace
  group outputs) match `ShellScreen.name`, since both come from the `wl_output` name. A
  manual multi-monitor check confirms it (validation, Tier B).
- **Label:** `slot` as a numeral, used in the debug bar only. The real presentation draws the
  slot's symbol.
- **Level:** `notice` when any other slot is urgent, otherwise `normal`.
- **Actions (Stage 3a):** `activate {slot}` for slots 1..count, `closes` set. Enabled when the
  adapter `canActivate`, the slot isn't current, and (ext-workspace) a workspace with that
  index exists in this output's group; Hyprland would create it. `detail.existingSlots` lists
  this output's. On ext-workspace it calls `Windowset.activate()`. On Hyprland it sends
  `Hyprland.dispatch("hl.dsp.focus({ workspace = N })")` (Lua config; `workspace N`
  otherwise), the syntax the owner checked by hand. Hyprland reports no error through
  Quickshell, so a switch that didn't happen shows as an unchanged slot. *Known gap:* a
  workspace that doesn't exist yet is created on the focused monitor, which with two
  monitors may not be the clicked bar's.
- **Trigger:** compositor events through the adapter. No polling.

### Tray (Stage 2)
- **Host:** `Quickshell.Services.SystemTray`. Touching the singleton registers
  `org.kde.StatusNotifierWatcher` if the name is free, and a host with whoever owns it
  (headless: the shell owned the watcher; items started before it registered once it
  appeared). Items arrive by D-Bus signals; no polling.
- **States:** `loading` (no items and the probe hasn't answered), `ok` (≥ 1 item),
  `empty` (none), `error` (the probe failed: no watcher, no host registered, or no answer
  by `processMs`). No `unavailable`: Quickshell can't report "SNI unsupported".
- **Probe:** Quickshell only logs watcher/host failures. So 1.5 s after start (the
  registration is asynchronous), one `busctl --user get-property
  org.kde.StatusNotifierWatcher … IsStatusNotifierHostRegistered` with a deadline of
  `processMs` (busctl's own timeout is half that). `b true` → fine; anything else → `error`
  naming the cause. Once only: if the watcher's owner changes later, nothing notices
  (*known gap*; a restart re-probes).
- **Fields:** `items: [{key, id, title, status (active|passive|needsAttention), icon,
  tooltip, hasMenu, onlyMenu}]`. `key` is `<id>#<n>` (n counts repeats of an id), so a
  stale key from a click fails explicitly instead of hitting another item.
- **Label:** the item count. **Level:** `notice` if any item needs attention.
- **Actions:** `activate`, `secondaryActivate`, `scroll {delta, horizontal}`, `menu
  {window, x, y}`, each with `{key}`. `menu` is enabled only if some item has one. The
  pure `validate()` (tested in node) checks id, enablement, key and arguments; then
  `TrayModel.act()` calls the item. `menu` needs the bar's window, which the presentation
  passes in: the one place a visual object crosses into the model, as an opaque handle.
- **Debug view:** `TrayDebug.qml`, one 24 px icon per item. Left click activates (opens
  the menu for menu-only items), right click opens the menu, middle is secondary, wheel
  scrolls. With no items it shows the generic text.

## Compositor adapter
Each adapter exposes one plain `value` (what the workspace contract reads), plus
`canActivate`:
```
value: { kind:          "hyprland" | "ext-workspace" | "none"
         status:        "loading" | "ready" | "unavailable" | "error";  error: string
         focusedOutput: string | null   // null on ext-workspace: the protocol has no focus
         workspaces:    [{ key, index /* int|null */, name, output, active, focused, urgent }] }
canActivate: bool, activateNote: string   // also inside `value`
activate(output, slot) → "" | error       // Compositor.activate routes to the loaded adapter
```
- **Selection** (`compositor` in config, default `auto`):
  1. **Hyprland only if its socket answers.** An inherited `HYPRLAND_INSTANCE_SIGNATURE`
     alone isn't enough (it leaks into nested sessions and test harnesses). With the
     variable set, `Compositor.qml` opens a `Socket` (Quickshell.Io) on
     `$XDG_RUNTIME_DIR/hypr/$SIG/.socket.sock` (falling back to `/tmp/hypr/$SIG/`, the
     same paths Quickshell's Hyprland IPC uses), writes `j/version` and waits for a JSON
     reply containing `"version"`, bounded by `deadlines.processMs`. A reply selects
     `hyprland`. A socket error (a stale signature fails at once with ServerNotFound) or
     the deadline falls through to step 2. Probed on live Hyprland and with a bogus
     signature; see API notes.
  2. If `WindowManager.windowsets` turns non-empty before `serviceReadyMs`, use
     `ext-workspace` (MangoWC, Sway). This must come after step 1: Hyprland also
     advertises ext-workspace, but with `canActivate: false`.
  3. Otherwise `none`, which gives the contract state `unavailable`. That's a detection
     result, not a hung wait.

  A forced `compositor: "hyprland"` (or `"ext-workspace"`) skips detection and loads that
  adapter directly, so a wrong setting shows as `error` at the deadline. `"none"` (Stage 10d)
  skips detection and loads no adapter: the path for dwl and any compositor with neither IPC
  (workspace `unavailable`, everything else works; a headless run covers it, validation).
  Tests only: `SHELLF_WORKSPACE_FIXTURE=<json>` loads `FixtureAdapter.qml`, workspaces from a
  watched file (several active slots on one output, as MangoWC's tags give). `Compositor.qml`
  loads only the chosen adapter via `LazyLoader`, so the Hyprland singleton is never
  touched unless step 1 succeeded or it was forced. Changing `compositor` in the config
  re-runs detection. Every choice is logged with its reason (`shellf compositor: selected …`).
  *Implementation notes:* a missing socket fails synchronously inside `connected = true`, so
  the deadline is armed first and failures are handled on the next event-loop turn
  (`Qt.callLater`). `WindowManager.windowsets` has no notify signal, so it is followed by a
  binding, not `Connections`.
- **Hyprland:** `Hyprland.workspaces`, `focusedWorkspace` and `focusedMonitor`. Index
  rules are under "Normalization". Named and special workspaces map to the `unmapped` state.
- **ext-workspace:** `index` is the leading integer of the name (`"3"`, `"3: www"`), else the
  position of a name match in `workspaces.names`, else `coordinates[0]`, else null
  (`unmapped`). Changed in Stage 1 from "coordinates first, then list order": Sway sets no
  coordinates and lists only existing workspaces, so list order mapped named workspaces to
  wrong slots. Hyprland's ext-workspace reported `coordinates [2]` for workspace `"2"`, so
  coordinates look 1-based there (*inference*). MangoWC doesn't seem to set coordinates; if
  its tag names aren't numbers, set `workspaces.names` to match them.
- A workspace group spanning several outputs is listed once per output.
- **Slots:** the workspace model maps `index` to slots `1..workspaces.count` from config.
  Hyprland only lists workspaces that exist, so slots come from config, not from the
  compositor list. Workspaces outside the slot range are `unmapped`.
- **Several active slots** (MangoWC shows more than one tag at once): `detail.activeSlots`
  lists every active slot of the output, `slot` is the focused one (else the lowest). Plain,
  scene-stub and scene-stub-inbar render it without errors (validation, Stage 10d); how a
  skin shows it is the skin's (brut's design comes in a brut stage).
- **Compositor-specific call sites** (Stage 10d audit; `tests/static.sh` enforces the rule
  below):

  | Where | What | Hyprland | ext-workspace (Sway, MangoWC) | none (dwl) |
  |---|---|---|---|---|
  | `model/compositor/Compositor.qml` | detection: `HYPRLAND_INSTANCE_SIGNATURE`, a `j/version` probe on Hyprland's socket, `Quickshell.WindowManager.windowsets` | selects `hyprland` | selects `ext-workspace` | selects `none` (forced, or nothing found) |
  | `model/compositor/HyprlandAdapter.qml` | `Quickshell.Hyprland`: workspaces, focused monitor; `Hyprland.dispatch` (`hl.dsp.focus`, or `workspace N` on hyprlang) to switch | loaded | never loaded | never loaded |
  | `model/compositor/ExtWorkspaceAdapter.qml` | `Quickshell.WindowManager`: windowsets, `activate()` | never loaded | loaded | never loaded |
  | `model/LayoutModel.qml` | `Quickshell.Hyprland` events, `hyprctl -j activeworkspace` / `hl.workspace_rule`, `mmsg` (`get`/`watch`/`dispatch setlayout`) | per-workspace layout read and set | MangoWC (`MANGO_INSTANCE_SIGNATURE`): active layout read, watch, set; Sway: `unavailable` | `unavailable` |
  | `model/LockModel.qml` | `hyprctl devices -j` for Caps Lock | read from the compositor | not run: the view infers Caps Lock from typed letters | not run: inferred |
  | `model/compositor/FixtureAdapter.qml` | tests only (`SHELLF_WORKSPACE_FIXTURE`) | — | — | — |

  Everything else (contracts, presentation, skins, the four windows, the lock surfaces,
  in-bar expansion) is compositor-neutral: layer-shell and session-lock only.
  **Rule:** compositor-specific code lives only in `model/compositor/` and in models that
  report `unavailable` without their compositor (`LayoutModel`, `LockModel`'s Caps Lock
  read). No skin, view, presentation or contract file references `Quickshell.Hyprland`,
  `hyprctl` or `Hyprland.dispatch` (static.sh). MangoWC is a full target for every skin;
  dwl is second class: the core must work through `none`, skins need not.

## Config file
One JSON file, `$XDG_CONFIG_HOME/shellf/config.json`.
- **JSON with `//` comments.** `config/parse.mjs` strips `//` line comments before
  `JSON.parse`, matching `dist/config.example.json` and `session/config/shellf/config.json`.
- **Reading:** `FileView { watchChanges: true; onFileChanged: reload() }`, and its `text()`
  goes to `config/parse.mjs`, which uses `JSON.parse`. We don't use `JsonAdapter`: on a
  parse failure it only logs a warning and keeps its old values, with no signal QML can
  see, so the error couldn't be shown (verified in source).
- **Parse failure** (bad syntax, comments, not an object, or an empty or half-written file
  caught mid-save): keep the **last good config** in force, and set the `config` contract
  to `error` with the parse message and "using last good config". At startup, with no
  last good config, use the defaults with the same error. The next good save clears it.
- **Invalid values** in a file that parses: each bad key falls back to its default, and the
  contract shows `error` with detail naming the key. Missing keys take the defaults
  (`config/defaults.mjs`) silently; that's normal. Unknown keys (typos) are reported as
  errors and ignored. `criticalPercent` above `warnPercent` resets both. A missing file
  means all defaults, contract state `absent`.
- **Creating the file while running** is picked up (headless test, ~50–100 ms). FileView
  watches the file *and its parent directory*, so creation in an existing `shellf/` works
  on its own. If `shellf/` itself is missing, that watch can't be set up, so `Config.qml`
  watches the directory path with a second FileView, active only while both the file and
  the directory are missing. That one watches *its* parent (`~/.config`) and fires when
  `shellf/` appears; the config watcher is then rebuilt (by toggling `watchChanges`) and
  reloaded. Verified necessary: with it disabled, the test fails. Only one level: if the
  parent is missing too, a restart is needed.
- **Watching survives atomic saves** (write temp file, rename over), as editors do:
  verified by the headless harness.
- `SHELLF_CONFIG` overrides the path (used by tests and the live visual check).
- Bars are created only after the config is read or found missing, so a bar never starts
  on the wrong edge.
- Nothing fails silently; the debug bar shows the `config` contract.
```json
{
  "bar":        { "edge": "left", "thickness": 56 },
  "presentation": { "default": "skin", "overrides": { "clock": "debug" } },
  "appearance": { "skin": "plain", "scheme": "dark" },
  "compositor": "auto",
  "workspaces": { "count": 6, "names": [] },
  "clock":      { "format": "HH:mm", "dateFormat": "ddd d MMM" },
  "battery":    { "warnPercent": 20, "criticalPercent": 10 },
  "volume":     { "step": 5 },
  "brightness": { "step": 5 },
  "power":      { "confirmMs": 10000 },
  "dryRun":     false,
  "apps":       { "terminal": ["kitty"], "launcher": ["fuzzel"] },
  "layout":     { "cycle": ["dwindle", "scrolling"] },
  "notifications": { "enabled": true, "dnd": false, "timeoutMs": 5000, "historyMax": 50, "popupsMax": 4 },
  "polkit":     { "enabled": false, "timeoutMs": 120000 },
  "deadlines":  { "serviceReadyMs": 8000, "processMs": 3000 }
}
```
- **Edge:** `Bar.qml` sets `anchors { left: edge === "left"; right: edge === "right"; top: true; bottom: true }`
  and `exclusiveZone: thickness`. Any value other than `left` or `right` is a config error,
  and the bar falls back to `left`.
- **Presentation:** each bar region is a `Loader` (Skins, above). Mode `debug` loads the
  generic `debug/DebugItem.qml`; `skin` loads the active skin's view by URL (plain:
  `PlainItem.qml`). A component may have its own file per mode (`tray`: `TrayDebug`,
  `TrayPlain`). If the file fails, the region logs it and loads debug; `skin` without a
  usable skin is debug outright.
- **Deadlines:** `serviceReadyMs` defaults to 8 s because the Inspiron's HDD makes cold
  starts slow. Tune it on the primary target.

## Bounded waits
- **Service readiness:** each model starts a single-shot `Deadline` when it first touches
  its singleton. If the model is still `loading` by then, it goes to `error` with
  `"<service> did not become ready within N ms"`. If readiness arrives late, the model
  recovers to the real state.
- **`Process` fallback:** Process has no timeout property. The pattern is a single-shot
  `Timer`: on expiry, set `running = false` (SIGTERM), then `signal(9)` if it's still
  running after a grace period. The model goes to `error` with the command and the elapsed
  time. `signal(n)` sends any signal number in 0.3.2 (`kill(pid, n)`; a no-op when not
  running), verified in source.
- **Socket and D-Bus waits that Quickshell does internally** (Hyprland IPC, D-Bus
  `GetAll`) are not exposed with timeouts. The readiness deadline above is the bound on them.

## Multiple monitors
- One bar per screen in `Quickshell.screens`, each with its own workspace contract (above).
- **No mirroring mode in the shell.** Mirroring is the compositor's job. Of the three
  compositors only Hyprland mirrors (`mirror` in the monitor rule); Sway and MangoWC have
  no output mirroring in source.
- **Hyprland mirrors don't appear as screens:** Hyprland removes a mirroring monitor's
  `wl_output` global and leaves it out of `j/monitors`, so neither `Quickshell.screens`
  nor `Hyprland.monitors` lists it, and no bar is created for it. The mirror shows the
  source output's bar. Its workspaces are moved to another monitor when mirroring starts.
  (Verified in source; not yet run with a second display: manual check.) The rule "if a
  mirror appears as a screen, the bar skips it" therefore needs no code now. If the
  manual check shows otherwise, the skip goes in `shell.qml`'s screen filter.
- In Lua config: `hl.monitor({ output = "HDMI-A-1", mode = "preferred", position = "auto",
  mirror = "eDP-1" })`. `mirror` is a string naming the source output.

## Memory (method since Stage 10d)
One method, one script: `tests/memory/measure.sh` (header has the details). Each commit is
exported with `git archive` and run with `qs -p` in the script's own headless Sway (1920×1080,
software rendering, private session bus), one instance at a time, rounds alternating. Inputs
are the same for every commit and none come from the host: the harness's wpctl and
brightnessctl stubs, PipeWire unreachable, storage on a bus that doesn't exist, dry run,
polkit and notifications off, config, state and runtime dirs in the run's folder, bar on
the left. 45 s after the first IPC answer it reads `/proc/<pid>/status` (VmRSS, RssAnon,
RssFile) and `smaps_rollup` (Pss and its anon/file split, USS = Private_Clean +
Private_Dirty), and how many processes map libQt6Quick.
- **Reproducibility** (Inspiron, `main` = 10b's tree, five runs in one session): USS
  80.2–80.9 MB (spread 0.7), RSS 265.7–266.9, PSS 125.1–131.0 (spread 5.9: all of it in
  Pss_File, the libraries' resident pages, 45.6–51.2). Between two sessions the same tree
  read PSS 129.5 and 125.5 with USS 80.6 and 80.9. **USS is the figure to compare**; PSS
  moves with whatever else maps the libraries and what the page cache holds.
- **Stages** (one session, two alternating rounds; MB):

  | Stage (commit) | USS | PSS | RSS |
  |---|---|---|---|
  | 6 (2cc089e) | 58.9 / 71.5 | 103.3 / 115.8 | 243.9 / 256.7 |
  | 6x (59fb45f) | 73.6 / 73.7 | 117.9 / 118.0 | 258.7 / 258.9 |
  | 7 (6024b0f) | 74.2 / 75.9 | 118.5 / 120.4 | 259.2 / 261.2 |
  | 8 (1e2ae93) | 78.3 / 78.4 | 122.6 / 122.8 | 263.4 / 263.4 |
  | 9 (361959c) | 77.7 / 77.9 | 122.0 / 122.4 | 262.9 / 263.2 |
  | 10a (37192e7) | 78.2 / 77.8 | 122.5 / 122.3 | 263.1 / 263.0 |
  | 10b (bd173a3) | 80.9 / 80.9 | 125.5 / 125.5 | 266.8 / 266.7 |
  | 10c (a09d11a) | 81.7 / 81.7 | 126.7 / 126.7 | 268.8 / 268.6 |

  Stage 6's first run is the session's first instance and reads 12.6 MB less anonymous
  memory than its second; no other commit does that (*inference:* cold caches, e.g. the
  desktop entries not yet read; treat a session's first run with suspicion). Steps larger
  than the 0.7 MB spread: 6 → 6x +2.1 (launcher matching, notification history), 7 → 8
  +3.2 (the lock), 10a → 10b +2.9 (skins), 10b → 10c +0.8 (borderline). 7 → 10c in all:
  +6.6 MB USS, +7.2 PSS.
- **The 117 → 136/158 MB question:** Stage 7's recorded 117.4 MB PSS reproduces here
  (118.5–120.4). The 158 (10b's report) and 136 (10c's) were both `main`, the same tree,
  which reads 125–131 here: the 22 MB between those two reports is method, not code. They
  read the real UDisks2 and PipeWire (with whatever disks and streams were there), and PSS
  with whatever else mapped the libraries and was resident at the time. The code did grow
  between Stage 7 and 10c, by about 7 MB, in the steps above.
- **Stage 10d at idle** (one session, two rounds, USS / PSS / RSS in MB): plain, a09d11a
  81.5 / 132.0 / 268.5 and 81.3 / 131.7 / 268.1; 10d 81.4 / 131.9 / 268.3 and 81.0 / 131.5 /
  268.0: no difference. scene-stub-inbar: a09d11a 78.5 and 81.5 USS, 10d 80.6 and 78.4 (a
  wider spread with this skin, the means 80.0 and 79.5): no difference. With
  `SHELLF_FRAME_METER=1` 10d reads 81.2 / 131.7 / 268.2: FrameMeter costs nothing measurable
  even on, and off no probe connects to anything.
- **Stage 10e, brut vs plain at idle** (`482543b`, one session, three rounds each, 1920×1080
  headless; MB, mean [min–max]): plain USS 81.5 [81.0–81.7], PSS 119.8, RSS 269.0; brut USS
  110.2 [108.4–112.9], PSS 149.1, RSS 299.7. brut costs **+28.7 MB USS**, over the brief's
  25 MB limit, accepted by the owner (2026-12-04) because brut's background was to replace
  hyprpaper. The owner then kept hyprpaper and brut's background was removed (`b33cd21`):
  at `b33cd21`, three rounds each, plain USS 81.5
  [81.3–81.9], PSS 119.9, RSS 268.9; brut USS 102.3 [101.2–104.1], PSS 141.2, RSS 291.9:
  **+20.8 MB USS**, within the 25 MB limit. The background had cost 7.9 MB USS. The rest
  is not broken down (*inference:* the fonts, two Plex families and Germania One, the
  Shapes icons, and brut's larger views).
- **Around an in-bar expansion** (scene-stub-inbar, its panel in the debug look; per module
  before, 3 s open, 10 s after the close; two rounds): open adds 0.1–3.4 MB USS (volume
  most, +3.3/+3.4: the first expansion of the session), the first close leaves 0.1–2.5 MB
  of it. Ten more open/close cycles of volume then bring USS **down** 3.3–4.8 MB (RSS the
  same): nothing grows per cycle, so the full-width bar's buffers (1280×720×4 ≈ 3.7 MB each)
  are freed when it narrows. What a first open leaves is first-use state (*inference:*
  compiled delegates, glyphs), not the window. The brief's "after returns to before within
  the spread" holds from the second cycle on, not for a module's first open.
- **Expanded content: created at open, for every module.** It is today's behaviour (the
  panel's PopoverCore gets the contract only while expanded; its delegates are created then
  and destroyed at the close). Keeping it loaded would hold the 0.1–3.4 MB above per module
  for nothing at rest. Creating it at open costs no frames: 11–12 frames over the 160 ms
  lift in every module, the largest gap between two 17–18 ms (60 Hz; FrameMeter's frame
  times), so no LazyLoader preloading. Measured on scene-stub-inbar only: plain doesn't
  expand in the bar (its skin opens popovers), and no shipped skin has a heavy list module
  yet; a long list in a future skin is worth measuring again with `-x expansion`.
- **`sourceSize`:** every `Image` in the shell sets it (bar icons, popover header, tray,
  storage, launcher rows, notification pictures at `cardIcon`, the polkit icon); the shadow
  is a `BorderImage`, whose `sourceSize` is read-only, at its own 34×34. Nothing to add.
- **Launcher over 40 opens** (`-x launcher`, the host's desktop entries and icons): USS
  81.6 → 96.4 after the first open → 90.4 (10) → 91.8 (20) → 90.5 (40). The first open
  costs about 15 MB, of which about 9 stays; after that it is flat (Stage 6 recorded +17 MB
  over 40, by an older method). Every launcher icon already had `sourceSize`, so the
  retained part is the content's caches (*inference*, as in Stage 6), bounded.
- **Live shell** (read-only, `tests/live/uptime-sample.sh`, one sample): after about 6 h up,
  PSS 131.9, RSS 215.1, RssAnon 96.6, USS 101.6 MB. Long-uptime samples are the owner's run
  (validation, Tier B).

## API notes
Installed: **Quickshell 0.3.2** (Arch package), **Hyprland 0.57.2** (Lua config, `configProvider: lua`),
**Sway 1.12**, Qt 6.12.1. MangoWC is **not installed** on this machine.
"Types file" means the installed `/usr/lib/qt6/qml/Quickshell/**/*.qmltypes`.
"Probe" means a throwaway QML run in this session (headless Sway, or read-only on live Hyprland).

| Area | Status | Notes |
|---|---|---|
| `PanelWindow` anchors / `exclusiveZone` / `exclusionMode` / `margins` / `aboveWindows` / `focusable` | **verified** (types file, probe) | Left-anchored 48 px bar with exclusive zone rendered correctly under headless Sway. |
| `WlrLayershell.layer` (`Background`/`Bottom`/`Top`/`Overlay`), `namespace`, `keyboardFocus` (`None`/`Exclusive`/`OnDemand`) | **verified** (types file, probe) | |
| `Variants { model: Quickshell.screens }` | **verified** (types file, probe) | `ShellScreen` has `name`, geometry and DPR. |
| `SystemClock` precision `Minutes` | **verified** ([clock.cpp @ v0.3.2](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/core/clock.cpp)) | Fires on the minute boundary and re-aligns every tick. *Inference:* QTimer runs on the monotonic clock, so after resume from suspend the clock may show a stale minute for up to 60 s. Manual check. |
| `Quickshell.Hyprland` `Hyprland` singleton | **verified** (types file, probe on live Hyprland) | `focusedMonitor`, `focusedWorkspace`, `workspaces`, `monitors`, `toplevels`, `rawEvent(event)`, `dispatch(str)`, `usingLua`. **Null until the first IPC round trip**, so a deadline is needed. Workspace: `id`, `name`, `active` (active on its monitor), `focused`, `urgent`, `hasFullscreen`, `monitor`, `toplevels`. *Correction (Stage 1):* `refreshMonitors`, `refreshWorkspaces`, `refreshToplevels` **are** in the types file; Stage 0 missed them. Unused. |
| Hyprland `usingLua` / `dispatch` | **verified** ([connection.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/wayland/hyprland/ipc/connection.cpp), [qml.hpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/wayland/hyprland/ipc/qml.hpp)) | `usingLua` comes from `j/status` `configProvider == "lua"`. The doc says "Dispatcher syntax changes when using lua", but `dispatch()` sends `dispatch <str>` raw either way. Lua-mode syntax: see the next-but-one row (`hl.dsp.focus`), checked by the owner. |
| Hyprland socket2 parsing | **verified** (same source) | Not Lua-specific. Workspace state updates on `workspacev2`, `focusedmon`, `createworkspacev2`, `destroyworkspacev2`, `moveworkspacev2`, `renameworkspace`, `configreloaded`. |
| Hyprland workspace-animation start/end events | **not found** | Neither the wiki summary nor Quickshell's parser mentions one. Only the configured duration is known (`speed` in deciseconds). Not confirmed absent. |
| `Quickshell.WindowManager` (`Windowset`, `WindowsetProjection`, `screenProjection(screen)`) | **verified** (types file, [module.md](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/windowmanager/module.md), probes) | Backed **only by ext-workspace-v1**. On Hyprland 0.57.2 it returned 1 set: name `"2"`, `id` empty, `coordinates [2]`, **`canActivate: false`**. On Sway 1.12 it returned 1 set: `canActivate: true`, `coordinates []`. |
| UPower (`UPower.displayDevice`, `devices`, `onBattery`; `PowerProfiles`) | **verified** (types file, probe) | **`percentage` is 0–1** (the probe read `1` at 100 %). `timeToEmpty` read `1522799` while fully charged on AC, so it is ignored unless discharging. `ready` is false until `GetAll` returns. |
| Networking (`Networking.devices`, `backend`, `wifiEnabled` (rw), `connectivity`, `canCheckConnectivity`; `WifiDevice`, `WiredDevice`, `WifiNetwork.signalStrength`) | **verified** (types file, probe) | NM backend only (`NetworkBackendType`: `None`, `NetworkManager`). Lazy: devices are empty until NM answers. |
| PipeWire (`Pipewire.defaultAudioSink`, `PwNodeAudio.volume`/`muted`, `PwObjectTracker`) | **verified** (types file, probe) | Node audio properties need a `PwObjectTracker` binding. |
| SystemTray (`SystemTray.items`, `SystemTrayItem`, `menu` via DBusMenu, `QsMenuAnchor`) | **verified** (types file; headless runs, Stage 2) | Item: `id`, `title`, `status` (`Status.Passive/Active/NeedsAttention`), `category`, `icon` (a URL, e.g. `image://qspixmap/…` for an IconPixmap), `tooltipTitle`, `tooltipDescription`, `hasMenu`, `onlyMenu`, `menu`; `activate()`, `secondaryActivate()`, `scroll(int delta, bool horizontal)`, `display(QObject parentWindow, int relativeX, int relativeY)`. The shell owned the watcher on a private bus; an item that started first registered when it appeared. Activate/SecondaryActivate/Scroll and the menu's GetLayout reached a PyGObject test item. |
| `//@ pragma UseQApplication` | **verified** (headless run, 0.3.2) | Needed for `display()`: without it Quickshell logs "Cannot display PlatformMenuEntry as quickshell was not started in QApplication mode". With it, the menu is fetched. **Cost: ~2.2 MB RSS** (measured, below). `libQt6Widgets` is mapped either way: `qs` links it, so the pragma only constructs a `QApplication` instead of a `QGuiApplication`. |
| `LoggingCategory` in QML | **verified** (probe on live Hyprland, 0.3.2 / Qt 6.12.1) | Available with plain `import QtQuick`. `defaultLogLevel: LoggingCategory.Info` hides `console.debug(category, …)` until `qs --log-rules "<name>.debug=true"` (or `QT_LOGGING_RULES`) enables it; with no rule nothing is printed. |
| `UseQApplication` RSS | **measured** (Inspiron, Hyprland, 0.3.2; second-class numbers) | Dev instance from a copy of the tree with and without the pragma, defaults, one test tray item on the bus, menu never opened, read 15 s after first IPC answer, 3 alternating runs each. RSS: on 255.2/255.1/255.3 MB, off 253.1/252.9/253.2 MB (**+2.2 MB**). PSS: on 139.7–140.1 MB, off 137.6–137.8 MB (+2.1 MB). Opening a menu may add more (not measured). Tier C judges whether this matters. |
| Tray menu popup on a layer surface | **not verified** | Opened over IPC (no input event), Qt logs "Failed to create grabbing popup … parent window has received input", then "Cannot attach popup … not an xdg_popup". Wayland grants a grabbing popup only right after input, so this is expected over IPC. Whether a real right-click opens it on Hyprland: manual check. |
| Process `exited` vs `StdioCollector` | **verified** ([process.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/process.cpp), [datastream.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/datastream.cpp)) | `Process::onFinished` calls the stdout/stderr parsers' `streamEnded()` before `emit exited`, so `text` is final in `onExited`. *Inference:* Qt has drained the pipe before `finished`. |
| Types in files loaded by `Loader.setSource` | **observed** (0.3.2) | Inside `presentation/debug/TrayDebug.qml` (reached only via `setSource` from `Bar.qml`), the sibling `DebugItem` was "not a type", with or without `import "."`. *Inference:* Quickshell's scanner resolves types for files it scanned at load. Workaround: load siblings by URL (`Loader.setSource("DebugItem.qml")`). |
| `NotificationServer` | **verified** ([server.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/services/notifications/server.cpp), [notification.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/services/notifications/notification.cpp); probe and headless runs, 0.3.2) | **`expireTimeout` is the raw D-Bus value in ms** (−1, 0, 3000 read back), though its doc says seconds. Urgency enum Low 0, Normal 1, Critical 2. The server never expires anything itself. A notification is dropped (NotificationClosed at once) unless `tracked = true` in `onNotification`. Replacement updates properties in place and emits no new `notification`. `notify-send -i name` arrives as `image` = `image://icon/name` (an `image-path` hint), not `appIcon`. Registration: `registerService` without queueing; a failure only logs, and a `QDBusServiceWatcher` retries when the owner unregisters (headless: a second instance took over 0.1–1 s after the first quit). The server is a process-lifetime singleton (`instance()`), so the name is never released while `qs` runs (*inference from source*): undoing the handover needs a restart. Body passed raw (we sanitize). `GetServerInformation` → "quickshell". |
| `PolkitAgent` / `AuthFlow` | **verified** ([agentimpl.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/services/polkit/agentimpl.cpp), [flow.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/services/polkit/flow.cpp), [listener.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/services/polkit/listener.cpp); probe against a stand-in authority; live dev instance, 0.3.2) | Registers at `/org/quickshell/PolkitAgent` for `polkit_unix_session_new_for_process(getpid())`; failure only logs. No timeouts anywhere. A wrong password emits `authenticationFailed` and starts a new session. **Bugs:** (1) a second request while one is open replaces `flow` and the first is never answered (`initiateAuthentication` activates when its queue has one entry; the queue is always empty while a flow is open): seen headless, the first hung until the agent exited; worked around in PolkitModel. (2) A session that fails synchronously (a group identity, or a uid with no passwd entry: `polkit_agent_session_initiate` completes at once) makes `completed()` → `setupSession()` recurse until `qs` crashes: **reproduced** (Stage 5x, offscreen `qs` on private buses, stand-in authority): ~9,100 repeats of the GLib warning, then Quickshell's crash handler, exit 255; stack `polkit_agent_session_initiate` → `g_signal_emit_by_name` repeating. polkitd expands groups to users, but passes `unix-user` identities from rules unchecked. `Identity` isn't exposed to QML (opaque in the types file; `selectedIdentity.name` reads undefined), so the dialog can't say which user. `authenticationRequestCancelled` is emitted after `flow` is already null. Inside a change handler, sibling properties can still read their old values (`inputPrompt` after `isResponseRequiredChanged`); bindings settle. `isResponseRequired` is briefly true with an empty prompt before PAM's "Password: ". |
| polkit 128 session lookup | **verified in source** ([polkitunixsession-systemd.c](https://github.com/polkit-org/polkit/blob/128/src/polkit/polkitunixsession-systemd.c), [polkitbackendsessionmonitor-systemd.c](https://github.com/polkit-org/polkit/blob/128/src/polkitbackend/polkitbackendsessionmonitor-systemd.c)); live | Client and daemon both fall back from `sd_pid_get_session` to `sd_uid_get_display`, so an agent and a requester outside any session (systemd user units, tmux) map to the graphical session. The probe's subject was session `c1`, the Hyprland session. |
| polkitd and a vanished agent | **verified** ([polkitbackendinteractiveauthority.c](https://github.com/polkit-org/polkit/blob/128/src/polkitbackend/polkitbackendinteractiveauthority.c): name-owner-changed → `authentication_agent_cancel_all_sessions`); live | `kill -9` of a dev instance mid-prompt: `pkexec true` got "Not authorized" 114 ms later. `pkexec` cancelled through the dialog: "Request dismissed", exit 126. |
| polkit helper and PAM | **verified** (source: [polkitagentsession.c](https://github.com/polkit-org/polkit/blob/128/src/polkitagent/polkitagentsession.c), polkitagenthelper-pam.c; `/usr/lib/pam.d/polkit-1` includes system-auth) | The socket helper (`/run/polkit/agent-helper.socket`, not setuid here) runs PAM `polkit-1` → `system-auth` with `pam_faillock`. Cancelling closes the helper's stdin: PAM_CONV_ERR → faillock counts a failure (observed for uid 65534; *inference* that it is the same for the owner, same stack). faillock.conf has only defaults (deny 3, fail_interval 900 s, unlock_time 600 s). |
| `dbus-monitor` as the user | **verified** (headless runs on dbus-daemon; live session bus, dbus-broker) | BecomeMonitor works without root; one line per NameOwnerChanged for the `arg0` name. **dbus-broker delivers nothing to a monitor rule with both `sender='org.freedesktop.DBus'` and `arg0=`** (either alone works; checked live with a throwaway name). dbus-daemon accepts the combination, so the headless runs passed while the live handover failed its "contract says ok" check twice (10:01 and the first rehearsal, both undone by the script). The rule now has no `sender=`. |
| Virtual pointer under headless Sway | **verified** (Sway 1.12; `tests/headless/vpointer.py`) | With no input devices the seat has no pointer (`capabilities 0`), so `seat … cursor press` reaches no client. A `zwlr_virtual_pointer_manager_v1` pointer (spoken over the raw Wayland socket) gives the seat a pointer; `motion_absolute` + `button` reached a Quickshell window. Hyprland also offers v2 (seen in xdph's log). |
| `WlSessionLock` / `WlSessionLockSurface`, `PamContext` | **verified** (types file, probe on Sway) | `secure` turns true once the compositor confirms the lock. Lock and unlock by property work. |
| `Greetd` module | **verified exists** (types file) | Relevant only if "logging in" means a real greeter. |
| Video on a Background-layer window | **verified on headless Sway** (probe) | `MediaPlayer` + `VideoOutput`, FFmpeg backend (`libffmpegmediaplugin.so`); it reached `BufferedMedia` and rendered. **Not tested on Hyprland, and not for cost on HD 620.** |
| Video on the lock surface | **verified on headless Sway** (probe) | Same pipeline inside `WlSessionLockSurface`; frames visible in the screenshot. Not tested on Hyprland. |
| Generic D-Bus from QML | **not found** | No `Quickshell.DBus` module in the installed qmldirs. The source tree has an internal `dbus/` directory that isn't exposed. Fallback: `Process` running `gdbus`/`busctl`. |
| UDisks2 | **not in Quickshell; used through gdbus** (udisks2 2.12.0, glib2's gdbus; read live, read-only) | `gdbus call --system … GetManagedObjects` works unprivileged (15 kB here, parsed in 4 ms). `gdbus monitor --system --dest org.freedesktop.UDisks2` works unprivileged (a signal match); `busctl monitor` does not ("BecomeMonitor failed: Access denied"). gdbus prints "Monitoring signals…" and "The name … is owned by …" first, then one line per signal. LUKS: the `Encrypted` interface, `CleartextDevice` "/" when locked; the cleartext block has `CryptoBackingDevice`. `udisksctl unlock --object-path block_devices/X --key-file /dev/stdin` sends `keyfile_contents` (seen on the fake) and reads a pipe to EOF. |
| `Process.stdinEnabled` / `write()` | **verified** ([process.cpp @ v0.3.2](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/process.cpp)) | `write` sends UTF-8 to the running process; `stdinEnabled = false` calls `closeWriteChannel()` (EOF); false at start closes stdin before the program runs. Used by Command's `input`. |
| `WlSessionLock` / `WlSessionLockSurface` | **verified** (types file; [session_lock.cpp @ v0.3.2](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/wayland/session_lock.cpp); headless probe and tests) | `locked` rw, `secure` (the compositor's locked event), `unlock()`; the change signal is `lockStateChanged` (handler `onLockStateChanged`, not `onLockedChanged`). Destroyed while locked: "Session lock object was destroyed without unlocking. The session will stay locked" (on purpose; seen on a clean quit). A live reload passes the lock to the new generation (seen in the tests). A second client while one holds the lock is refused (`locked` false). |
| Lock client death | **verified**: Hyprland 0.57.2 from [SessionLockManager.cpp](https://github.com/hyprwm/Hyprland/blob/v0.57.2/src/managers/SessionLockManager.cpp) and [protocols/SessionLock.cpp](https://github.com/hyprwm/Hyprland/blob/v0.57.2/src/protocols/SessionLock.cpp); Sway 1.12 by probe | Hyprland: the protocol's `m_locked` is cleared only by `unlock_and_destroy` (or `forceUnlock`), so a dead client leaves the session locked (the lockdead screen); a new client is accepted only with `misc:allow_session_lock_restore` (owner: true). No unlock dispatcher among 0.57.2's Lua dispatchers. Sway: red "abandoned lock" screen, stays locked, a new client may take over. MangoWC: *unverified*. |
| `PamContext` | **verified** (types file; [qml.cpp, conversation.cpp, subprocess.cpp @ v0.3.2](https://github.com/quickshell-mirror/quickshell/tree/v0.3.2/src/services/pam); tests) | Defaults: config `login`, configDirectory `/etc/pam.d`, the current user. Runs `pam_authenticate` only, in a forked process (`pam_start_confdir`); `abort()` SIGKILLs it. `completed(Success \| Failed \| MaxTries)` for PAM_SUCCESS / PAM_AUTH_ERR / PAM_MAXTRIES; any other code is `error(TryAuthFailed)` (e.g. pam_exec's PAM_SYSTEM_ERR, faillock's PAM_PERM_DENIED). Messages via `pamMessage` with `message`, `messageIsError`, `responseRequired`. A custom config directory works as a normal user (the tests' PAM stack). |
| faillock as the user | **verified** (Arch, read-only) | `/run/faillock/<user>` is the user's own (rw-rw----, <user>:root), so `faillock --user <user>` works without root; other users' tallies are refused. With `dir=`, pam_faillock works for a normal user on a private directory (the tests). Output: "When Type Source Valid" rows in local time. A success through `authsucc` empties the tally (seen). |
| hypridle `inhibit_sleep = 3` | **verified** ([Hypridle.cpp @ v0.1.8](https://github.com/hyprwm/hypridle/blob/v0.1.8/src/core/Hypridle.cpp)) | Waits for `hyprland-lock-notify-v1`'s locked event, which Hyprland sends for any session-lock client: a shellf lock holds suspend off as swaylock's did. |
| `hyprctl devices -j` caps lock | **verified** (live, read-only) | Each keyboard has `capsLock`, `numLock`, `main`. |
| QML JS regex flags | **observed** (0.3.2 / Qt 6.12.1) | The `s` (dotAll) flag is rejected ("Invalid regular expression flag 's'", the module fails to load); node accepts it, so unit tests don't catch it. Use `[\s\S]`. |
| `Process`, `StdioCollector`, `SplitParser`, `Socket`, `FileView`/`JsonAdapter`, `IpcHandler` | **verified** (types file; [process.hpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/process.hpp)) | No timeout property. `running = false` sends SIGTERM; `startDetached()`. |
| `Process.signal(int)` | **verified** ([process.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/process.cpp)) | `kill(pid, signal)` with any number; does nothing if not running. |
| `JsonAdapter` parse failure | **verified** ([jsonadapter.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/jsonadapter.cpp)) | `QJsonDocument::fromJson`; on error it logs `qmlWarning` and returns, keeping old values. No QML-visible error, and empty data is skipped silently. Comments are rejected. So the config uses `FileView.text()` + `JSON.parse`. |
| `FileView.watchChanges` | **verified** ([fileview.hpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/fileview.hpp)) | Default false. It only emits `fileChanged()`; the content reloads only if the handler calls `reload()`. |
| `Socket` (Quickshell.Io) as a Hyprland probe | **verified** (probe on live Hyprland 0.57.2, read-only) | `path`, `connected`, `write`, `flush`, `parser`, `error(LocalSocketError)`. `j/version` to `.socket.sock` returned the version JSON, then `error 1` (peer closed, expected). Bogus signature: `error 2` (ServerNotFound) at once. |
| `.mjs` shared by QML and node | **verified** (probe under headless Sway; node v26.13.1) | `import "lib/derive.mjs" as D` in QML, and `import()` in node, loaded the same file, which itself `import`s a sibling `.mjs`. Identical output. |
| `Qt.quit()` / `Qt.exit(code)` | **verified** ([generation.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/core/generation.cpp); probe under headless Sway) | *Correction (Stage 1):* both work, but they are connected only after the root's `Component.onCompleted`. Called there (as the Stage 0 probe did) they are a no-op ("no receivers"). Called later, `Qt.exit(3)` made `qs` exit with code 3. The harness ends instances with the shell's IPC `quit()`. |
| `Networking.connectivity` / primary connection | **verified** ([nm/backend.hpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/network/nm/backend.hpp), types file) | Bound to NM's global `Connectivity` D-Bus property. Enum `Unknown`, `None`, `Portal`, `Limited`, `Full`. Also `connectivityCheckEnabled` (rw) and `checkConnectivity()`. **`PrimaryConnection` is not exposed** anywhere in the module. |
| Hyprland mirror | **verified in source** ([Monitor.cpp `setMirror`](https://github.com/hyprwm/Hyprland/blob/v0.57.2/src/output/Monitor.cpp), [ProtocolManager.cpp](https://github.com/hyprwm/Hyprland/blob/v0.57.2/src/managers/ProtocolManager.cpp), [MonitorState.cpp](https://github.com/hyprwm/Hyprland/blob/v0.57.2/src/state/MonitorState.cpp), [Commands.cpp](https://github.com/hyprwm/Hyprland/blob/v0.57.2/src/ipc/s1/Commands.cpp)), 0.57.2 | Mirror's `wl_output` global is removed ("mirrored outputs should have their global removed"); `monitors()` skips mirrors, and `j/monitors` uses it unless `all` is passed. Workspaces on the mirror move to another monitor. Lua syntax: `mirror` string field of `HL.MonitorSpec` (`/usr/share/hypr/stubs/hl.meta.lua`, parsed in `LuaBindingsConfigRules.cpp`). **Not run** (no second display here). |
| Workspace ↔ output ownership | **verified in source** | Hyprland 0.57.2: `CWorkspace` has one `m_monitor` (`src/workspace/HLWorkspace.hpp`). Sway 1.12: `struct sway_workspace` has one `output` (`include/sway/tree/workspace.h`); no mirroring code. MangoWC 0.19.9 (main @ 7489df1, newer than the 0.19.4 read in Stage 0): a client has one `mon`, each monitor has its own `tagset`, and `VISIBLEON` requires `c->mon == m`, so tags are per output; no output mirroring. `isglobal` clients show on every tag of their own monitor. |
| Object spread in `.mjs` | **verified** (load error under Quickshell 0.3.2 / Qt 6.12.1) | `{ ...x }` → "Unexpected token `...'" and the whole config fails to load (`qs` exit 255). Array spread and `??` work. Node accepts object spread, so only a QML load catches it; `tests/static.sh` greps for it. |
| `SystemClock` early fire | **verified** ([clock.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/core/clock.cpp); headless runs) | It is a plain `QTimer` with the default coarse timer type, which Qt lets fire early or late. `setTime()` snaps to the *target* minute when the timer fires within ±500 ms, so an early fire shows a minute that hasn't started (seen at :59.991 and :59.949). There's no offset property (only `enabled`, `precision`, `date`, `hours`, `minutes`, `seconds`), so this can't be fixed in SystemClock. `ClockModel` holds early ticks instead (see Clock). |
| `FileView` directory watch | **verified** ([fileview.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/fileview.cpp) `updateWatchedFiles`; headless runs) | Watches the target *and its parent directory*. When the target appears, it emits `fileChanged`. The watcher is rebuilt only when `path` or `watchChanges` changes, so a directory created later isn't picked up by an existing watcher. Loading a directory path fails with `NotAFile`; a missing path fails with `FileNotFound`. |
| QML `Timer` (`QQmlTimer`) wakeups | **verified** (Qt 6.12.1 binaries; measured under headless Sway) | `qqmltimer.cpp` isn't installed, only `qqmltimer_p.h` (which requires `qml_animation`). `libQt6QmlMeta` imports `QPauseAnimationJob`, so a Timer is a pause job on the QML animation timer (`QQmlAnimationTimer`), and `libQt6Qml` has `QQmlAnimationTimer::closestPauseAnimationTimeToFinish`: when only pause jobs run, it sleeps until the nearest one ends instead of ticking per frame. *That last step is an inference from symbol names*; the measurement settles it. Context switches over 30 s (all threads, `/proc/<pid>/task/*/status`; `strace`/`perf` aren't installed), a `PanelWindow` alone vs. plus one item: nothing **0**; a running 10-min single-shot Timer **0**; a 1 s repeating Timer **30**; a running `NumberAnimation` **21891** (the method does catch per-frame ticks). Repeated runs gave the same zeros. So a running Timer costs nothing until it fires. Caveat: while a real animation runs, the pause jobs share its frame ticks; that cost belongs to the animation. |
| Idle wakeups of the whole shell | **measured** (headless Sway, defaults, after the 8 s deadlines) | 54 switches / 30 s; per thread over 60 s: main 25, a `QThread` 21, `QDBusConnection` 10, Wayland event threads 12, render 1 (the minute flip). No timer is running then, and the same window alone is 0, so this is event traffic. *Inference:* D-Bus signals from NM/UPower on the real system bus (the D-Bus thread is active). Not traced further; `dbus-monitor --system` on the Inspiron would confirm. |
| Live reload (`Quickshell.watchFiles`) | **verified** ([generation.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/core/generation.cpp), [rootwrapper.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/core/rootwrapper.cpp), docs; headless run) | Default true. Watches the files the QML scanner loaded (and their directories); a change with a different content hash triggers a soft reload at once, **no debounce** (zero-size writes are skipped). On a failed reload the old generation keeps running and also watches the new files, so a fix reloads again. Whether `.mjs` imports are in the scanned set wasn't checked (`scan.cpp`). A `git merge --ff-only` once produced one clean reload, but that was luck: the reload fires on the first changed file while git still writes the rest, and at the Stage 3b promotion it read a half-updated tree ("LayoutModel is not a type") and kept the old code (reproduced headless; a later change reloaded fine). So promote and rollback restart `shellf.service` after moving `live`. This is why the daily shell runs from its own worktree (validation, Dogfooding). |
| `qs -n` / `--no-duplicate`, `--no-color` | **verified** (`qs --help`, 0.3.2) | `-n` exits at once if the same config is running (exit code unchecked). Without `--no-color`, ANSI colours are written even to a non-tty. `qs` also writes its own log under `/run/user/<uid>/quickshell/by-id/`. |
| `pragma ComponentBehavior: Bound` | **used** | Used in files whose nested components (delegates, LazyLoader contents) use outer IDs. It makes the scoping explicit and clears qmllint's `unqualified` warnings. |
| `WindowManager.windowsets` | **verified** (types file; headless run) | Bindable property with **no notify signal**: `Connections { onWindowsetsChanged }` never fires, but a QML binding does follow it. |
| `Socket` failure timing | **verified** (headless run) | ServerNotFound is emitted **synchronously** inside `connected = true`. |
| `Networking.backend` | **verified** ([qml.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/network/qml.cpp)) | Chosen synchronously at construction (`nm->isAvailable()`); devices arrive later. |
| `LazyLoader` | **verified** (types file; used) | Non-visual loader (`active`, `item`, default `component`), so model files stay free of `Item`s. |
| `qs ipc --pid <pid> call <target> <fn>` + `IpcHandler` | **verified** (headless runs, live check) | Typed functions (`function dump(): string`) are callable from the CLI. Used by the harness. |
| FileView watch + atomic rename | **verified** (headless run) | Writing a temp file and renaming it over the config still triggers `fileChanged`. |
| NM connectivity on the Inspiron | **observed** (`nmcli`, `busctl`, read-only) | `nmcli networking connectivity` → `full`; `nmcli general` → `connected  full`. `ConnectivityCheckEnabled` true, URI `http://ping.archlinux.org/nm-check.txt` (Arch's packaged default). So `limited`/`portal` can be reported here. |
| `HyprlandWorkspace.activate()` (Lua mode) | **verified in source** ([workspace.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/wayland/hyprland/ipc/workspace.cpp)), 0.3.2 | With `usingLua` it dispatches `hl.dsp.focus({ workspace = "<name>" })` (name quoted), else `workspace <name>`. Only for workspaces that exist. The owner's hyprland.lua binds SUPER+N to `hl.dsp.focus({ workspace = N})`. Illuminated's logout used `hyprctl dispatch hl.dsp.exit()` in Lua mode. **Owner-checked on 0.57.2 (Lua config):** `hyprctl dispatch 'hl.dsp.focus({ workspace = 3 })'` put them on a new empty workspace (3 didn't exist; Hyprland creates it). Hyprland's log doesn't record workspace switches, so the number wasn't read back; the bar's slot label shows it on the first click. The adapter dispatches the number unquoted, as the owner's binds do. |
| `Windowset.activate()` | **verified** (types file; headless run, Sway 1.12) | Switched Sway to workspace 2 from the contract. Sway only lists workspaces that exist, and drops an empty one once left. A new window lands on the workspace its launcher was exec'd from (*inference*: the test window spawned from the driver appeared on 1 while 2 was focused). |
| Pipewire (`defaultAudioSink`, `PwNodeAudio.volume`/`muted`, `description`, `nickname`, `ready`) | **verified** (types file; probe on live Hyprland, read-only; headless) | Live: sink `alsa_output.pci-0000_00_1f.3.analog-stereo`, description "Built-in Audio Analog Stereo", nickname "ALC3246 Analog", volume 0.474, muted. With `PIPEWIRE_REMOTE` pointing nowhere: `ERROR quickshell.service.pipewire.loop: Failed to connect pipewire context. Errno: 112`, `ready` false, no retry seen. Writes not exercised on the live session (they'd change the owner's volume): Tier B. |
| `PowerProfiles` (`profile` rw, `hasPerformanceProfile`) | **verified in source** ([powerprofiles.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/services/upower/powerprofiles.cpp)); read on live Hyprland | Talks to `org.freedesktop.UPower.PowerProfiles`; if absent it tries to D-Bus-activate it and only logs on failure. Enum `PowerSaver 0`, `Balanced 1`, `Performance 2`. Setting needs a connected interface (else qCritical). Live read: `balanced`, all three profiles. |
| `Process` start failure | **verified in source** ([process.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/io/process.cpp)) | FailedToStart → `qWarning` "Process failed to start…", process dropped, `runningChanged`, **no `exited`**. `runningChanged` is emitted *after* `exited` on a normal finish. `startProcessIfReady()` clears its target flag when it starts, so starting again from inside `exited` works. The destructor `kill()`s a running child (checked: no `udevadm monitor` left after any harness instance quit). |
| `Quickshell.execDetached(list)` | **verified** (types file) | Used for pavucontrol. Not exercised with the real program (not installed); a PATH stub was launched. |
| Backlight uevents | **verified in source** ([backlight.c](https://github.com/torvalds/linux/blob/master/drivers/video/backlight/backlight.c), master; Inspiron runs 7.3.6) | `backlight_device_set_brightness()` ends with `backlight_generate_event(…, BACKLIGHT_UPDATE_SYSFS)` → `kobject_uevent_env(KOBJ_CHANGE)` + `sysfs_notify(actual_brightness)`. `udevadm monitor --kernel` runs as the user. That a key press on the Inspiron shows up in the contract: Tier B. |
| `brightnessctl -m` | **observed** (Inspiron) | `intel_backlight,backlight,1725,23%,7500`. |
| Layer-shell keyboard with wtype (test only) | **observed** (headless Sway, probe) | Each `wtype` run adds a virtual keyboard; Sway moves keyboard focus away and back (Qt logs "Ignoring unexpected wl_keyboard.leave event", with a bare `PanelWindow` too), and a key sent at once can be lost. `wtype -s 300` delivers reliably. On Hyprland the popover took focus (focus ring on the first button in a screenshot); typing in it on Hyprland: Tier B. |
| `Quickshell.Networking` actions (`Network.connect/disconnect/forget`, `known`, `connectionFailed(ConnectionFailReason)`, `WifiNetwork.security`, `WifiDevice.scannerEnabled`, `Networking.wifiEnabled` rw) | **verified** (types file; [network.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/network/network.cpp), [wifi.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/network/wifi.cpp)); read under headless Sway and live | `connect()` on a connected network only logs (qCritical). `connectWithPsk` exists for WPA/SAE but isn't used (new networks hand off to nmtui). Enums: security `Wpa3SuiteB192 … Open, Unknown`; fail reason `Unknown, NoSecrets, WifiClientDisconnected, WifiClientFailed, WifiAuthTimeout, WifiNetworkLost`. After a scan the headless run listed 11 networks from the host's NM. Connect/toggle not run for real (dry): Tier B. |
| `WlrLayershell.keyboardFocus` changed at runtime | **verified** (probe and tests, Sway 1.12; 0.3.2) | None → Exclusive → None on a live bar surface, two cycles: the surface gets and loses the keyboard; the exclusive zone is unchanged while the surface is widened to 1280. Not yet seen on Hyprland (manual check). |
| `WlSessionLock.lockStateChanged` on our own unlock | **observed** (0.3.2) | Not emitted when we set `locked` false ourselves; the release report hangs off our own `lockWanted` change instead. |
| `QQuickWindow.frameSwapped` per repaint | **observed** (headless Sway 1.12, Qt 6.12.1) | Two per repaint, in the same millisecond; the frame check counts a window's frames within 30 ms as one repaint. |
| QML method named `escape` | **observed** (Qt 6.12.1) | A compile error ("illegal method name"); renamed. |
| `Array.prototype.flatMap` in Quickshell's JS | **observed** (0.3.2) | Missing on a plain JS array in a QML binding ("Property 'flatMap' … is not a function"); use loops or `reduce`. |
| Config modules outside the config folder | **observed** (0.3.2) | `import "../../x"` from a config is refused ("Module path … is outside of the config folder"); the popover-host fixture copies `presentation/common` beside itself. |
| A `PanelWindow`'s `width` after `implicitWidth` changes | **observed** (0.3.2, Sway 1.12) | Follows only once the compositor configures the size; the in-bar expansion waits for that (bounded) before moving anything. |
| `var` property holding QObjects | **observed** (0.3.2 / Qt 6.12.1) | A `readonly property var` bound to a one-element JS array of `WifiDevice`s read back as the object itself ("flatMap of object WifiDevice is not a function"). Arrays of QObjects are built inside the expression or a function that uses them. |
| `Object.fromEntries` in Quickshell's JS | **observed** (0.3.2 / Qt 6.12.1) | "Property 'fromEntries' of object function Object() is not a function" in a QML function, as `flatMap`; use `reduce`. |
| `qmldir` in a directory of the config | **verified** (headless, 0.3.2) | `presentation/common/qmldir` listing every type there, FrameMeter as `singleton FrameMeter 1.0 FrameMeter.qml`: `import "common"` keeps working and the singleton is one instance (frame counts as before). A qmldir makes the directory import list only what it names, so a new file in `common/` needs a line. qmllint (6.12) reads it only when passed `-i <qmldir>` for files given by relative path (with absolute paths it finds it, but then warns twice about `Quickshell.Hyprland`). |
| `Loader.setSource(url, props)` failure | **observed** (Qt 6.12.1) | A component that compiles but can't be created (a `required property` the properties don't set) gives `status === Loader.Error` before `setSource` returns: the fallback can be decided synchronously. A property in `props` that the root lacks is a warning ("Cannot assign to non-existent property"), not a failure. |
| `qs -p <dir>` and edits in `<dir>` | **observed** (0.3.2) | Quickshell reloads the config when a QML file under it changes: a headless run from the working tree is disturbed by edits made while it runs ("Not ready" answers, state reset). Run long suites from a copy. |
| `qt.quick.dirty` logging category | **verified** (Qt 6.12.1) | `QT_LOGGING_RULES=qt.quick.dirty=true` prints each frame's `updateDirtyNodes()` with the dirty items: an empty list means a frame was asked for with nothing changed (Stage 10d's storage repaint). |
| `BorderImage.sourceSize` | **from the docs** (Qt 6) | Read-only on BorderImage (the image's own size); the shadow is 34×34 and decoded at that size. Not settable, so not set. |
| `Quickshell.Bluetooth` | **verified** (types file; [device.hpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/bluetooth/device.hpp), adapter.cpp); read live | See Bluetooth. Live: adapter `Blocked` (rfkill). Power/connect not run (blocked, and dry). |
| `FileView` `path`/`printErrors`/`blockLoading`/`preload` | **verified** (`/usr/lib/qt6/qml/Quickshell/Io/FileView.qml`, 0.3.2) | *Correction (Stage 4):* these are properties of a QML wrapper (`FileView.qml` over `FileViewInternal`), so they aren't in the C++ types file, which lists only `__path`, `__printErrors` etc. Stage 3b wrongly concluded `printErrors` didn't exist. The wrapper copies the public values into the `__` ones; use the public names. |
| `hyprctl -j getoption general:layout` | **verified** (live, read-only) | `{"option": "general:layout", "str": "dwindle", "set": true }`. `hyprctl eval` not run (it changes the live compositor). |
| `findmnt --poll`, `udevadm monitor --udev` | **verified** (run as the user) | Both start and wait. No orphan after any instance quit (Process kills its child). |
| Icon theme: `//@ pragma IconTheme <name>`, `QS_ICON_THEME`, `Quickshell.iconPath`/`hasThemeIcon` | **verified** ([launch.cpp](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/launch/launch.cpp); probe under headless Sway; live) | With neither set, Qt has no theme and nothing resolves (`hasThemeIcon` false, "Could not load icon"). The pragma is read at launch only and overrides the env var. With `IconTheme Adwaita`, `iconPath(name)` gives `image://icon/<name>`. Installed themes: Adwaita (588 symbolic icons, the configured GTK theme), AdwaitaLegacy, hicolor; Adwaita has every icon the plain skin uses except `battery-level-100-charging-symbolic` (100 uses `-charged`). |
| `MultiEffect` (QtQuick.Effects) colorization | **verified** (probe; screenshots) | Adwaita symbolic SVGs are filled `#2e3436`; `brightness: 1` then `colorization: 1` with `colorizationColor` gives the token color. Static: re-renders only when its inputs change. |
| `DesktopEntries` / `DesktopEntry` / `DesktopAction` | **verified** (types file; [desktopentry.cpp @ v0.3.2](https://github.com/quickshell-mirror/quickshell/blob/v0.3.2/src/core/desktopentry.cpp); headless fixtures) | `applications` leaves out `noDisplay`; `Hidden=true` masks the id (and so a lower-priority file of that id). Ids have no `.desktop`; a file in a subdir gets `sub-name`. A user copy in `$XDG_DATA_HOME` beat the system file in the fixture run. `command` is the parsed `Exec` without field codes. `OnlyShowIn`, `NotShowIn` and `TryExec` are not exposed (only in the private `entries` map). `execute()` uses `execDetached`, i.e. our cgroup, so it isn't used. |
| `Quickshell.iconPath(name, true)` | **verified** (types file overload `icon, check`); fixtures without icons showed an empty slot and logged nothing | Returns "" when the theme lacks the icon. An absolute `Icon=` path is passed as `file://…`: *inference*, not exercised. |
| `qs ipc -p <path> call …` with no instance | **observed** (0.3.2) | Exits 255 ("No running instances"), so a bind can fall back with `||`. Against a running but frozen instance (a probe under SIGSTOP) the call just waits: still waiting after 5 s. So the documented bind wraps it in `timeout 1`: exit 124 after 1011 ms, then the fallback. |
| `Loader.visible` bound to `item.visible` | **observed** (0.3.2 / Qt 6.12.1) | `visible` reads effective visibility, which depends on the Loader itself: once false it stays false (every plain item vanished in the first smoke run). Items expose `hiddenBySkin` instead. |
| MangoWC workspace state | **inferred from source** ([ext-workspace.c](https://github.com/mangowm/mango/blob/main/src/ext-protocol/ext-workspace.c), [wiki/ipc](https://github.com/mangowm/mango/wiki/ipc)), mango 0.19.4 | Advertises `ext_workspace_manager_v1` v1 with one workspace per tag, per output group, named from config `tags`, plus a temporary `"overview"` workspace. Sets active, urgent and hidden. Handles activate and deactivate. Coordinates don't seem to be set. Several tags can be active at once (tag bitmask). The alternative is `mmsg watch all-tags` (JSON over the `MANGO_INSTANCE_SIGNATURE` socket); its field names are **unverified**. Session lock: wlroots `wlr_session_lock_manager_v1_create` in `main.c`. **Nothing here has been run.** |
| `Loader` with `sourceComponent` (Stage 10a) | **verified** (probes, headless Sway, Qt 6.12.1) | An inline `Component` declared in a derived file (`pragma ComponentBehavior: Bound`) and loaded by a `Loader` in the base type's file is created in the derived file's context: it reads that file's ids (`pop.t`). A Loader can't set a `required property` on it, so the parts take a plain `ctx` property set by a `Binding`. **An inactive Loader keeps its last height**: the popover grew by the footer's height after any popover that had one, until the Loader was hidden as well (`visible: active`). `Column` skips a child of height 0 (no spacing added; measured). |
| Item `focus` vs `activeFocus` while the window loses the keyboard (Stage 10a) | **verified** (probe, headless Sway) | Each `wtype` run makes Sway send the popover a keyboard leave and enter. In between, `activeFocusItem` is null and every `activeFocus` is false; the scope's `focus` stays on the same button, and the same item has active focus again after. The dump reads `focus`. |
| `as` cast on `LazyLoader.item` (Stage 10a) | **verified** (runtime, qmllint) | `plainPopover.item as PlainPopover` works at runtime and gives qmllint the type (`info()`), instead of a `QObject` warning. |
| Layer surface with exclusive zone 0 next to the bar (Stage 10a) | **verified on Sway 1.12** (pixels); Hyprland: Tier B | Anchored left (or right) and top, `ExclusionMode.Normal`, margin 0: its near edge is exactly the bar's inner edge (x 56; 1223 on a right bar at 1280). (`expandFromAnchor` relied on it; removed in 10c.) |
| QML module presence at runtime (Stage 10b) | **verified** (probe under headless Sway, Quickshell 0.3.2 / Qt 6.12.1) | `Qt.createQmlObject("import <M>\nimport QtQml\nQtObject {}", parent)` in try/catch, the object destroyed at once. Throws with `qmlErrors[0].message`. Seen: `QtQuick`, `QtQuick.Effects`, `QtQuick.Controls`, `QtMultimedia`, `"QtQuick 2.15"` → importable; `No.Such.Module` and `QtQuick3D` → "module … is not installed" (only `QtQuick3D/SpatialAudio`, from another package, is on disk); `QtQuick3D.SpatialAudio`, whose qmldir and plugin exist but whose `libQt6Quick3D` doesn't → "Cannot load library …". So it tests what an import would do, not whether a directory exists. No log lines. The name is validated (dotted identifiers, optional version) before it reaches the source. |
| Loading skin QML by URL from outside the scanned tree (Stage 10b) | **verified** (probe) | A file under `tests/skins/` (not reached by Quickshell's scan) loads through `Loader.setSource(url)`, imports a relative directory of the shell (`import "../shell/common"`) and uses a sibling file as a type. `LazyLoader { source: url }` builds a `PanelWindow` from such a file. `Qt.createComponent(url)` gives `Component.Error` with the message for a file that doesn't parse or doesn't exist (the skin check). A live reload kept a changed `IpcHandler` function's old body until restart. Files outside the scan aren't watched for live reload. |
| Two bindings on one change (Stage 10b) | **observed** (headless Sway) | When one property feeds two bindings, either may run first. A `Variants` whose model and a `url` property both followed `wanted` built its window before `url` had updated (the background loaded nothing), so loaders follow their URL (`onUrlChanged`). In LockScreen, `locked` read `want` along two paths and was evaluated `false` for one step: Quickshell unlocked and locked again (new surfaces). `locked` now depends on `want` along one path only; `lockView.surfacesBuilt` in the dump checks it. |
| QML `Timer` accuracy (Stage 10b) | **measured** (headless Sway) | A 500 ms single-shot Timer started from a signal fired after 469 ms of wall time: it runs on the animation clock, which can lag. The unlock-hold deadline and scene-stub's hold check `Date.now()` and wait out the remainder. |
| Singleton and sibling types in `skins/brut` (Stage 10e) | **observed** (0.3.2, headless Sway) | A skin directory inside the scanned tree with its own `qmldir` (`singleton Tokens 1.0 Tokens.qml`): every view loaded by `Loader.setSource(url)` from it reads `Tokens` and uses sibling files (`Plate`, `BText`, …) as types, without an import. Contrast `presentation/debug/TrayDebug.qml`, whose sibling wasn't a type (that directory has no `qmldir`; *inference:* the qmldir is what makes the difference). qmllint needs `-i skins/brut/qmldir`. |
| `surfaceFormat.opaque` (Stage 10e) | **verified** (0.3.2, `Quickshell/_Window/quickshell-window.qmltypes`: `QsSurfaceFormat { opaque }` on every window), **observed** headless | The bar's window was created opaque (its colour was the solid ground): when it widened for an in-bar expansion, "transparent" came out black over the whole output. *Inference:* Quickshell picks an opaque surface when the colour at creation is opaque. The bar now sets `opaque: false`, keeps its colour transparent and draws the ground as a strip; `seeThrough` reads a window under it through the whole open and close. |
| `PanelWindow.mask` (`Region`) | **verified** (0.3.2, `Quickshell/quickshell-core.qmltypes`: `PendingRegion`), **observed** headless Sway | Bound dynamically to the `thickness`-wide strip while collapsed (`exp.name === ""`) and full `bar.width` while expanded, at both edges and both thicknesses (`96`/`56`). `maskClickThrough` and `inBarExpansion` verify pointer clicks beside the collapsed strip pass through to a window beneath before opening and after closing. |
| `font.features` (Stage 10e) | **verified** (Qt 6.12.1, `/usr/lib/qt6/qml/QtQuick/plugins.qmltypes`) | `QQuickFontValueType` has `features: QVariantMap` (read `features`, write `setFeatures`). brut sets `{ "tnum": 1 }` from tokens for tabular figures. Not checked: that Plex's `tnum` changes the rendered advance widths (a screenshot comparison would). |
| `FontLoader` (Stage 10e) | **verified** (same file: `QtQuick/FontLoader 6.0`, `source`, `name`, `status`) | brut loads its vendored Germania One by URL; `name` read "Germania One" once `Ready` (headless). |
| Qt Quick Shapes (Stage 10e) | **verified** (`QtQuick/Shapes/plugins.qmltypes`: `preferredRendererType`, `CurveRenderer`; `QtQuick/PathSvg 6.0`) | brut's icons: SVG path data from tokens in a `ShapePath`, stroked in a token colour, scaled from a 16-unit box. The curve renderer antialiases without multisampling; no shader of the skin's. |
| `Rectangle` per-corner radii (Stage 10e) | **verified** (`topLeftRadius` … `bottomRightRadius` in `QtQuick/plugins.qmltypes`) | A cargo strip follows only its plate's top corners. |
| `Image.Tile` (Stage 10e) | **verified** (the `FillMode` enum's `Tile`), **observed** headless | brut's patterns (scripts/gen-patterns.mjs, a few px each) tile seamlessly at 1×; not checked at a fractional scale. |
| `ScreencopyView` toplevel capture (0.3.2) | **verified** (`quickshell-wayland-screencopy.qmltypes`, `strings /usr/bin/qs` & `/usr/bin/mango`) | Quickshell 0.3.2 supports `ext_output_image_capture_source_manager_v1` (screens) and `hyprland_toplevel_export_manager_v1` (toplevels on Hyprland), not `ext_foreign_toplevel_image_capture_source_manager_v1` (which MangoWC 0.19.9 advertises). `TaskbarModel.captureSourceFor()` passes `Toplevel` on Hyprland and `null` elsewhere so `TaskbarPanel` falls back cleanly to app icon / monogram. **Layer exception:** `TaskbarContract.captureSource(key)` passes this opaque `Toplevel` handle through to `ScreencopyView.captureSource` (analogous to `TrayContract`'s `window` handle); `TaskbarPanel` never invokes methods or reads service properties on it. |
| Hyprland 0.57.2 per-workspace `tiledLayout` & `hl.workspace_rule` | **verified** (`/usr/share/hypr/stubs/hl.meta.lua`, `strings /usr/bin/Hyprland`) | `HL.Workspace` exposes `tiled_layout` / `addressable_name`, `activeworkspace` JSON prints `"tiledLayout"`, and `HL.WorkspaceRuleSpec` accepts `workspace`, `layout`, `default_name`. |
| MangoWC 0.19.9 `mmsg` IPC | **verified** (run live against running MangoWC `0.19.9.r6.g7941520-1`) | `mmsg get layouts` returns `{"layouts":[{"symbol":"T","name":"tile"},...]}`; `mmsg get all-monitors` and `mmsg watch all-monitors` return `{"monitors":[{"name":...,"active":true,"layout_symbol":"T",...}]}`; `mmsg dispatch setlayout,<name>` switches active layout; `toggleview`/`toggletag`/`comboview` handle multi-tag viewing. |

## Risks
1. **The Qt ABI mismatch is live.** Quickshell 0.3.2 warns on every start: "built against Qt
   6.12.0 but the system has updated to Qt 6.12.1… likely to cause crashes". It needs a
   package rebuild by the owner. Until then, a crash may be the package rather than our code.
   (Stage 2: `qs --version` doesn't print it, but every launch still logs it. The daily
   shell runs under systemd with crash restarts for this reason.)
2. **Hyprland switching** goes through `Hyprland.dispatch` (ext-workspace refuses activation
   on Hyprland, `canActivate: false`). Dispatch errors aren't reported back, and a new
   workspace is created on the focused monitor, not necessarily the clicked bar's.
3. **MangoWC live hardware run** (config syntax is checked automatically via
   `mango -c session/config/mango/.config/mango/config.conf -p`, and headless Sway
   exercises `ext-workspace`). The manual live checklist is in `docs/validation.md`.
4. **Tests and the host's system services.** The harness has a private session bus but shares
   the host's system bus, PipeWire socket and backlight. So every instance is dry-run
   (power, profiles), points `PIPEWIRE_REMOTE` nowhere, and has stubs first on `PATH`
   (wpctl, brightnessctl, and refusing loginctl/systemctl, whose records must stay empty).
   A new control that touches the system must be covered the same way before it is tested.
5. **Session singletons collide with the running shell.** shellf owns the SNI watcher and
   host (Stage 2), the polkit agent and, after the handover, `org.freedesktop.Notifications`
   (Stage 5). A dev instance next to the live shell must run with `SHELLF_POLKIT=off` and
   `SHELLF_NOTIFICATIONS=off` (or on a private bus): otherwise it is refused (polkit:
   `error`; notifications: standby), or, if the live shell is down at that moment, it takes
   the agent or the name until it exits. The harness forces both off except on its private
   buses.
10. **Quickshell's polkit agent has two bugs** (API notes): the first of two simultaneous
   requests is dropped (worked around: answered within `timeoutMs`), and a session that fails
   synchronously recurses until `qs` crashes (reproduced on private buses with a uid that has
   no passwd entry and with a group identity). Upstream drafts: docs/upstream/. Mitigated by
   default since Stage 5x: shellf's agent is off and `lxqt-policykit` is the session's.
6. **Lock-screen crash safety.** If the shell crashes while locked, the compositor decides
   what happens. Hyprland's behaviour is unverified here; check it before the lock
   replaces the current locker.
7. **Video cost on weak hardware.** Decoding works, but CPU/GPU cost on HD 620 + HDD is
   unmeasured. Clips must stop after playing, and a paused `MediaPlayer` must leave no
   timers. A first measurement on the Inspiron is a manual check (validation, Tier B). The
   real numbers come from the primary target.
8. **Suspend/resume staleness** of the minute clock (inference, above). **Time-zone
   changes** are unchecked: `SystemClock` may follow them, but the JS `Date` that
   `ClockModel` reads (`getHours()`) may keep the old offset. Qt's QML `Date` has a
   `timeZoneUpdated()` hook for that (present in `libQt6Qml` 6.12.1; behaviour not tested).
   Manual check (validation, Tier B).
9. **Hyprland only lists workspaces that exist.** Fixed slots must come from config, and
   an empty slot can't be "seen" until it exists.

## Brief vs findings
- **Rotation synced to the compositor's workspace animation:** no start or end event was
  found. Only the configured duration is known. Now an open question in requirements.
  The leading option is to disable or simplify the compositor's workspace animation so the
  background owns the rotation.
- **"The current workspace is a separate card":** on MangoWC several tags can be active at
  once. Decided: the model exposes the set of active slots (`activeSlots`). The
  presentation rule is deferred.
- **Workspace switching on Hyprland via the generic protocol:** not possible
  (`canActivate: false`). It has to be Hyprland-specific.
- **Video on the background layer and the lock surface:** possible in principle (shown on
  Sway). Not yet shown on Hyprland or at acceptable cost. The open question narrows; it
  doesn't close.
- **"Logging in zooms from the environment view":** a real login is the greeter's job
  (`Quickshell.Services.Greetd` exists), not the lock screen's. Unlock-zoom is feasible
  on the lock surface (inference: play the clip after PAM success, then set
  `locked = false`).
