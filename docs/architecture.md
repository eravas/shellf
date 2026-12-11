# Architecture

## Three layers

```
model/          talks to the system          "NetworkManager says connected, 72 %"
   │  value: plain data
contract/       decides what it means        state "wifi", level "normal", label "Home", actions […]
   │  contract: one shape for everything
presentation/   draws it and takes input     knows nothing but contracts and tokens
```

- **model/** has one `*Model.qml` per service. It wraps a Quickshell module or a program, and gives
  out one plain object, `value`. It never imports anything visual.
- **contract/** has one pure `derive(value, config)` per component. No Qt, so plain node can test it.
- **presentation/** draws. `presentation/*.qml` are the windows and their behaviour,
  `presentation/ui/` is how things look, `presentation/common/` is behaviour shared by both. No file
  here touches a service.

`tests/static.sh` fails if a layer reaches past its neighbour. The point: the look can be thrown away
and redrawn without touching how Wi-Fi works, and the logic can be tested without a screen.

`shell.qml` puts it together; `ShellIpc.qml` is the outside's way in; `greeter.qml` is the login
screen, a separate program that shares the tokens.

## A contract

```js
{ state: "wifi", level: "normal", label: "Home",
  detail: { error: "", networks: […] },
  actions: [{ id: "disconnect", label: "Disconnect", enabled: true, arg: { name: "Home" } }] }
```

| | |
|---|---|
| `state` | what it is. Every component can be `loading` (no answer yet, for a bounded time), `absent` (no such hardware), `unavailable` (the service or program isn't there) or `error` |
| `level` | how loud to be: `normal`, `notice`, `warning`, `critical` |
| `label` | the shortest useful text, never empty |
| `detail` | everything else; `detail.error` says why |
| `actions` | all that can be done right now. `invoke(id, arg)` refuses anything not listed here, so a click, a key, IPC and a test all have the same power |

Hints on an action: `role` (`primary` for a right click or Enter, `up`/`down` for the wheel,
`open`/`dismiss` when a panel opens or closes), `closes`, `hidden`, `reason` (why it is disabled).

## Rules

- **Nothing runs at rest.** No repeating timers, no endless animations. What moves, moves once and
  stops. The one exception is an open astrolabe, which turns.
- **Every wait ends.** Services get `deadlines.serviceReadyMs`, programs `deadlines.processMs`
  (`model/lib/Command.qml`); then it is an `error` with the reason.
- **Never blank.** A failure is a state with words.
- **Secrets travel on stdin**, never in arguments, logs or the dump.
- **Programs are started through `systemd-run`**, so they outlive the bar (`model/lib/ScopedLaunch.qml`).
- **No colour or size in a view.** They are in `tokens.json`; the token lint enforces it.
- **`.mjs` files are pure** and avoid object spread, which Quickshell's engine rejects.

## The bar

`Bar.qml` is a window as large as the screen that takes input only where something is drawn. That is
why tiles can grow without the window resizing or other windows moving.

- `config/tiles.mjs` turns `bar.tiles` into a list; `BarRegionSlot.qml` loads a view for each.
- `presentation/common/regions.mjs` does the layout, as pure functions over lengths. It works along
  one axis, so every edge is the same code.
- Opening a tile: `ExpansionState.qml` is the timeline, `ExpandedPanel.qml` the panel.
  `PopoverCore.qml` is what any panel does: focus, Tab order, scrolling, Esc.
- The Codex is the clock's panel (`CodexPanel.qml`, `ui/CodexFolio.qml`). Its chapters are prose whose
  words are the controls: `ui/ProsePage.qml` draws it, `ui/prose.mjs` has the typing, and
  `ui/codexProse.mjs` and `ui/soundProse.mjs` turn contracts into the sentences.
- The edge is `bar.edge`, or the one chosen in the Codex (`BarModel.qml`, kept in the state folder as
  `bar.json` until `bar.edge` is edited). Between a side and top or bottom `shell.qml` makes the bars
  again, and reopens the Codex if it was open.
- Volume, microphone and brightness open a gauge inside their own row instead (`ui/DockRow.qml`).

Only one thing owns the keyboard. A password dialog closes the rest and keeps it closed.

## Colours

```
tokens.json ─┬─────────────────────────────► TokenLoader ► Tokens (what views read)
             └► gen-wallpaper-tokens.mjs + the wallpaper ► ~/.local/state/shellf/tokens.json ─┘ (used if it exists)

ThemeModel ► externalThemes.mjs ► sync-theme.sh ► the other programs' files, foot's open windows
```

- `PaletteModel` runs the generator when the wallpaper changes; [palette.md](palette.md) has the how and
  the meaning of each colour.
- `model/externalThemes.mjs` lists every file written for another program (`THEME_TARGETS`).
  `sync-theme.sh` and dotfiles' `install.sh` carry the same list; a test compares the three.
- `presentation/ui/defaultTokens.mjs` is a built-in copy for when `tokens.json` can't be read.

## Compositors

`model/compositor/` picks one adapter at start: Hyprland if its socket answers (the variable alone
proves nothing, it leaks into nested sessions), else `ext-workspace` (MangoWC, Sway), else none.
Workspaces come from there. Window layouts are in `LayoutModel.qml`: `hyprctl` or `mmsg`. No other
file may name a compositor.

## Add a component

1. `model/FooModel.qml`: wrap the service; expose `value`; bound every wait.
2. `contract/foo.mjs`: `derive(value, cfg)`. Test it in `tests/contract/`.
3. Wire it in `model/Services.qml`, `contract/ShellContracts.qml` and the dump in `ShellIpc.qml`.
4. On the bar: a tile in `config/tiles.mjs` and a view in `BarRegionSlot.qml` (`ui/Small.qml` does for
   a simple one).
5. Give clickable parts a `hitRole` (`"foo:<key>"`) so tests can find them.
6. A setting: `config/defaults.mjs`, `parse.mjs`, `doc.mjs`, then `scripts/refresh`.
7. A program or service it needs: `dist/arch/PKGBUILD`.
8. `tests/headless/specs/foo.mjs`, and a line in `tests/headless/select.mjs`.
