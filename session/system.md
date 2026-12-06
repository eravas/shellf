# System-level setup

What the desktop needs outside `$HOME`: system services that packages install without enabling,
plus `/etc/greetd/config.toml` for the Quickshell greeter (`greeter.qml`).

`install.sh --apply` runs each **apply** command after a prompt, unless **check** says it's
already done; `install.sh --remove --apply` runs each **undo** after a prompt, but only for
items the install itself applied (it records them). The table below is what the script reads:
one item per line, fields separated by ` | `: id, check, apply, undo, why.

```system-items
greetd | systemctl is-enabled --quiet greetd.service | sudo systemctl enable greetd.service | sudo systemctl disable greetd.service | the login manager (runs cage + shellf's Quickshell greeter on tty1; starts Hyprland and MangoWC sessions)
networkmanager | systemctl is-enabled --quiet NetworkManager.service | sudo systemctl enable --now NetworkManager.service | sudo systemctl disable --now NetworkManager.service | networking; shellf's network item and the nmtui hand-off talk to it
bluetooth | systemctl is-enabled --quiet bluetooth.service | sudo systemctl enable --now bluetooth.service | sudo systemctl disable --now bluetooth.service | BlueZ; shellf's Bluetooth item talks to it
power-profiles | systemctl is-enabled --quiet power-profiles-daemon.service | sudo systemctl enable --now power-profiles-daemon.service | sudo systemctl disable --now power-profiles-daemon.service | the power profile in shellf's battery popover (it's also D-Bus activated; enabling starts it at boot as on the development machine)
```

Notes:
- **`/etc/greetd/config.toml` setup** (`greetd` + `cage` + `shellf`'s `greeter.qml`):
  ```toml
  [terminal]
  vt = 1

  [default_session]
  command = "cage -s -- qs -p /usr/share/shellf/greeter.qml"
  user = "greeter"
  ```
  - **Keep `-s` on `cage`**: enables VT switching (`Ctrl+Alt+F2`, `F3`, …) so a rescue TTY is
    always reachable if the greeter or compositor misbehaves.
  - **Broken / disabled internal laptop display**: add `-m last` to `cage` (`command = "cage -s -m last -- qs -p /usr/share/shellf/greeter.qml"`) so `cage` renders on the active external monitor, and optionally disable the broken connector at boot via kernel parameter `video=eDP-1:d`.
  - **Dark scheme default**: prefix the command with `env SHELLF_GREETER_SCHEME=dark` (`command = "cage -s -- env SHELLF_GREETER_SCHEME=dark qs -p /usr/share/shellf/greeter.qml"`).
  - **`greetd.service`** is enabled without `--now`: starting it from inside a running graphical
    session would tear down the session. It takes effect at the next boot.
- **Safe testing checklist before switching from `ly` to `greetd`**:
  1. Verify `/usr/share/shellf/greeter.qml` is installed and world-readable for the `greeter` user (`stat -c '%a %n' /usr/share/shellf/greeter.qml` shows `644`).
  2. Switch to a spare TTY (`Ctrl+Alt+F3`), log in as your normal user, and test preview mode safely without touching `/etc/greetd/config.toml`:
     ```sh
     cage -s -- qs -p /usr/share/shellf/greeter.qml
     ```
     Check that the clock, session selector, username/password fields, light/dark toggle, `SHELLF_GREETER_SKIN=fallback` view, and `Ctrl+Alt+F2` VT switching all work, then exit via the `QUIT` button or `Ctrl+Q`.
  3. Back up `/etc/greetd/config.toml` and write the `[terminal]` / `[default_session]` config above.
  4. Disable `ly` (`sudo systemctl disable ly@tty2.service`) and enable `greetd` (`sudo systemctl enable greetd.service`).
  5. Reboot and verify logging into MangoWC and Hyprland.
- **NetworkManager**: enabling it also enables `NetworkManager-wait-online.service` and the
  `dbus-org.freedesktop.nm-dispatcher.service` alias (its `[Install]` section); disabling
  removes them again. Don't run two network managers: if `systemd-networkd` or `iwd` is
  enabled, decide which one stays before you apply this.
- Not needed: UPower and UDisks2 are D-Bus activated; PipeWire, pipewire-pulse and
  WirePlumber are enabled for every user by their packages (`/etc/systemd/user/`).
- Not part of the desktop, though enabled on the development machine: `systemd-timesyncd`
  (clock sync, a base-system choice).
- **Optional lock-on-suspend margin:** `systemd-logind` delays sleep for `before-sleep`
  locks up to `InhibitDelayMaxSec` (default `5` s). `swaylock` locks immediately well inside
  5 s and `scripts/lock-cmd` bounds `shellf lock` confirmation to `2000` ms, so the default
  is sufficient. On slow HDDs or if you need extra margin, add a drop-in at
  `/etc/systemd/logind.conf.d/10-shellf-sleep-delay.conf`:
  ```ini
  [Login]
  InhibitDelayMaxSec=8
  ```
