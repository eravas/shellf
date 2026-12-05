# System-level setup

What the desktop needs outside `$HOME`. No `/etc` file is copied or edited: on the development
machine `pacman -Qii` lists no modified backup files, there are no drop-ins under
`/etc/systemd`, and `/etc/ly/config.ini` equals the packaged example. What's left is system
services that the packages install but don't enable.

`install.sh --apply` runs each **apply** command after a prompt, unless **check** says it's
already done; `install.sh --remove --apply` runs each **undo** after a prompt, but only for
items the install itself applied (it records them). The table below is what the script reads:
one item per line, fields separated by ` | `: id, check, apply, undo, why.

```system-items
ly | systemctl is-enabled --quiet ly@tty2.service | sudo systemctl enable ly@tty2.service | sudo systemctl disable ly@tty2.service | the login screen (display manager) on tty2; it starts the Hyprland and MangoWC sessions
networkmanager | systemctl is-enabled --quiet NetworkManager.service | sudo systemctl enable --now NetworkManager.service | sudo systemctl disable --now NetworkManager.service | networking; shellf's network item and the nmtui hand-off talk to it
bluetooth | systemctl is-enabled --quiet bluetooth.service | sudo systemctl enable --now bluetooth.service | sudo systemctl disable --now bluetooth.service | BlueZ; shellf's Bluetooth item talks to it
power-profiles | systemctl is-enabled --quiet power-profiles-daemon.service | sudo systemctl enable --now power-profiles-daemon.service | sudo systemctl disable --now power-profiles-daemon.service | the power profile in shellf's battery popover (it's also D-Bus activated; enabling starts it at boot as on the development machine)
```

Notes:
- **ly** is enabled without `--now`: starting it from inside a running graphical session would
  take over tty2. It takes effect at the next boot. Arch's ly package also suggests
  disabling `getty@tty2.service`; it isn't enabled by default, so there is nothing to undo.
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
