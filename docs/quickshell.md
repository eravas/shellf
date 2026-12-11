# What Quickshell and the compositors really do

Found out by trying or by reading source, with Quickshell 0.3.2, Qt 6.12, Hyprland 0.57, MangoWC 0.19
and Sway 1.12. Check again after a major update. The code leans on these; some look like mistakes
until you know why.

## QML and JavaScript

- `{ ...x }` in an `.mjs` is a load error; `[...x]` is fine. Node accepts both, so only a real run or
  the grep in `static.sh` catches it. The regex flag `s` is refused too.
- `flatMap` and `Object.fromEntries` can be missing inside QML files. Use loops there.
- A change handler (`onXChanged`) runs before the bindings that depend on the same change. Defer with
  `Qt.callLater` if it reads one. Writing a property that the handler's own binding reads is a loop.
- A property `foo` brings a signal `fooChanged`: you can't declare another.
- `Loader.visible` bound to its item's `visible` gets stuck at false.
- A `var` holding an array of QObjects can read back as a single object. Build such arrays where you
  use them.
- `Item.focus` survives the window losing the keyboard; `activeFocus` doesn't.
- Setting `activeFocusOnTab` to false on the item that has the focus is refused with a warning.
- A `Timer` that is waiting costs nothing; it costs one wake-up each time it fires. So one-shot
  deadlines are free, and repeating timers are what the "nothing at rest" rule is about. A running
  animation costs hundreds of wake-ups a second.

## Quickshell

- **Process** has no time limit, and a program that can't be started never emits `exited`. Always go
  through `model/lib/Command.qml`. stdout is complete when `exited` fires.
- **FileView** only says a file changed; call `reload()`. Until that is done `text()` is still the old
  text, unless `blockAllReads` is set (`blockLoading` covers only the first load). It survives rename-over writes. It doesn't
  notice a folder that is created later. For a link it watches the link's folder, not where the link
  leads: a target replaced by `git checkout` goes unseen. `config/Config.qml` watches both.
- **ScriptModel** over a list of ids keeps the delegates of those that stay, so deleting one leaves the
  scroll position alone (`ui/NotificationHistory.qml`). A plain JS array as `model` rebuilds them all.
- **IpcHandler** functions must be typed. `qs ipc` exits 0 even for a refused call and 255 when nothing
  is running; `dist/shellf` sorts that out. A frozen shell never answers: wrap binds in `timeout 1`.
- **Reload** on any change to a loaded file, at once, without waiting for you to finish saving.
- `//@ pragma UseQApplication` is needed for tray menus, and costs about 2 MB.
- Tray menus open only right after real input; over IPC Wayland refuses the grab.
- **SystemClock** can fire up to half a second early. `clocktick.mjs` waits for the real minute.
- **UPower** percentages are 0 to 1, and it can't tell "not installed" from "slow".
- **PowerProfiles** doesn't say whether the daemon exists, so `ProfileModel` asks over D-Bus.
- **Networking** is NetworkManager only. A wrong password leaves a saved profile behind; shellf
  forgets it on cancel.
- **NotificationServer** never expires anything itself, and `expireTimeout` is in milliseconds
  whatever its docs say.
- **PolkitAgent** drops the first of two simultaneous requests, and can crash on an identity with no
  passwd entry. One reason lxqt-policykit is the agent by default.
- There is no general D-Bus module. UDisks2 goes through `gdbus`.

## Windows

- A layer surface learns its new size only when the compositor answers. The bar avoids that by being
  full-size all the time and masking its input.
- A window created opaque can't become transparent: set `surfaceFormat.opaque: false`.
- With `exclusiveZone: 0` a surface sits beside the bar, not under it.
- `frameSwapped` fires twice per repaint.

## Compositors

- **Hyprland** offers `ext-workspace` but refuses to switch through it, so switching uses its own IPC,
  which reports no errors. Its objects are null until the first answer. It lists only workspaces that
  exist.
- **MangoWC** has tags, several of which can be on at once. Layouts are only in `mmsg`. It passes most
  of the environment to systemd itself, but not `XDG_SESSION_DESKTOP`.
- **Sway** drops an empty workspace when you leave it.
- A dead screen locker leaves the session locked, on purpose, on all of them.

## Others

- `pam_faillock` locks the account for ten minutes after three failures, and a *cancelled* password
  prompt counts as one. So does a second hyprlock: check that none is running before starting one.
- foot reads its config once. A signal switches between the two palettes it read; newer colours have
  to be sent to each window as escape codes.
- dbus-broker delivers nothing to a monitor rule that has both `sender` and `arg0`. Use one.
