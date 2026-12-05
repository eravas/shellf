Test skins for the headless harness (`SHELLF_SKIN_DIRS`); never installed (dist/install-tree.sh
copies nothing from tests/).
- scene-stub: proves the scene side of the skin API (Stage 10b): bar, lock, background;
  regions set at runtime; a background that slides on workspace changes and stops; a lock
  view that holds the unlock for options.holdMs. Stage 10d: flat views for the four windows
  (Dialog.qml for polkit and storage unlock, Launcher.qml, NotificationCard.qml).
- scene-stub-stuck: the same QML, a lock view that never releases (deadline test).
- scene-stub-animating: the same QML; its first workspace change starts an animation that never
  stops (the context-switch check must fail it).
- scene-stub-ticking: the same QML with a 1 s repeating timer bound to something visible (cheap in
  context switches; the frame check must fail it).
- scene-stub-inbar: scene-stub's views (`"qml": "../scene-stub"`) with `bar.expansion: "inBar"`,
  motion tokens, two top modules (network tall, `options.tall`) and a bottom group of three
  (Stage 10c in-bar expansion).
- scene-stub-inbar-light: scene-stub-inbar with a light background surface (`options.light`),
  so the in-bar shadow shows in pixels, and the bottom group framed (Stage 10d).
- scene-stub-inbar-overflow: scene-stub-inbar-light with the bottom group's frame in mode
  `overflow` (Stage 10e): the frame keeps the bar's width while a bottom module is expanded.
- lock-escape: a hostile lock view that tries every path it is given to end the lock (Stage 10c),
  and logs everything it can reach while a password is typed (Stage 10d secrecy).
- secret-escape: scene-stub's views with LeakDialog.qml for polkit and storage unlock, which
  logs everything its API reaches while a secret is typed (Stage 10d secrecy).
- window-broken: polkit from scene-stub, a launcher view that doesn't compile (BrokenWindow.qml)
  and a card that can't be created (MissingPropCard.qml): each window alone falls back to plain.
- scene-stub-missing: requires a QML module that doesn't exist → falls back to plain.
- scene-stub-broken: a view that doesn't compile → falls back to plain.
- bad-manifest: an invalid skin.json → plain.
