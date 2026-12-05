// Pure: keybind cheat sheet data for Hyprland and MangoWC (kept in sync with
// session/config/hypr/.config/hypr/hyprland.lua and session/config/mango/.config/mango/config.conf).
export function sectionsFor(compositor) {
  const isMango = compositor === "ext-workspace" || compositor === "mango";
  const programs = {
    title: "Programs & Shell",
    items: [
      ["SUPER + SPACE", "App launcher (shellf / fuzzel)"],
      ["SUPER + Q", "Terminal (kitty)"],
      ["SUPER + E", "File manager (thunar)"],
      ["SUPER + R", "External launcher (fuzzel)"],
      ["SUPER + N", "Notifications"],
      ["SUPER + L", "Lock screen"],
      ["SUPER + SHIFT + Q", "Power menu"],
      ["SUPER + /", "This cheat sheet"],
    ],
  };
  const windows = {
    title: "Windows",
    items: [
      ["SUPER + C", "Close window"],
      ["SUPER + V", "Toggle floating"],
      ["SUPER + Arrows", "Move focus"],
      ["SUPER + S", "Toggle scratchpad"],
      ["SUPER + SHIFT + S", isMango ? "Send to scratchpad" : "Move to scratchpad"],
      isMango ? ["SUPER + J", "Switch layout"] : ["SUPER + J", "Toggle split (dwindle)"],
      isMango ? ["SUPER + TAB", "Workspace overview"] : ["SUPER + P", "Toggle pseudo-tile"],
      isMango ? ["SUPER + CTRL + R", "Reload config"] : ["SUPER + M", "Exit compositor"],
    ].concat(isMango ? [["SUPER + M", "Exit compositor"]] : []),
  };
  const workspaces = {
    title: isMango ? "Tags & Mouse" : "Workspaces & Mouse",
    items: [
      [isMango ? "SUPER + 1..9" : "SUPER + 1..0", isMango ? "Switch tag" : "Switch workspace"],
      [isMango ? "SUPER + SHIFT + 1..9" : "SUPER + SHIFT + 1..0", isMango ? "Move window to tag" : "Move window to workspace"],
      ["SUPER + Scroll", "Previous / next workspace"],
      ["3-Finger Swipe", "Switch workspace"],
      ["SUPER + LMB", "Drag window"],
      ["SUPER + RMB", "Resize window"],
    ],
  };
  const media = {
    title: "Screenshots & Hardware",
    items: [
      ["SUPER + SHIFT + R", "Region screenshot (satty)"],
      ["SUPER + SHIFT + F", "Full screenshot"],
      ["Vol Up / Down / Mute", "Speaker volume / mute"],
      ["Mic Mute", "Microphone mute"],
      ["Brightness Up / Down", "Screen brightness"],
      ["Media Keys", "Play / Pause / Next / Prev"],
    ],
  };
  return [programs, windows, workspaces, media];
}
