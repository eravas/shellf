# Validation

Three tiers. A check a tier can't judge is passed down explicitly, never assumed. Git history
holds what each stage added; this file says what runs now and what only a person can check.

**Every change:** one that adds a program call, a D-Bus service or a QML import updates
`dist/arch/PKGBUILD` (shellf) or dotfiles' `packages/PKGBUILD` (the session) in the same
commit, by the policy in docs/install.md; `tests/scripts/deps.sh` enforces shellf's side.

**Test-only tools** (in no package list): `nodejs` (node tests, the headless driver,
`scripts/gen-*.mjs`), `sway` and `grim` (headless tier), `wtype` (keyboard input there),
`python-gobject` (`tests/headless/*.py`), `shellcheck` (skipped when absent), `makepkg`
(the package test).

## Tier A: automatic
Run `tests/static.sh`, then `tests/headless/run.sh [out-dir]`. `scripts/promote` runs both
on `main`'s committed tree. Set `SHELLF_DOTFILES=<dotfiles checkout>` (or work inside the
dotfiles repo, where shellf is the submodule) to include the checks against the session's
files; without it those tests are **skipped with a reason**, not passed.

**Tests cover function and safety, not looks** (owner, 2026-12-10): behaviour, input, focus,
click-through, refusals, secrets, nothing running at rest, no warnings, things staying on the
screen. No expected colours, sizes or view files: those change often. Looks are judged from the
screenshots a run leaves in its artifacts.

### `tests/static.sh`
- **Layers:** `presentation/` imports no service module and nothing from `model/`;
  `model/` names no presentation path; `presentation/common/` imports no ui/model and has
  no colours or sizes.
- **Pure modules:** no `Qt.*` or QML import in `.mjs`; no object spread (Qt 6.12's engine
  rejects it).
- **Rest:** no `repeat: true` timer or `Animation.Infinite` without a `rest-ok:` comment.
- **Views:** no ui view reaches PAM, polkit, the polkit model or udisksctl.
- **Compositor code** only in `model/compositor/` and LayoutModel.
- **Node tests** (`tests/{model,config,contract,presentation}/*.test.mjs`): contracts,
  normalization, levels, clock ticks (fake clock, DST, suspend), theme sync
  (generator output for all six targets, sync-theme.sh, lock-wallpaper cache; the
  stow-backed ones need the dotfiles repo), tokens (`check()`, `resolve()`, fills), keybind
  parsing (the generated keybinds.lua and mango formats), tiles, config parsing and docs.
- **Scripts:** promote/rollback in a throwaway repo; `scripts/lib/compositor.sh`.
- **Generated files current:** `docs/config.md` and `dist/config.example.json`
  (`gen-config.mjs --check`), `presentation/common/shadow.png` (`gen-shadow.mjs --check`).
- **Token lint** (`tests/scripts/ui-tokens.mjs`): no colour, number other than 0/1, curve
  or font-family literal in `presentation/ui/*.qml` unless the line says
  `// token-lint: allow (reason)`.
- **Package** (`tests/scripts/package.sh`): the install layout, wrapper, and a
  makepkg build of HEAD. **Deps** (`deps.sh`, Arch only). **shellcheck** on the shipped
  scripts, promote and rollback. **qmllint**: hard errors fail; warnings are counted.

### `tests/headless/run.sh`
A nested headless Sway on a private session bus (`dbus-run-session`, host compositor
variables unset), with stubs for wpctl/brightnessctl (fake state) and refusing
loginctl/systemctl, a fake UDisks2 and polkitd, a test SNI item and notification client, and
a virtual pointer for real clicks. Every instance is dry-run and never touches the running
session. `QUICK=1` skips the minute-boundary wait and the motion policy; `ONLY=a,b` runs just
those sections; the run blocks idle and sleep while it lasts (`systemd-inhibit`); `HEADLESS_TIMEOUT` (default 2400 s) bounds the run. Each section's time is
logged and saved to `timings.json`. The last full run on the Inspiron took 640 s
(2026-12-10: 555 of 564 checks; the failing ones were fixed and rerun by section, not in a full run).

| Section | What it checks |
|---|---|
| `main` | starts, answers IPC, picks ext-workspace, every component non-blank; the clock flips within 1.5 s of the minute (warns over 0.5 s) |
| `tray` | SNI registration order, item fields, activate/menu/scroll |
| `controls`, `levelSet` | volume/mic/brightness/profile through stubs, dry run forced, `key` IPC, `set {percent}` validation and coalescing |
| `wifiJoin` | joining Wi-Fi on a fake NetworkManager (`nm-fake.py`, private bus): short, wrong and right passwords, cancel forgets the profile, stale saved password, open network; star keyboard navigation in the popover and Codex |
| `plates` | the Bluetooth volvelle by keyboard on a fake BlueZ (`bluez-fake.py`), every Codex chapter, the Codex taking the clock tile's place and the bar coming back after, "open in codex", and refusals of a malformed flash box |
| `systemTile` | the SYS header switches CPU/memory/disk by click and keyboard, the bar lays out around it, nothing else closes it; a Bluetooth adapter that vanishes stays on the bar as a failure |
| `stage3b`, `missingTools` | network/Bluetooth/storage actions as dry runs; each missing tool gives a named `unavailable`/`error` |
| `compositorNone`, `activeSlots` | no workspaces under `compositor: none`, everything else works; several active tags (`1+3`, `1+2+3`) |
| `greeter` | preview, scheme toggle, IPC hooks refused on a live greetd, a typed login against a mock greetd |
| `notifications`, `notificationsProbe`, `notificationsSaved` | owning the name, capabilities, actions, dnd, popups, ownership probe, saved history |
| `polkit` | agent registration, request lifecycle, refusals while a request is up |
| `taskbar` | toplevels appear, activate, close |
| `storage` | fake UDisks2: kinds, LUKS, hot-plug, mount/unlock |
| `inBarExpansion`, `seeThrough`, `maskClickThrough`, `popoverCoreHost` | expansion in the bar's window, click-through outside it, outside click closes, popover focus and roles |
| `frameEqualUpdate`, `motionPolicy` | frames only on change; nothing rendered at rest, idle and after each transition |
| `uiBar`, `uiTiles`, `uiHorizontal`, `uiDefault` | tokens load without fallback, every region on every edge, custom tiles and decor, no-config defaults, the externalized session config; a level row's inline gauge pushes a crowded bar without condensing it, a muted row shrinks |
| `uiExpand` | every module expands in place on each edge and width; the level row's inline gauge (wheel grows it, it settles on leave and after `holdMs`) |
| `uiSurfaces`, `uiTray` | notification card, cheat sheet, Codex (open on a chapter, Down, Esc), invokeFlash, theme toggle, dialogs; tray collapsed/expanded |
| `themePersist` | the scheme toggle persists and switches the stowed theme links (needs the dotfiles repo) |

**Not covered automatically:** anything Hyprland-specific, real PipeWire/backlight, real
hardware timing, glyph fallback, and how the Codex and astrolabe look (screenshots go to the
artifacts; a person judges them).

## Tier B: manual, owner, on the Inspiron (MangoWC first, then Hyprland)
Record date, compositor version and outcome next to the item when you run it; move failures
to requirements' open questions or a fix.

**Session**
- Log in: one bar per output on the configured edge; `systemctl --user show-environment`
  has `WAYLAND_DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_SESSION_DESKTOP`; a Chrome web
  app launched from rofi shows `xwayland: 0` and tiles.
- Dev mode only: `~/.local/bin` is in mango's PATH
  (`tr '\0' '\n' < /proc/$(pgrep -xo mango)/environ | grep ^PATH=`), set in `~/.bash_profile`.
- Binds: SUPER+SPACE opens rofi (Invoke header); accepting an app flashes and launches it,
  including an app whose Exec line has quotes; with shellf stopped it still launches.
  SUPER+, opens the Codex (Esc, J/K, 1–7) out of the clock; the bar comes back when it closes. SUPER+/ shows the cheat sheet with real binds
  (one row for SUPER+1..0, no raw `hl.dsp…` text). SUPER+SHIFT+Q opens the power module.
  Hardware keys change shellf's rows, and work with shellf stopped.
- Exiting the compositor stops shellf; nothing left (`pgrep -a qs`).

**Bar and Grimoire v2 views**
- Level rows: BAT/VOL/MIC/BRI codes with the 5-tick gauge; charging dot; muted strike.
  Hover and wheel grow VOL/MIC/BRI inline into the 15-tick gauge on each edge; it settles
  back. Judge whether hover-to-grow feels like jitter (architecture, Risks).
- Each module expands in place and back on all four edges, smoothly; decor collapses first.
- Network popover: only the astrolabe, Wi-Fi on/off and nmtui; the rete keeps turning
  smoothly (also in Codex chapter II), no label touches another; Tab and Enter work the stars; a
  selected or hovered star shows its whole name and the other labels hide;
  known networks connect, the connected one disconnects, a new one asks for its password.
- Join a real new WPA network: wrong password, then the right one (tests use a fake
  NetworkManager). Also worth one try: a WPA3 network.
- Suspend and resume: Bluetooth comes back; if it does not, NET turns pink and says why.
- Bluetooth volvelle: connect/disconnect a real device; the disc turns smoothly.
- Rofi: the flash covers its box after narrowing the list, and follows `border-radius`.
- Codex: every chapter shows its plate; the left page's rows work. Check every glyph renders
  (ᛒ ❖) rather than a box.
- Idle check with a panel and the Codex open:
  `SHELLF_FRAME_METER=1` on a dev instance, then the dump's `frames` stay flat.
- Canvas patterns at fractional scale (1.25, 1.5); expansion with patterns on: FrameMeter
  during the animation.
- Theme toggle: shellf, rofi (next open), hyprlock (next lock), waybar, qt6ct apps when
  reopened, foot and Neovim follow. `shellf ipc call shellf theme sync`
  after editing tokens.json regenerates them.
- Tray with real apps (nm-applet, blueman-applet): preview, expand, activate, menu.

**Lock and power**
- Idle lock, `SUPER+L`, lid close (stop Remote Control first: its inhibitor blocks lid
  suspend): hyprlock is up before sleep; wrong then right password.
- Polkit: `pkexec true` opens lxqt-policykit with the active palette; one agent only.
- Removable drives and LUKS through pcmanfm-qt.

**Deferred:** launch focus without an xdg-activation token (Quickshell 0.3.2 has no API):
compare a launch from rofi with one from shellf's tiles while another window is focused.

## Tier C: primary target only (Intel iGPU, 1440p/60)
- Every performance judgement: idle CPU/GPU (effectively zero at rest), memory, frame
  pacing during transitions, startup time.
- Visual judgements at real scale and DPI: thickness, legibility, glanceability.
- If the machine has no battery, `absent` collapses cleanly.

## Dogfooding: the live shell
The daily shell runs from a git worktree at `~/.local/share/shellf-live` on branch `live`,
never from `~/src/shellf`.

**Why:** Quickshell reloads a running shell whenever a QML file it loaded changes
(`Quickshell.watchFiles`, default true; 0.3.2), with no debounce. Running from the working
checkout would put every half-saved file and branch switch on screen. The worktree changes
only when `live` moves, and that same reload is how a promotion takes effect without a
restart.

**`scripts/promote` (owner runs it):** resolves `main` to one commit, runs `tests/static.sh`
and `tests/headless/run.sh` in a throwaway worktree, and only if both pass runs
`git merge --ff-only` in the live worktree. It refuses (exit 2) when that isn't a
fast-forward, the live worktree has changes, or `live` moved during the tests. Test failure is exit 1, with the headless artifacts kept. Each promotion is appended
to `~/.local/share/shellf-live/.promote.log` (git-ignored).

**`scripts/rollback` (owner runs it):** pops the newest promotion off that log with
`git reset --keep`; repeated rollbacks walk further back. It refuses if `live` isn't where the
log says, the worktree has changes, or the target has no `shell.qml`. No tests (the target
passed them when promoted).

**The unit:** `dist/shellf.service` in `~/.config/systemd/user/` (it takes precedence over a
packaged unit of the same name). `Restart=on-failure`, 5 starts in 60 s; `PartOf=` the
graphical session; `OnFailure=` starts waybar, which `Conflicts=` with shellf and stops when
shellf recovers. Logs: `journalctl --user -u shellf`. A deliberate `quit` (exit 0) stays
stopped. The dotfiles `install.sh --dev --apply` links the session configs plus the
`~/.local/bin/shellf` shim for this worktree.

`scripts/check-live` is a read-only health check of the running shell.
