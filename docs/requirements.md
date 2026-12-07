# Requirements

A from-scratch personal Wayland desktop shell on Arch, built on Quickshell (QML/JS). It
replaces the Illuminated Desktop shell, whose visuals were hard-coded and had skins added
afterward. This rebuild puts structure and behaviour first and keeps aesthetics swappable.

## Platform
- Quickshell only. The Rust rewrite (Iced, Rune) is shelved. Reopen it only if the owner
  does, or if a concrete Quickshell limitation forces it.
- Compositors: Hyprland (Lua config) is primary, and MangoWC must also work. The
  compositor owns window management.
- Back ends are standard services: NetworkManager, PipeWire/wpctl, UPower, logind,
  UDisks2 and compositor IPC. The shell wraps them and reimplements none of them.
- It installs and removes cleanly, touches no unrelated packages, and works on both
  compositors.

## Structure (settled)
- One bar plus a keyboard launcher you summon. Windows can be surfaced via the optional
  `windows` (`Taskbar`) tile in `bar.tiles` alongside tiling/workspace switching.
- The bar supports any screen edge: **`left`**, **`right`**, **`top`**, or **`bottom`**
  (`bar.edge`), with `bar.tiles` composition and collapsible `decor` tiles.
- Usage is mostly tiled, sometimes scrolling, with a few Electron apps floating by
  default. Keyboard comes first and the mouse second.
- At a glance, without interaction: time (minutes take priority over the date), battery,
  connectivity.
- The shell includes `org.freedesktop.Notifications`, the SNI tray host, and a polkit agent
  (`polkit.enabled`, off by default in favour of `lxqt-policykit`). On MangoWC (`session/config/shellf/`),
  notifications (`swaync`), lock (`swaylock`), and removable storage (`pcmanfm-qt` + `udisksctl`)
  are externalized so the shell stays focused on persistent bar chrome while the in-shell
  subsystems remain available for Hyprland or standalone configs.
- The lock screen is in scope and is part of the core concept. It fails locked: a crash,
  restart or reload never unlocks; only PAM (the `login` service) does. swaylock stays
  installed as the fallback locker (Stage 8).
  The presentation may **delay** an unlock that PAM has granted, to play a transition
  (`lock.transitionMaxMs`, at most 3 s, off by default), and never **cause** one: the skin
  can only let a held unlock go early, the deadline is the shell's, and a new lock request
  during the hold keeps the session locked.
- Storage devices are small type-specific objects on the bar, and LUKS devices look
  visibly different.
- One central user config file drives behaviour. JSON with `//` comments is supported.
- Multiple monitors: one bar per output, each showing that output's workspace. The shell
  has no mirroring mode; mirroring is the compositor's job.
- Layers: **model** (services and state machines, no visual types) → **contract**
  (`level`, `state`, `label`, `detail`, `actions` per component) → **presentation**
  (`presentation/` hosts + built-in `presentation/ui/` driven by `tokens.json` with built-in
  `DEFAULT_TOKENS` fallback).

## Behaviour constraints
- Nothing animates at rest. No per-frame timers or noise. Prefer static or precomputed
  art and effects that settle.
- The clock updates once a minute, aligned to the minute boundary. Scene shadows update
  once a minute, and only in the environment view.
- An unavailable service or an error is an explicit state with detail, never a blank.
  Every wait (IPC, D-Bus, process) is bounded.
- Each stage preserves strict `model → contract → presentation` layer isolation.

## Hardware
- **Primary target:** the owner's main machine, Intel iGPU, 1440p at 60 Hz. This drives
  design and performance judgements.
- **Second-class target:** Dell Inspiron 15 3567 (i5-7200U, 8 GB, HDD, HD 620). It must
  work there, on the debug presentation if necessary. Development currently happens here.

## Design direction (set; details flexible, out of scope for stage work until asked)
The tetrapod room: a single tetrapod in a plain off-white or warm-black room, standing on
a circle of meadow. A false sun and a false moon orbit it, and their two shadows are the
hour and minute hands. Every view is a camera position on this scene:
- **Environment view** (high angle): the lock screen and the almanac.
- **Workspace view** (zoomed, level): the vertical stem fills one screen edge and *is* the
  bar. The stem is wider than the reserved strip and continues behind windows as
  background. A paper strip pegged into the stem holds time and date, tray and devices,
  and is only as long as its contents. The current workspace is a cardstock card
  paper-clipped to the strip, identified by a cut-out gradient symbol, not a numeral.
  Battery and connectivity are drawn onto the stone.
- **Switcher view** (straight down): workspace cards or flowers laid out radially.
  Deferred (Stage 10e): no host yet; worth building once it can show what is on each
  workspace, or with the tetrapod skin.
- Logging in zooms from the environment view to a workspace. A workspace switch rotates
  around the tetrapod, and each workspace has a fixed position.
- Style: stippled luminous gradients. Art is baked from Blender as stills and short
  clips. The shell never loads a 3D model. The owner makes the final art.

## Open questions (not settled)
- Indicator form: carved into the stone with a glow inside, or light shone onto it.
- Workspace count: 6 or 9 (to suit the three-way symmetry). Default 6, configurable.
- Camera moves: pre-rendered clips first, live 3D later. Whether video plays on a
  background-layer window and on the lock surface (see architecture, API notes).
- Whether the lock surface can play the zoom before unlocking.
- Workspace rotation vs the compositor's own workspace animation: Hyprland exposes no
  animation start or end hook (none found). The leading option is to disable or simplify
  the compositor's workspace animation so the background owns the rotation.
- Several active MangoWC tags: settled in Stage 10e. The model exposes the set; debug and
  plain show every active slot in the label (`1+3`), brut marks each slot as current.
- Built-in UI & tokens (settled in Stage 11): the skin/plain/debug host abstractions were
  removed in favour of `presentation/ui/` driven by `presentation/ui/tokens.json` (with
  `DEFAULT_TOKENS` fallback), composable `bar.tiles`, standalone `power`/`theme` tiles,
  grouped `system` tile, collapsible `decor` reflow, and 4-edge (`left`/`right`/`top`/`bottom`)
  bar placement.
- Taskbar (`windows` tile) integrated cleanly as a configurable bar tile with in-bar panel.
- Notification, OSD, tray menu and launcher designs in this direction.
- Storage mount policy: our own (Stage 7), not udiskie. udiskie (extra, Python/GTK3) would
  open its own LUKS dialog on plug-in, send its own notifications, and launch the file
  manager from its own process. `storage.automount` is off by default; LUKS is never
  unlocked automatically.
- Launcher back end: Quickshell's `DesktopEntries` plus our own reading of OnlyShowIn,
  NotShowIn and TryExec (Stage 6). Elephant (Walker's back end; AUR only, a binary socket
  protocol that changed in a minor release) is deferred: an option again if clipboard
  history or other providers come back.
- Typography, palette tokens, motion curves.
- Switching between dwindle, scrolling and floating modes, and Windows-like
  drag-to-float and resize.

## Not doing
- Rust/Iced/Rune (shelved).
- Loading 3D models in the shell.
- Multiple separate skin systems (superseded by single built-in `presentation/ui/` + `tokens.json` + `bar.tiles`).
- Superseded visual directions: the ice bar and stone slab; the outdoor fjord and forest
  setting; the high-angle meadow as workspace ground; life-size devices; vellum
  surfaces, playing-card controls, the Herbarium palette, blackletter, and the
  Observatory/logbook direction.
