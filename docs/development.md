# Development

## Run a second one

```sh
SHELLF_DRY_RUN=1 SHELLF_NOTIFICATIONS=off SHELLF_POLKIT=off qs -p .
```

It reloads when you save. Dry run means power, Wi-Fi, Bluetooth and profiles are logged, not done.
The other two keep it from taking notifications and password prompts away from the bar you use.

Talk to *this* one by its process id: `qs ipc --pid <pid> call shellf dump`.

Useful variables: `SHELLF_CONFIG` (another config.json), `SHELLF_TOKENS_PATH` (another tokens.json),
`SHELLF_STATE_DIR`, `SHELLF_FRAME_METER=1` (counts frames in the dump).

## Tests

Tests say what the shell does, never how it looks. Moving a tile, changing a colour or a size must
not break one; if it does, the test is wrong.

```sh
tests/static.sh                        # 20 s: layers, pure logic, scripts, package
tests/headless/run.sh --changed        # the shell itself: what your uncommitted changes touch
tests/headless/run.sh                  # all of it, about 5 minutes
tests/headless/run.sh levels tray      # by name; --list shows them
tests/headless/run.sh --failed         # again, only what failed
tests/headless/run.sh --restyle        # all of it on a shell with other colours, sizes, edge and order
```

Inside dotfiles they find it by themselves; elsewhere set `SHELLF_DOTFILES` or the checks against its
files are skipped, and say so.

**How the headless ones work.** Each file in `specs/` gets its own invisible Sway, D-Bus and fake
services (`fakes/`, `stubs/`), so several run at once and none can reach your session. A failure
leaves a screenshot and a full dump next to its log; the path is printed first.

**Writing one:**

```js
export default async function (t) {
  await t.shell("tray", { config: { bar: { tiles: ["clock", "tray"] } } }, async (s) => {
    await t.test("a click opens the tray", async () => {
      await s.click("tray");                         // by what it is …
      await s.opened("tray");
      await s.click("tray:discord#1");               // … or by its hitRole
      await s.want("it was told", (d) => d.tray.level === "normal");
    });
  });
}
```

- Name the tiles you need, so the default bar can change freely.
- Reach buttons with `s.toButton("id")`, not by counting Tabs. Wait with `s.want(…)`, not `sleep`.
- What must hold for any bar is in `lib/rules.mjs`.
- Every shell is also checked for clean exit, unexpected warnings, stray processes and leaked
  passwords. Warnings a test provokes on purpose go in `expect`.

`rest` runs last and alone, because it measures that nothing happens.

**What they can't see**, and you should try by hand after a change there: Hyprland, real sound,
screens and radios, suspend and resume, two monitors, and whether it looks good.

## Generated files

`scripts/refresh` writes `docs/config.md`, `dist/config.example.json`, the built-in tokens, the shadow
image and, in dotfiles, the other programs' colours. While you try things out, being behind is only
mentioned; `static.sh --strict` insists.

## Package

`scripts/build-package` builds from the last commit. `dist/install-tree.sh` decides what goes where.

`depends` is only what shellf can't start without; everything else is an `optdepends` naming what is
lost. Test tools are in neither: `nodejs`, `sway`, `grim`, `python-gobject`, `shellcheck`.
`tests/scripts/deps.sh` compares the lists with what the code uses.

## Running your own build every day

Quickshell reloads whenever a file changes, so running from the folder you edit would put every
half-saved file on your screen. Instead the daily bar runs from a second worktree on a branch called
`live`, which only moves when the tests pass:

```sh
git worktree add -b live ~/.local/share/shellf-live main     # once
cp dist/shellf.service ~/.config/systemd/user/               # once; wins over the packaged one
scripts/promote        # test main; if it passes, move live there and restart
scripts/rollback       # back one step; again for one more
scripts/check-live     # is the running one healthy?
```

## Measuring

`tests/memory/measure.sh before=main after=HEAD` compares idle memory, always in the same way.
Timings from a slow machine are good for spotting a regression, not for judging speed.
