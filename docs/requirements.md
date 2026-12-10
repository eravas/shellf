# Requirements

A from-scratch personal Wayland desktop shell on Arch, built on Quickshell (QML/JS). It
replaces the Illuminated Desktop shell, whose visuals were hard-coded. Structure and
behaviour come first; the look lives in one token file and the `presentation/ui/` views.

## Platform
- Quickshell only. The Rust rewrite (Iced, Rune) is shelved. Reopen it only if the owner
  does, or if a concrete Quickshell limitation forces it.
- Compositors: **MangoWC is the primary session**; Hyprland (Lua config) is fully supported.
  The compositor owns window management. dwl-class compositors get the core through
  `compositor: "none"` (no workspaces). Headless Sway runs the automatic tests.
- Back ends are standard services: NetworkManager, PipeWire/wpctl, UPower, logind,
  UDisks2, BlueZ, power-profiles-daemon and compositor IPC. The shell wraps them and
  reimplements none of them.
- The shell installs and removes cleanly as one Arch package and touches nothing unrelated.

## Shell and session (settled)
- **Two repos.** `shellf` is the shell (this repo). The desktop around it (packages,
  compositor configs, idle/lock, launcher, file manager, polkit agent, portals, editor and
  terminal configs, one install script) is the `dotfiles` repo, which carries shellf as a
  git submodule.
- **Resilience first.** Anything the session needs to stay usable is a standard tool that
  keeps working if shellf is down: rofi (launcher, clipboard picker), swaylock (fallback
  locker), lxqt-policykit (polkit agent), pcmanfm-qt + udisksctl (files, removable drives),
  cliphist, mako (notification fallback, D-Bus-activated only when shellf doesn't hold the
  name), and waybar (crash-fallback bar via `OnFailure=`). This also keeps shellf's own scope
  small enough for one developer.
- **What shellf owns:** the bar; its expanded panels and popovers; notifications
  (`org.freedesktop.Notifications`) and their popups; the SNI tray host; the keybind cheat
  sheet; the Codex; the in-shell lock screen (`shellf lock`, used by swayidle and both
  compositors, with swaylock as the fallback); and, off by default, its own polkit agent and
  storage UI (on for standalone configs).
- **The lock fails locked.** A crash, restart or reload never unlocks; only PAM (`login`)
  does. The presentation may delay a granted unlock (`lock.transitionMaxMs`, ≤ 3 s, off by
  default) and never cause one.
- **Bar:** one per output, on any edge (`left`, `right`, `top`, `bottom`), composed from
  `bar.tiles` (with collapsible `decor` fillers), expanded or compact width. An optional
  `windows` tile lists toplevels; tiling and workspaces remain the main way to switch.
- **Keyboard first, mouse second.** Launcher, cheat sheet, Codex, bar focus, power menu and
  hardware keys are all bound (dotfiles `keybinds.toml` generates both compositors' binds).
- **At a glance, without interaction:** time (minutes over date), battery, connectivity.
- **Storage** devices are small type-specific objects; LUKS volumes look visibly different.
- **One user config** (`~/.config/shellf/config.json`, JSON with `//` comments) drives
  behaviour; invalid keys fall back per key and are reported on the bar.
- **Layers:** model (services, state machines; no visual types) → contract (`level`,
  `state`, `label`, `detail`, `actions` per component) → presentation (`presentation/`
  hosts + `presentation/ui/` views). Views read contracts only.

## Look (current direction: Grimoire)
- All visual values in `presentation/ui/tokens.json` (built-in fallback in `tokens.mjs`):
  19 semantic colour roles per scheme (light "vellum", dark "obsidian"), an opacity scale,
  type (IBM Plex Sans Condensed, IBM Plex Mono, Germania One for display), spacing, motion,
  patterns, glyphs and icons. The views hard-code none of them (token lint).
- External programs follow the same palette: shellf generates qt6ct, swaylock, rofi,
  waybar, mango and hypr colour files from the tokens and switches them with the scheme.
  foot and Neovim carry their own mapping of the same 19 roles.
- Motifs: alchemical/manuscript naming (Codex chapters, Invoke), astrolabe network plate,
  tick gauges, swallowtail ribbon. Art the owner supplies; generated gradients and glows are
  fine.
- **Tetrapod** (the 3D scene direction) is parked for more powerful hardware. With the skin
  API removed (Stage 11), it would be a replacement of `presentation/ui/`, not a skin.

## Behaviour constraints
- Nothing animates at rest: no repeating timers, no infinite animations, no per-frame
  repaint while idle (a panel or the Codex being open counts as idle; the one exception is
  the astrolabe, which turns while the network popover or Codex chapter I is open). One-shot transitions
  that settle are fine. `tests/static.sh` enforces the timer/animation rule.
- The clock updates once a minute, aligned to the minute boundary.
- An unavailable service or an error is an explicit state with detail, never a blank.
  Every wait (IPC, D-Bus, process) is bounded.

## Hardware
- **Primary target:** the owner's main machine, Intel iGPU, 1440p at 60 Hz. This drives
  design and performance judgements.
- **Second-class target and current dev machine:** Dell Inspiron 15 3567 (i5-7200U, 8 GB,
  HDD, HD 620). It must work there.

## Open questions
- Codex Binding/Colophon chapters: generated from the real binds and session, or kept as
  decorative text (architecture, Risks).
- Glyphs outside IBM Plex (🜁 ᛒ ♫ ☼ ⊞ ❖): vendor a font or drop them.
- Workspace count: 6 or 9. Default 6, configurable.
- Switcher/overview view: none yet (MangoWC's overview is bound).
- Mode switching between dwindle, scrolling and floating, and drag-to-float/resize.
- Typography and motion details beyond the current tokens.

## Not doing
- Rust/Iced/Rune (shelved). Loading 3D models in the shell.
- An in-shell launcher (removed; rofi). A skin loader or several presentations at once
  (removed in Stage 11).
- Superseded looks: the ice bar and stone slab, fjord/forest, vellum surfaces with
  playing-card controls, the Herbarium palette, blackletter, Observatory/logbook, and the
  brut/CARGO first pass (its palette and structure live on in Grimoire).
