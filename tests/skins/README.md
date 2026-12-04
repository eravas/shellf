Test skins for the headless harness (`SHELLF_SKIN_DIRS`); never installed (dist/install-tree.sh
copies nothing from tests/).
- scene-stub: proves the scene side of the skin API (Stage 10b): bar, lock, background;
  regions set at runtime; a background that slides on workspace changes and stops; a lock
  view that holds the unlock for options.holdMs.
- scene-stub-stuck: the same QML, a lock view that never releases (deadline test).
- scene-stub-animating: the same QML, a background that never stops (the motion test must fail it).
- scene-stub-missing: requires a QML module that doesn't exist → falls back to plain.
- scene-stub-broken: a view that doesn't compile → falls back to plain.
- bad-manifest: an invalid skin.json → plain.
