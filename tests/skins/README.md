Test skins for the headless harness (`SHELLF_SKIN_DIRS`); never installed (dist/install-tree.sh
copies nothing from tests/).
- scene-stub: proves the scene side of the skin API (Stage 10b): bar, lock, background;
  regions set at runtime; a background that slides on workspace changes and stops; a lock
  view that holds the unlock for options.holdMs.
- scene-stub-stuck: the same QML, a lock view that never releases (deadline test).
- scene-stub-animating: the same QML; its first workspace change starts an animation that never
  stops (the context-switch check must fail it).
- scene-stub-ticking: the same QML with a 1 s repeating timer bound to something visible (cheap in
  context switches; the frame check must fail it).
- scene-stub-inbar: scene-stub's views (`"qml": "../scene-stub"`) with `bar.expansion: "inBar"`,
  motion tokens, two top modules (network tall, `options.tall`) and a bottom group of three
  (Stage 10c in-bar expansion).
- lock-escape: a hostile lock view that tries every path it is given to end the lock (Stage 10c).
- scene-stub-missing: requires a QML module that doesn't exist → falls back to plain.
- scene-stub-broken: a view that doesn't compile → falls back to plain.
- bad-manifest: an invalid skin.json → plain.
