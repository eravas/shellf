# Stage 10e: MangoWC readiness, remaining mechanics, brut as the default skin

Branch `stage-10e-brut`, from `main` at `ad6d187` (session-setup merged). The design inputs
are committed unchanged in `ae8475e`.

## Milestone 1: MangoWC readiness and the session's lock path

**Landed**
- **Lock confirmation** (`21d7095`). The lock marker now records what shellf knows:
  `locking` when the lock is requested, `locked` once the compositor confirms
  ext-session-lock. All marker changes go through one LatestWins writer, written to a temp
  file and renamed. Before this, a write could be dropped while the command was busy, and
  the removal could overtake a write.
  - `scripts/lock-cmd` asks for the lock, then polls the marker every 50 ms until it reads
    `locked` (exit 0). Otherwise it gives up after `SHELLF_LOCK_TIMEOUT_MS` (default 3000):
    exit 1 and a line on stderr, then swaylock through the `||`.
  - The swayidle `before-sleep` line no longer ends in `sleep 1`.
- **Compositor-neutral dev scripts** (`b5124ec`). `scripts/lib/compositor.sh` follows the
  shell's table:
  1. the running shell's selection, read from its dump;
  2. else Hyprland, but only if `hyprctl` answers;
  3. else MangoWC, if `mmsg` answers;
  4. else ext-workspace, none or unknown.

  `check-live` and `cutover` use it. Sway, `none` and unknown compositors skip the compositor
  step and say so. The standalone `uncutover` copy says what to do under MangoWC.
- **Mango binds** (`fbaf923`) are the Hyprland key set with SUPER as the modifier. The
  template's rofi/foot binds are now shellf's launcher and kitty.
- **Power menu** (`fbaf923`). New IPC `powerMenu` opens the active skin's power module on
  the focused output; SUPER+SHIFT+Q calls it on both compositors. On Hyprland the fuzzel
  menu is used only when shellf doesn't answer.
- **Hardware keys** (`fbaf923`). New IPC `key <component> <role|id>` runs the action by
  role, whatever `volume.step` is. A hard-coded `{"delta":5}` would have been refused once
  the step changed. Both compositors use it, with the direct `wpctl`/`brightnessctl` command
  when shellf doesn't answer `ok`.
- **Session environment** (`84b960a`). Hyprland's start hook imports `WAYLAND_DISPLAY
  DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_SESSION_DESKTOP`.
  - Mango already imports the first four itself, before its session target. I read
    `src/main.c` at mangowm-git `7941520` before adding anything. It now also imports
    `XDG_SESSION_DESKTOP`, and the hard-coded `env=XDG_SESSION_TYPE,wayland` is gone.
  - shellf warns once per missing `WAYLAND_DISPLAY`, `XDG_SESSION_TYPE` or
    `XDG_CURRENT_DESKTOP`, and the config item shows `degraded` with a `session` notice.
- **Several active tags** (`3e2c9c9`). The workspace label names every active slot
  (`1+3`, `1+2+3`), and debug and plain both draw it. The focused slot stays in
  `detail.slot`.

**Checks**
- Node tests pass:
  - `lock-cmd` against a stub `qs` and a marker the test writes (6 cases);
  - `sessionenv` (3);
  - workspace labels for two and three tags.
- Headless (Sway), section by section:
  - `lockScreen`, 27/27: lock-cmd returned in 109 ms with state and marker `locked`; with
    no confirmation it gave up after 865 ms on an 800 ms wait.
  - `controls`, 47/47: `key`, `powerMenu`, and the session-environment notice.
  - `activeSlots`, 16/16: debug, plain and two scene-stub variants. Screenshots of debug
    and plain show `1+2+3`.
- `tests/static.sh` passes, including four new checks:
  - `compositor-lib.sh` (15 cases);
  - `session-env.sh` (shown failing on a copy with a variable missing);
  - `mango -c FILE -p`, plus no line over mango's 255-character limit;
  - `Hyprland --verify-config`.

  Neither config check starts a compositor; each prints a result and exits, 1 on a broken
  file.
- shellcheck at warning level: clean on every touched script, `cutover` included (its old
  warnings are fixed).

**Deviations**
- `env=XDG_SESSION_TYPE,wayland` was removed from mango's config, as the brief requires.
  It used to cover a start from a TTY, where `XDG_SESSION_TYPE` is `tty`; shellf's warning
  now reports that case instead.
- The workspace label change is a contract output change: label text only, no shape
  change.
- Only the commands this task needed were run. Settings deny any Bash command that
  mentions `uncutover`, so I edited `scripts/uncutover` with the editor tools, and the
  cutover sandbox test ran only inside `tests/static.sh`.

**Not validated (manual checklist)**
- MangoWC: the `mmsg get all-layers` output format (`check-live` looks for the word `shellf`
  in it), and SUPER+SHIFT+1–6. Those binds use shifted keysyms (`exclam` …), as dwl does;
  that mango matches them that way is an inference.
- Ordering on Hyprland: this boot, the start hook ran ~3.5 s before
  `hyprland-session.target` started shellf. That is observed, not guaranteed; the warning
  catches a miss.
- Chrome web app from shellf's launcher after login: `xwayland: 0`, and it tiles.

**Crash takeover while locked (item 5, manual), on each compositor**
1. Lock (SUPER+L). Wait for the lock screen.
2. From another machine, SSH in (or Ctrl+Alt+F3 and log in) and kill the shell:
   `kill -9 $(systemctl --user show -p MainPID --value shellf)`.
3. Expected right away: the session stays locked. Hyprland shows its "lockdead" screen;
   MangoWC is expected to keep the session lock with a blank or red screen (*inference*,
   from ext-session-lock).
4. Expected within ~2 s: systemd restarts shellf (`Restart=on-failure`). It finds
   `$XDG_RUNTIME_DIR/shellf/locked`, takes the lock over (Hyprland needs
   `misc:allow_session_lock_restore = true`, set in the session config) and shows the lock
   screen again. The right password unlocks.
5. If it doesn't come back: from the TTY, `XDG_RUNTIME_DIR=/run/user/$(id -u)
   WAYLAND_DISPLAY=<socket> swaylock &`, as in the README's Recovery section.

Headless already covers steps 1–4 under Sway (`lockScreen`: SIGKILL while locked, then a
new instance takes the lock over). The real compositors and systemd's restart are manual.

## Milestone 2: mechanics left over from 10d, and test-suite health

**Landed**
- **Framed-group overflow mode** (`54ca525`). `layout.json` groups take `frame: "wrap" |
  "overflow"`; the default is `wrap`. In `overflow` the frame keeps the bar's width and
  grows only along the bar, and the panel overflows it sideways. The rows move as
  `expand()` already says, so a bottom-anchored group grows upward.
  - The host computes it: `regions.mjs` `frameRect` and `onEdge`, used by `Bar.qml`.
  - Skins only declare the mode, and anything else is a validation error.
- **Dev mode** (`444e0b9`). Configs call only `shellf <subcommand>`. The new `shellf lock`
  runs the tree's lock-cmd, and session-env.sh fails on any path inside a tree.
  - `install.sh --dev` links the configs plus `~/.local/bin/shellf`, a shim that runs the
    live worktree's `dist/shellf`. It uses the same backup log and `--remove`, with no
    packages, AUR or system steps.
  - PATH: swayidle's unit sets `~/.local/bin` first itself. hyprland.lua prepends it, and
    Hyprland imports PATH into the user manager. Mango's `env=` can't prepend (its source
    expands only `~/` and its own `var=`s), so the dry run says a MangoWC session needs it
    on the login PATH.
  - Not run on this machine with `--apply`.
- **Suite timeout** (`4718c65`). `HEADLESS_TIMEOUT` (seconds) defaults to 2400. The full
  suite took 1266 s alone here and overran 1200 twice. Each section's time is logged as it
  ends, listed at the end and written to `timings.json`; `run.sh` prints them on a hang.
- **Clock** (`4718c65`). `model/clocktick.mjs` holds `ClockModel`'s decisions and is
  node-tested with a fake clock: early tick, a timer firing early, resume, a clock stepping
  back, DST both ways, a zone with a seconds offset.
  - The tests found a bug. In the hour a DST change repeats, `setSeconds(0, 0)` chose the
    first occurrence, one hour early; it's fixed.
  - The live check stays "never early", allows up to 1500 ms, and logs a `WARN` above
    500 ms.
- **Launch parity** (`0a1ccda`). `model/exec.mjs` parses the raw `Exec` per the spec:
  string escapes, then quoting, then field codes, with `%c %k %i` filled.
  - Measured on Quickshell 0.3.2: `command` drops `%c` and `%k`, and turns `a\sb` into
    `asb`.
  - Launches still go through `systemd-run --user --scope`.
- **Fonts audit** (`c503cff`).

  | Font | Named by | Outcome |
  |---|---|---|
  | Alegreya Sans | the session's fontconfig | dropped: hand-installed, packaged only in `texlive-fontsextra` |
  | Germania One | brut | vendored with its OFL in milestone 3 |
  | Pirata One, UnifrakturCook | nothing | nothing to do |
  | JetBrains Mono, Noto Sans | kitty, fontconfig | packaged |
  | IBM Plex | brut | `ttf-ibm-plex` (extra), installed here with Sans Condensed and Mono |

**Checks**
- `tests/static.sh` passes: 198 node tests, deps (65 items), install sandbox (30, with
  `--dev`), package (26), shellcheck. qmllint: 35, unchanged.
- Headless, section by section:
  - `main` 46/46 (clock +215 ms);
  - `launcher` 25/25 (the spec's argv reaches the program);
  - `shadowFramesEdge` 16/16 (overflow at both edges);
  - `inBarExpansion` and `levelSet` 47/47.

**Deviations**
- Headless can't show a launch landing in its own scope. Tier A uses a stub `systemd-run`,
  because a real `systemd-run --user` would reach the live user manager.
  `tests/live/scoped-launch-survives.sh` remains the check.
- `ONLY=` now also selects `main` and `controls`.

**Stop item: `XDG_ACTIVATION_TOKEN` (2.5).** Quickshell 0.3.2 can't request an
xdg-activation token:
- its installed `quickshell-core.qmltypes` declares nothing with "activation";
- `src/wayland` at v0.3.2 has no activation module (subdirectories: background_effect,
  buffer, hyprland, idle_inhibit, idle_notify, screencopy, session_lock,
  shortcuts_inhibit, toplevel, windowmanager, wlr_layershell);
- `src/wayland/CMakeLists.txt` doesn't reference xdg-activation-v1;
- the `DesktopEntry` and `Quickshell.execDetached` docs mention no token. `execute()` is
  documented as "Currently ignores runInTerminal and field codes."

Not worked around. Options are in the report.

**Not validated (manual)**
- A Chrome web app launched from shellf's launcher, compared with fuzzel: does the launched
  window take focus without a token, under Hyprland and under MangoWC?
- `install.sh --dev --apply` on a dev machine (dry run only here).

## Between milestones 2 and 3 (the owner's review)

- **Activation token:** deferred. Launches go without it, and a manual check compares focus
  with fuzzel (docs/validation.md, "Stage 10e manual checks"). It's blocked on a Quickshell
  xdg-activation API; once one exists it's feasible, because the launcher's own surface and
  the launching key press provide what a token request needs.
- **`shellf ipc call` exit codes** (`908f4d5`): 0 ok, 1 refused, 2 invalid, and qs's own
  code when no shell answers. Measured: `qs ipc` itself exits 0 for refused and invalid calls
  alike. The binds are now plain `timeout 1 shellf ipc call … || fallback`. The launcher
  bind now also opens fuzzel when shellf refuses (still loading, or a prompt is up).
- **Session variables** (`25db199`): shellf re-reads the user manager's environment when a
  variable is missing; it doesn't force the import order on Hyprland, which starts its
  session target itself with no hook before it.
  - Each launch takes the missing variables from the manager (`scoped-launch.sh`), never
    replacing ones shellf has.
  - `SessionEnvModel` re-reads after start, 5 more tries 2 s apart. It reports recovered
    variables once, and warns only about those missing in both places.
- **`sameArg`** (`4d4c5a1`): it wasn't true that only a missing argument equalled `{}`.
  `[]`, `""`, `0` and `false` did too, and `"ab"` equalled `["a","b"]` (`Object.keys`).
  Fixed and tested through `validate`.
- **Manual checklist:** the scope check, the MangoWC `~/.local/bin` note and the token
  comparison are in docs/validation.md.
- **For brut (milestones 3 and 4):** the workspace module draws several current slots from
  `detail.activeSlots`, never from the label text.

## Milestone 3: brut foundation

**Landed**
- **Design inputs** in their own commit, unchanged (`ae8475e`, before any brut code).
- **Host additions** (`9305c21`, presentation only; no contract changed):
  - a layout group's own `gap`;
  - `files.spacer`, a view in the free span after the top group;
  - group frames get their members' `rects` and `compact`.
- **Fonts** (`1034bd2`):
  - `ttf-ibm-plex` is in shellf's `depends`;
  - Germania One is vendored unmodified with its OFL (from the owner's local copy) and its
    licence is also installed under `/usr/share/licenses`;
  - deps.sh resolves each font family a skin names.
- **brut** (`3c36a21`):
  - `tokens.json` holds both schemes, with `Tokens` filled by `Brut.qml`;
  - the token lint;
  - 30 generated pattern tiles;
  - the bar: clock, workspace, storage, tray, notifications, the six dock rows, power, the
    small plates, the dock monolith frame and the decal rail;
  - `Glyph5x5`.
- Workspace slots come from `activeSlots`, `urgentSlots` and `existingSlots`, never the label.

**Checks**
- `tests/static.sh` passes:
  - 220 node tests;
  - token lint clean (17 lines exempt, each with its reason);
  - patterns current;
  - deps (70 items), package (31), install sandbox (30);
  - qmllint 35, unchanged: brut adds none.
- Headless `brutBar` 38/38. Light and dark, left and right, 96 and 56: no fallback and no
  warnings of brut's own; the frame and rail are placed; colours are sampled. A malformed
  glyph logs once and its slot draws the number.
- Headless `shadowFramesEdge`, `inBarExpansion`, `skinSceneStub`, `skinFallbacks`,
  `levelSet`: 101/101 after the host changes.
- Screenshots: `docs/design/brut/shots/brut-<scheme>-<width>-<edge>.png`.

**Deviations**
- **`skin.json` provides `bar` only.** The brief lists every surface, but a provided surface
  needs its file, and those come in milestone 5. `switcher` will stay out: it has no host,
  and declaring it logs a warning on every start.
- **Plain's light-scheme warning.** Plain is always probed as the fallback and has only dark
  tokens, so `appearance.scheme: "light"` logs `no tokens for scheme "light"; using dark`
  from plain. `brutBar` allows this one line. Milestone 6 decides the scheme default, where
  this goes away or plain gets a light file.
- **Margins along the bar** (`barPad`) don't change with compact (4 px both ways): `layout.json`
  has one padding and gap, and the data object can't tell the bar's width. CARGO used 3 px
  in compact.
- **Not built yet:** the dock's compact-toggle button (CARGO's second dock action). The bar
  view API has no way to toggle compact (it's IPC `bar compact|expand|toggle`); it needs a
  host hook, to come with milestone 4.
- **Intermediate commit:** at `1034bd2`, package.sh's new layout check names brut files that
  arrive in `3c36a21`. Each milestone's last commit passes.

**Not validated**
- Tabular figures: `font.features` is set, but the rendered advance widths aren't compared.
- Pattern tiling at a fractional output scale.
- How the bar looks at 1440p on the primary target.

## Milestone 4: brut's expanded modules

**Owner's corrections during the milestone**
- **Expansions:** a module transforms into its expanded form in place. My first version
  kept the collapsed module as a header row and opened a panel beneath it; the owner
  rejected that, and it was rebuilt before anything was committed (memory:
  `expansion-transforms-in-place`).
- **Contract:** brut may change it when it needs to. The first change is `detail.slotNames`
  (`dad465b`).

**Landed**
- **Host** (`78ab71a`):
  - transforming modules: `expandedOverlay`, `expandFrom`, `expanded`;
  - the frame drawn at the panel's current size;
  - the crossfade;
  - curves, lift, `files.shadow`;
  - PopoverCore `omit`, `bodyFirst` and `contentOpacity`, and every delegate gets the contract.
- **brut** (`5f4f806`): `Popover.qml`, `LevelControl`, `Calendar` with `calendar.mjs`, and
  the two-layer shadow generated from the tokens. Every module transforms.
- **Contract** (`dad465b`): `workspace.detail.slotNames`.

**Checks**
- `tests/static.sh` passes: node tests, the token lint, patterns and shadow current;
  qmllint 35.
- Headless:
  - `brutExpand` 26/26: the transformation at both edges and widths, `motion: none`, keys,
    the power confirm, shots with content;
  - `brutBar` 38/38;
  - the host's sections (`inBarExpansion`, `shadowFramesEdge`, `popoverCoreHost`,
    `levelSet`, `skinSceneStub`, `widenTimeout`, `popoverLooks`) 191/191.
- A slowed capture (×6, throwaway section) was checked by eye:
  `docs/design/brut/shots/brut-transform-workspace.png`.

**Deviations**
- **Grow timing:** width and height grow together over 260 ms on one curve. changes.md has
  width at 220 ms and height at 260 ms, both starting at 60 ms; the host has one progress
  value.
- **Close:** the "settle" (the lift returning 85 ms from 140 ms) is approximated: the lift
  scales with the shrinking progress.
- **Device list:** its header (OUTPUT/INPUT) sits above the mixer button. The contract lists
  `openMixer` before the devices, and a look can't reorder actions.
- **Compact toggle:** CARGO's compact-toggle button is still not built. It needs a host
  hook so a view can toggle compact.

**Not validated (manual)**
- The transformation's feel at 60 Hz on real hardware; in-bar right edge on Hyprland and
  MangoWC.
- The volume and brightness controls against real PipeWire and backlight.

## Milestone 5: brut's other surfaces

**Landed** (`f5d48c4`; host fix `5cddaef`):
- the lock screen;
- one dialog view for polkit and storage unlock;
- the launcher;
- the notification cards;
- the background.

All are views only. `skin.json` now provides every hosted surface.

**Checks**
- `tests/static.sh` passes. qmllint 36: one new warning, Background's `transitions`, the
  host's property name, which shadows `Item.transitions`.
- Headless: `brutSurfaces` 150/150 (the behaviour sections with every instance on brut).
  `brutBar`, `brutExpand`, `windowsSkinned`, `windowsFallback`, `skinFallbacks`,
  `lockContainment` and `unlockHold` all pass: 446/446 together.
- Screenshots: `docs/design/brut/shots/brut-lock-*.png`, `brut-polkit*.png`,
  `brut-storage-unlock.png`, `brut-launcher.png`, `brut-notification-card.png`,
  `brut-background.png`.

**Deviations**
- **Order of mock and code:** the brief asks for a screenshot or static mock committed
  before each surface is built. I designed each one in code and committed its screenshots
  with it; the owner reviews them all at the end, as the brief says.
- **No switcher view:** there is no switcher host, and declaring one logs a warning on every
  start.
- **No background image from config yet:** the brief leaves it for when the owner supplies
  an image.
- **Lock tests under brut** read the clock monolith instead of the ground, because brut's
  background and lock ground share a colour.

**Note for milestone 6:** with brut active, shellf draws the wallpaper (a background surface
on every screen) and covers whatever the session set (hyprpaper, swaybg). The brief wants
this ("shellf owns the wallpaper"), but it becomes visible as soon as brut is the default.

**Not validated (manual):** the lock on Hyprland and MangoWC with brut (idle lock, lid
close, wrong then right password, crash takeover); the background on a real output, two
outputs, fractional scale.

## Milestone 6: brut becomes the default (stopped at the memory check)

**Landed** (`482543b`)
- **Defaults:** brut, with the light scheme. A config that names a skin keeps it.
- **plain's missing-scheme note** is now information, not a warning.
- **Fallbacks, headless:** an invalid brut falls back to plain, with the reason and config
  `degraded`; a brut launcher view that doesn't compile gets plain's launcher only.
- **Tests:**
  - `brutDefault` 13/13, including nothing rendered at rest (collapsed, expanded, after
    closing);
  - the motion policy with brut, 27/27 for all skins.
- **Docs:** requirements and architecture updated.

**The motion test's inputs changed:** the motion-policy instances and the idle check now get
an unreachable system bus, as `tests/memory/measure.sh` already does. With the host's real
NetworkManager, brut's network row repaints whenever the Wi-Fi signal changes: about 5 times
in 30 s here, which is data, not motion. Plain shows the SSID, which doesn't change.

**Stop item: memory.** `tests/memory/measure.sh -r 3`, at `482543b`:

| skin | USS (MB) | PSS (MB) | RSS (MB) |
|---|---|---|---|
| plain | 81.5 [81.0–81.7] | 119.8 | 269.0 |
| brut | 110.2 [108.4–112.9] | 149.1 | 299.7 |

brut costs +28.7 MB USS, over the brief's 25 MB limit. Not broken down yet; the likely cause
is in docs/architecture.md, "Memory". Milestone 6's docs pass and milestone 7 wait for the
owner.

**Owner's step on the Inspiron:** keep compact with `{ "bar": { "compact": true } }` in
`~/.config/shellf/config.json`. There's no such file today; I didn't create one, because the
live shell reads it.

**The owner's decisions after the stop**
- **Memory:** accepted. brut (shellf) owns the background, replacing the separate wallpaper
  service, so the session's overall memory changes much less than +28.7 MB.
- **The collapsed network row:** a visual indicator only. Four dots, and the level fill in
  quarters; the percentage stays in the expanded panel (`64a0f46`).
  - **Hysteresis:** the shown step changes only once the signal is 5 points past an edge. On
    this machine the signal hovered at 49–53 (the 50 edge) and flapped the step 9 times a
    minute. With hysteresis, 0 repaints from the signal over 60 s on the real bus (measured
    with a throwaway section).
- **brutExpand** now waits for the hand-over to finish (the content fades in until 310 ms,
  after the geometry ends at 260 ms). Under load it had read the content mid-fade.

**The owner's review of the look (after milestone 5)**
- **Edge markers and patterns now follow their element's corners.** Before, the notice
  stipple, hazard and critical stripes, the encrypted edge, the muted and urgent fills and the
  dashed outlines were square tiles clipped by a rectangle.
  - How: `gen-patterns.mjs` bakes the corners into 9-slice images (tokens `rounded`: radius
    per element, both ends or only the bottom under a cargo strip), drawn by `RoundTile` with
    BorderImage Round tiles. No shader, no mask. `Dashed.qml` is gone.
  - A bug the rounded images exposed: the dot pattern wasn't periodic beyond one tile (only
    the first dot was drawn). Fixed.
- **Workspace slots:** their borders are even all round. Views report whole-pixel lengths,
  and plates lay content out from whole-pixel offsets (the 1.5 px border used to put
  everything inside at half pixels). Slot widths are whole pixels; the empty slots' dashed
  outlines are rounded.
- **Compact dock rows** are 42 px (were 34), with a 12 px value, so icon, gap and tagged
  value fit. The battery's critical tag no longer runs into the volume icon. The compact
  notification count sits right of the edge instead of over it (it was also anchored both
  right and centre).
- **The power menu stays on the output:** y 566–713 of 720 at both widths and edges. It is
  now asserted for every module.
- **Tests:** the lock checks under brut expect the default light scheme.

**The owner's review (tray, switcher)**
- **Switcher:** left for later. requirements says why.
- **Tray overflow:** collapsed, brut's tray shows 3 icons (1 in compact) and "+N". A click
  expands it in place into every icon, 7 columns, with left/right/middle/wheel input per
  item. Headless `brutTray` 10/10: 9 items at both widths; a real click on an icon in the
  expanded panel activates that item.
- **The plain tray tests:** `ONLY=tray` couldn't select them; it can now (19/19). (I first
  wrote that they had dropped out of the full run. Wrong: the full run always ran them.)
- **Answered:** KBD is the keyboard-layout module (a click cycles `layout.cycle`; N/A
  headless, where there is no layout); RUN is the launcher button.

**Milestone 6 done** (docs and quick checks)
- **Architecture:** the group frame mode (`wrap`/`overflow`), dev mode, brut's rounded
  patterns, whole-pixel layout and network steps. The default and tokens were already there.
- **Validation:** `brutDefault`, `brutTray`, the motion policy with brut, the power menu
  on-screen check, memory, and section times. Manual checks for the default, the background
  and the tray.
- **Install:** brut is the default (fonts, its background, how to keep plain).
- **Requirements:** changed earlier (several tags, skin surfaces, switcher deferred).
- **Quick checks:** `tests/static.sh` passes; it covers the config and skin-fallback node
  tests and deps.
- **Milestone 7 is on hold** at the owner's request.

**The owner's decision: no brut background** (`b33cd21`)
- shellf keeps hyprpaper. Removed: brut's `Background.qml`, its manifest entry and its shot.
  `brutSurfaces` checks that brut creates no background.
- This supersedes the milestone 5 note that brut covers the session wallpaper, and the
  install and validation text about it.
- **Memory:** the owner accepted +28.7 MB because the background was to replace hyprpaper.
  Re-measured without it: plain USS 81.5, brut 102.3 (`b33cd21`, three rounds each): **+20.8 MB**, within
  the brief's 25 MB limit, so the stop item no longer applies. The background had cost
  7.9 MB.

## Milestone 7: the full run, and the final report

**One green run, end to end** (at `074cbe8`, the Inspiron, 2026-12-05):
- **`tests/static.sh` passes:**
  - node tests (model, config, contract, presentation, skins);
  - the brut token lint and the pattern check;
  - the layer and lock-containment rules;
  - package layout, deps (70 entries), the install sandbox and the sandboxed
    promote/rollback, cutover/uncutover and handover tests;
  - shellcheck, now including promote, rollback, uncutover and the handover/undo scripts;
  - qmllint: 35 warnings, tracked, not failing.
- **Headless, the full suite** (`HEADLESS_TIMEOUT=3600`): **1157/1157** in 1712 s. All 34
  sections ran, brut's five and the motion policy (seven skins) included. The longest:
  motionPolicy 603 s, compositorNone 147, brutSurfaces 124, brutExpand 110, windowsSkinned
  100.
- **Memory at idle** (`tests/memory/measure.sh -r 3`, headless dev instances, settled 45 s;
  MB, mean [min–max]):

  | skin | USS | PSS | RSS |
  |---|---|---|---|
  | plain | 81.7 [81.3–82.3] | 120.0 | 269.1 |
  | brut (the default) | 101.6 [101.0–102.1] | 140.4 | 291.1 |

  brut costs +19.9 MB USS, within the 25 MB limit.
- **Motion:** nothing renders at rest with brut: collapsed, expanded and after closing
  (`brutDefault`), and in the motion policy. Idle CPU is the motion policy's measure: within
  its tolerance for every skin.

**Found and fixed on the way to green**
- **A skin switch while running mixed two skins** (`b838cc7`). It loaded brut's files from
  plain's directory, and gave one skin's views the other's data. It's a real bug: editing
  `appearance.skin` hits it. It surfaced once brut became the default. There is now a check
  that fails without the fix.
- **The brut sections weren't in the full run** (`c5b4983`); they only ran when named.
- **Two test problems:**
  - lockScreen running twice reused its repo copy, a harness error;
  - frameEqualUpdate saw the host's draining battery repaint the bar. Its instances now get
    no system bus, as the motion policy's do.
- **The disk:** the temp volume filled with this session's test screenshots, about 500 MB per
  full run. They were deleted with the owner's agreement.
- **Correction:** I had written that the plain tray tests had dropped out of the full run.
  They hadn't; only `ONLY=tray` couldn't select them.

**What to read first**
1. `docs/design/brut/shots/`: the bar in both schemes and widths, every module expanded, the
   other surfaces, and `brut-transform-workspace.png`, a slowed open and close.
2. `skins/brut/`, in this order:
   - `tokens.json` (every visual value);
   - `Brut.qml` and `Tokens.qml` (loading);
   - `DockRow.qml`, `Plate.qml`, `RoundTile.qml` (the bar's pieces);
   - `Popover.qml` (the expanded modules);
   - `Tray.qml` and `TrayGrid.qml`.
3. The host changes for the in-place expansion: `presentation/Bar.qml` (`expFrom`,
   `handOver`, the frame inside the panel), and `presentation/common/PopoverCore.qml`
   (`omit`, `bodyFirst`, `contentOpacity`).
4. `presentation/SkinHost.qml` `resolve()`: the order a skin switch now follows.

**Contract changes** (the owner allowed changing the contract for brut):
- `workspace.detail.slotNames` (`dad465b`);
- `sameArg` in `contract/shape.mjs`: only a missing argument equals `{}` (`4d4c5a1`).
- No other contract changes; brut reads everything else from the existing contracts.

**Deviations from the brief, all in the milestones above**
- **Decided by the owner:**
  - no brut background (hyprpaper stays);
  - no switcher (deferred);
  - the collapsed network row shows steps, not a percentage.
- **Mock before code:** each surface's screenshots came with its code.
- **Grow timing:** one curve for width and height, where the design has two.
- **Not built:** the dock's compact-toggle button (it needs a host hook).
- **The activation token** is blocked on Quickshell; launches run without one.
- **The motion test and frameEqualUpdate** run without the host's system bus.

**Still unverified** (manual; docs/validation.md, "Stage 10e manual checks", which holds the
full list):
- **brut on real hardware:** the in-place expansion at 60 Hz on both edges; the lock with
  brut on Hyprland and MangoWC (idle, lid, wrong and right password, crash takeover);
  patterns at a fractional scale; a skin switch on the desktop.
- **The tray with real apps,** in particular the right-click menu: a grabbing popup needs a
  real click.
- **Launch focus** compared with fuzzel; launches landing in their own scope and surviving a
  restart; the session environment (Chrome under Wayland).
- **MangoWC:** PATH in dev mode, the binds, and the `mmsg` layer format.
- **The primary target** (Intel iGPU, 1440p/60): nothing measured there.

**Open questions for the owner**
- Compact on the Inspiron: set `"bar": {"compact": true}` in `~/.config/shellf/config.json`.
  It's not created here, because the live shell reads it.
- **The compact-toggle button:** worth a host hook?
- **The switcher:** when it should come back.

## After the merge: the expansion blacked out the screen (the owner's report)

Expanding any module blacked out the whole screen, and the collapse pulled the black back
into the bar. Every skin did it, not only brut.
- **Cause:** the bar's surface had no alpha channel. Its colour at creation was the solid
  ground, so "transparent" (used while the window is wide) rendered black. Also, the colour
  went back to the ground the moment the collapse ended, while the window was still full
  width, which put one full-screen frame of the ground on screen.
- **Fix** (`presentation/Bar.qml`): `surfaceFormat.opaque: false`, the window colour always
  transparent, the ground always a strip the bar's thickness.
- **Found with** a magenta window under the bar (`seeThrough`). Re-ran only the sections this
  touches, at the owner's request (the full suite runs on promote): `seeThrough` 6/6;
  `main`, `plain`, `skinSceneStub`, `inBarExpansion`, `shadowFramesEdge`, `brutBar`,
  `brutExpand` pass; `inBarExpansion`'s "desktop beyond" check had relied on the black,
  and now compares with the pixel before opening.
- **Selectable sections:** every section in the full run is now in `SECTIONS`, so `ONLY=` can
  select it (`plain`, `stage3b`, `missingTools` and `notificationsProbe` weren't).
