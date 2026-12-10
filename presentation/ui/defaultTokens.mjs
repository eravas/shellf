// Generated from tokens.json by scripts/gen-tokens.mjs: don't edit.
export const DEFAULT_TOKENS = {
 "version": 1,
 "about": "shellf visual tokens: 21 semantic colours (light/dark) + opacity scale, typography, spacing, motion, patterns and decor defaults.",
 "schemes": {
  "light": {
   "color": {
    "ground": "#EAEAE7",
    "surface": "#F3F3F0",
    "recess": "#DEDED9",
    "well": "#161412",
    "wellInk": "#F3F3F0",
    "alt": "#1F4BFF",
    "altInk": "#F3F3F0",
    "ink": "#191715",
    "inkMuted": "#65605B",
    "inkGhost": "#9A958E",
    "line": "#C6C5C0",
    "frame": "#A8A59E",
    "accent": "#FF5A1F",
    "accentInk": "#191715",
    "critical": "#CC0055",
    "criticalInk": "#FFFFFF",
    "ok": "#2D7A43",
    "warn": "#755900",
    "notice": "#2256BB",
    "magic": "#6D35B8",
    "info": "#2B8A78",
    "transparent": "#00000000"
   }
  },
  "dark": {
   "color": {
    "ground": "#12100E",
    "surface": "#1E1B19",
    "recess": "#161412",
    "well": "#0B0A08",
    "wellInk": "#F3F3F0",
    "alt": "#1F4BFF",
    "altInk": "#F3F3F0",
    "ink": "#F3F3F0",
    "inkMuted": "#9E9890",
    "inkGhost": "#6E6963",
    "line": "#332F2B",
    "frame": "#3E3934",
    "accent": "#FF5A1F",
    "accentInk": "#191715",
    "critical": "#FF1E7A",
    "criticalInk": "#FFFFFF",
    "ok": "#7ED48E",
    "warn": "#E1B850",
    "notice": "#5C94FF",
    "magic": "#C074FF",
    "info": "#4CC9B0",
    "transparent": "#00000000"
   }
  }
 },
 "terminal": {
  "light": {
   "black": "well",
   "red": "critical",
   "green": "ok",
   "yellow": "warn",
   "blue": "notice",
   "magenta": "magic",
   "cyan": "info",
   "white": "ink",
   "brightBlack": "inkGhost",
   "brightWhite": "ink",
   "bright": -0.08
  },
  "dark": {
   "black": "well",
   "red": "critical",
   "green": "ok",
   "yellow": "warn",
   "blue": "notice",
   "magenta": "magic",
   "cyan": "info",
   "white": "ink",
   "brightBlack": "inkGhost",
   "brightWhite": "#FFFFFF",
   "bright": 0.1
  }
 },
 "opacity": {
  "hover": 0.08,
  "tint": 0.14,
  "dither": 0.16,
  "empty": 0.45,
  "muted": 0.52
 },
 "type": {
  "family": {
   "ui": "IBM Plex Sans Condensed",
   "mono": "IBM Plex Mono",
   "display": "Germania One"
  },
  "displayFile": "fonts/GermaniaOne-Regular.ttf",
  "features": {
   "tnum": 1
  },
  "weight": {
   "regular": 400,
   "medium": 500,
   "semibold": 600,
   "bold": 700
  },
  "size": {
   "rail": 8,
   "micro": 10,
   "clockTime": 31,
   "clockStacked": 22,
   "clockDate": 10,
   "rowValue": 14,
   "rowValueCompact": 12,
   "rowState": 10,
   "rowTag": 10,
   "word": 12,
   "count": 14,
   "storage": 10,
   "slotMark": 10,
   "panelTitle": 19,
   "code": 10,
   "panelBody": 12,
   "panelSub": 10,
   "calDay": 12,
   "button": 10,
   "lockTime": 120,
   "lockDate": 16,
   "dialogTitle": 22,
   "query": 18,
   "prose": 18,
   "cardSummary": 13,
   "cardBody": 12,
   "cardApp": 10
  },
  "letterSpacing": {
   "rail": 1.3,
   "clockTime": -0.6,
   "clockDate": 0.4,
   "rowValue": -0.1
  },
  "lineHeight": {
   "clockTime": 0.92,
   "clockStacked": 0.94
  }
 },
 "radius": {
  "plate": 6,
  "small": 4
 },
 "border": {
  "plate": 1.5,
  "slot": 1.5,
  "row": 1,
  "divider": 1,
  "bar": 2,
  "tag": 1,
  "hairline": 1
 },
 "space": {
  "barPad": {
   "expanded": 4,
   "compact": 3
  },
  "clock": {
   "padTop": {
    "expanded": 6,
    "compact": 5
   },
   "padX": {
    "expanded": 6,
    "compact": 3
   },
   "padBottom": {
    "expanded": 6,
    "compact": 4
   },
   "dateGap": {
    "expanded": 5,
    "compact": 3
   },
   "datePad": {
    "expanded": 3,
    "compact": 2
   },
   "horizontalGap": 8,
   "horizontalPadX": {
    "expanded": 10,
    "compact": 8
   }
  },
  "workspace": {
   "pad": {
    "expanded": 5,
    "compact": 3
   },
   "gap": {
    "expanded": 3,
    "compact": 2
   },
   "columns": {
    "expanded": 3,
    "compact": 2
   },
   "compactMax": 4,
   "slotHeight": {
    "expanded": 24,
    "compact": 20
   },
   "horizontalSlotWidth": {
    "expanded": 26,
    "compact": 22
   },
   "glyph": 12,
   "panelColumns": 3,
   "panelGap": 6,
   "panelTileHeight": 64,
   "panelGlyph": 22,
   "panelPad": 5
  },
  "storage": {
   "pad": {
    "expanded": 4,
    "compact": 3
   },
   "gap": {
    "expanded": 3,
    "compact": 2
   },
   "rowHeight": {
    "expanded": 20,
    "compact": 19
   },
   "padX": {
    "expanded": 5,
    "compact": 3
   },
   "horizontalPadX": 6,
   "encPad": {
    "expanded": 10,
    "compact": 7
   },
   "icon": 11,
   "iconGap": 4
  },
  "taskbar": {
   "pad": 4,
   "gap": 3,
   "columns": {
    "expanded": 2,
    "compact": 1
   },
   "preview": {
    "expanded": 4,
    "compact": 2
   },
   "cell": {
    "expanded": 36,
    "compact": 34
   },
   "horizontalCell": {
    "expanded": 28,
    "compact": 22
   },
   "icon": {
    "expanded": 18,
    "compact": 16
   },
   "indicator": 3,
   "dimOpacity": 0.45,
   "panelGap": 6,
   "cardWidth": 220,
   "scrollStep": 120,
   "thumbHeight": 108,
   "thumbIcon": 32,
   "cardFoot": 26,
   "cardIcon": 14,
   "cardPadX": 6,
   "closeBox": 22,
   "closeIcon": 10
  },
  "tray": {
   "pad": 5,
   "gap": 3,
   "preview": {
    "expanded": 3,
    "compact": 1
   },
   "cell": 16,
   "icon": 13,
   "panelColumns": 7,
   "panelCell": 28,
   "panelIcon": 20,
   "panelGap": 6
  },
  "notifications": {
   "height": 28,
   "padLeft": 11,
   "padRight": 5,
   "horizontalPadX": 8,
   "icon": 12,
   "iconGap": 4,
   "countPadX": 5,
   "countPadY": 1
  },
  "plateSmall": {
   "height": 26,
   "padX": 6
  },
  "row": {
   "height": {
    "expanded": 28,
    "compact": 42
   },
   "horizontalWidth": {
    "expanded": 84,
    "compact": 64
   },
   "padLeft": {
    "expanded": 10,
    "compact": 7
   },
   "padRight": {
    "expanded": 6,
    "compact": 2
   },
   "gap": 2,
   "icon": 14,
   "tagPadX": 4,
   "tagPadY": 1,
   "signalSteps": 4,
   "signalMargin": 5,
   "dot": 5,
   "dotGap": 3,
   "horizontalPadX": {
    "expanded": 8,
    "compact": 6
   },
   "horizontalGap": 6,
   "leadGap": 5,
   "horizontalExpandedWidth": 156,
   "verticalExpandedHeight": 112,
   "miniTicks": 5,
   "miniTickW": 2,
   "miniTickH": 8,
   "miniTickGap": 2,
   "gaugeTicks": 15,
   "gaugeTickW": 2,
   "gaugeTickH": 10,
   "gaugeTickGap": 2,
   "gaugePadX": 6,
   "gaugePadY": 5
  },
  "power": {
   "height": 26,
   "horizontalWidth": {
    "expanded": 36,
    "compact": 28
   },
   "gapTop": 3,
   "gap": 3,
   "icon": 14
  },
  "panel": {
   "pad": 8,
   "rowSpacing": 6,
   "buttonSpacing": 4,
   "buttonHeight": 24,
   "buttonPadX": 8,
   "listRow": 28,
   "listPadX": 8,
   "marker": 2,
   "focusRing": 2,
   "titleGap": 2,
   "lineGap": 2,
   "cardPadLeft": 12,
   "cardPadY": 6,
   "disabledOpacity": 0.55,
   "bodyLines": 3
  },
  "history": {
   "width": 340,
   "maxHeight": 420,
   "share": 0.55,
   "gap": 4,
   "icon": 14,
   "bin": 26,
   "cross": 10,
   "thumb": 3,
   "lines": 40
  },
  "dialog": {
   "width": 360,
   "pad": 14,
   "gap": 8,
   "fieldHeight": 34,
   "buttonHeight": 28,
   "buttonPadX": 14,
   "fieldPadX": 10
  },
  "codex": {
   "width": 1120,
   "height": 620,
   "share": 0.6,
   "monthRow": 34,
   "sideRow": 26,
   "monthGap": 22
  },
  "prose": {
   "gap": 20,
   "line": 4,
   "indent": 18,
   "drag": 3
  },
  "quadrant": {
   "pad": 16,
   "gap": 10,
   "arm": 3,
   "pivot": 16
  },
  "lock": {
   "gap": 14,
   "pad": 18,
   "capsPadX": 6
  },
  "card": {
   "width": 340,
   "pad": 10,
   "gap": 4,
   "marginTop": 8,
   "marginSide": 8,
   "icon": 32,
   "close": 18,
   "actionHeight": 22,
   "actionPadX": 8
  },
  "rail": {
   "pad": 6,
   "padX": 2,
   "minLength": 60,
   "gap": 6,
   "rotation": -90
  },
  "scale": {
   "pad": 10,
   "tick": 4,
   "month": 9,
   "pointer": 12,
   "pointerWidth": 3,
   "named": 28,
   "minLength": 190
  },
  "strip": {
   "height": 15,
   "horizontalWidth": 16,
   "padX": 5,
   "gap": 4,
   "barW": 2,
   "barGap": 2,
   "barH": 7
  }
 },
 "panels": {
  "default": {
   "bg": "surface",
   "ink": "ink",
   "sub": "inkMuted",
   "item": "recess",
   "itemBorder": "line",
   "itemInk": "ink",
   "current": "well",
   "currentInk": "wellInk",
   "focus": "accent",
   "border": "frame"
  },
  "dock": {
   "bg": "surface",
   "ink": "ink",
   "sub": "inkMuted",
   "item": "recess",
   "itemBorder": "line",
   "itemInk": "ink",
   "current": "well",
   "currentInk": "wellInk",
   "focus": "accent",
   "border": "frame"
  },
  "clock": {
   "bg": "well",
   "ink": "wellInk",
   "sub": "inkMuted",
   "item": "recess",
   "itemBorder": "line",
   "itemInk": "ink",
   "current": "accent",
   "currentInk": "accentInk",
   "focus": "accent",
   "border": "frame"
  },
  "clock.light": {
   "bg": "surface",
   "ink": "ink",
   "sub": "inkMuted",
   "item": "recess",
   "itemBorder": "line",
   "itemInk": "ink",
   "current": "accent",
   "currentInk": "accentInk",
   "focus": "accent",
   "border": "frame"
  },
  "workspace": {
   "bg": "alt",
   "ink": "altInk",
   "sub": "altInk",
   "item": "surface",
   "itemBorder": "frame",
   "itemInk": "ink",
   "current": "well",
   "currentInk": "accent",
   "focus": "accent",
   "border": "frame"
  },
  "power": {
   "bg": "surface",
   "ink": "ink",
   "sub": "inkMuted",
   "item": "recess",
   "itemBorder": "line",
   "itemInk": "ink",
   "current": "well",
   "currentInk": "wellInk",
   "focus": "accent",
   "border": "frame"
  }
 },
 "panelKind": {
  "battery": "dock",
  "volume": "dock",
  "microphone": "dock",
  "brightness": "dock",
  "network": "dock",
  "bluetooth": "dock",
  "clock": "clock",
  "workspace": "workspace",
  "power": "power"
 },
 "powerButtons": {
  "lock": [
   "recess",
   "ink"
  ],
  "suspend": [
   "recess",
   "ink"
  ],
  "logout": [
   "recess",
   "ink"
  ],
  "reboot": [
   "recess",
   "ink"
  ],
  "poweroff": [
   "critical",
   "criticalInk"
  ],
  "cancel": [
   "recess",
   "ink"
  ],
  "confirm": [
   "critical",
   "criticalInk"
  ]
 },
 "bar": {
  "expanded": 96,
  "compact": 56,
  "horizontal": 44,
  "horizontalCompact": 34,
  "panelWidth": 268
 },
 "edge": {
  "expanded": 6,
  "compact": 5
 },
 "fill": {
  "subtle": 0.09
 },
 "shadow": {
  "contact": {
   "y": 2,
   "blur": 6,
   "alpha": 0.18
  },
  "ambient": {
   "y": 12,
   "blur": 28,
   "alpha": 0.26
  }
 },
 "motion": {
  "expandMs": 260,
  "collapseMs": 170,
  "fadeMs": 120,
  "easing": "outCubic",
  "expandCurve": [
   0.2,
   0,
   0,
   1
  ],
  "collapseCurve": [
   0.4,
   0,
   1,
   1
  ],
  "lift": [
   0,
   0
  ],
  "crossfade": {
   "rowOutMs": 60,
   "contentInDelayMs": 190,
   "contentInMs": 120,
   "contentOutMs": 60,
   "rowInDelayMs": 120,
   "rowInMs": 90
  },
  "peek": {
   "ms": 140,
   "holdMs": 1000,
   "curve": [
    0.2,
    0,
    0,
    1
   ]
  },
  "close": {
   "shrinkMs": 170,
   "curve": [
    0.4,
    0,
    1,
    1
   ]
  }
 },
 "glyphs": [
  "#####/#...#/#.#.#/#...#/#####",
  "..#../..#../#####/..#../..#..",
  "#...#/.#.#./..#../.#.#./#...#",
  "#.#.#/#.#.#/#.#.#/#.#.#/#.#.#",
  "..#../.###./#####/.###./..#..",
  "###../#..../#####/....#/..###",
  "#####/...../#####/...../#####",
  "#####/#...#/#...#/#...#/#####",
  "..#../.#.#./#...#/.#.#./..#..",
  "#...#/##.##/#.#.#/#...#/#...#",
  "#####/.###./..#../.###./#####",
  "..#../.###./#.#.#/..#../..#..",
  "..#../..#../#.#.#/.###./..#..",
  "##.##/##.##/...../##.##/##.##",
  "#...#/..#../#.#.#/..#../#...#",
  "#####/#..../#.###/#...#/#####",
  "..###/.#.../#####/...#./###..",
  "#...#/#...#/#####/#...#/#...#",
  ".###./#...#/#.#.#/#...#/.###.",
  "#.#.#/.#.#./#.#.#/.#.#./#.#.#"
 ],
 "codes": {
  "titles": {
   "clock": "Calendar",
   "workspace": "Workspaces",
   "storage": "Storage",
   "notifications": "Notifications",
   "battery": "Battery",
   "network": "Network",
   "bluetooth": "Bluetooth",
   "power": "Power",
   "taskbar": "Windows",
   "polkit": "Authentication",
   "config": "Configuration",
   "volume": "Volume",
   "microphone": "Microphone",
   "brightness": "Brightness",
   "tray": "Tray"
  },
  "group": {
   "battery": [
    "15",
    "PWR"
   ],
   "audio": [
    "12",
    "AUD"
   ],
   "display": [
    "11",
    "DSP"
   ],
   "network": [
    "13",
    "NET"
   ],
   "system": [
    "14",
    "SYS"
   ]
  },
  "metric": {
   "cpu": "CPU",
   "memory": "MEM",
   "disk": "DSK"
  },
  "plain": {
   "power": "PWR",
   "theme": "THM"
  },
  "sections": {
   "volume": "OUTPUT",
   "microphone": "INPUT",
   "battery": "PROFILE"
  },
  "deviceTags": {
   "active": "ACT",
   "ready": "RDY"
  },
  "windowTags": {
   "active": "ACT",
   "minimized": "MIN",
   "maximized": "MAX",
   "fullscreen": "FUL"
  },
  "words": {
   "muted": "MUTE",
   "off": "OFF",
   "unavailable": "N/A",
   "error": "ERR",
   "notifications": "MSG",
   "urgent": "!",
   "storage": "USB",
   "encrypted": "ENC",
   "dnd": "DND",
   "on": "ON",
   "wired": "ETH",
   "percent": "%"
  },
  "strip": {
   "clock": [
    "01",
    "CLK"
   ],
   "workspaces": [
    "02",
    "WRK"
   ],
   "windows": [
    "03",
    "WIN"
   ],
   "storage": [
    "04",
    "STO"
   ],
   "tray": [
    "05",
    "TRY"
   ],
   "notifications": [
    "06",
    "NTF"
   ],
   "polkit": [
    "09",
    "PLK"
   ],
   "config": [
    "10",
    "CFG"
   ],
   "system": [
    "14",
    "SYS"
   ],
   "battery": [
    "07",
    "BAT"
   ],
   "volume": [
    "07",
    "VOL"
   ],
   "microphone": [
    "07",
    "MIC"
   ],
   "brightness": [
    "07",
    "BRI"
   ],
   "network": [
    "07",
    "NET"
   ],
   "bluetooth": [
    "07",
    "BLU"
   ]
  }
 },
 "icon": {
  "viewBox": 16,
  "stroke": 1.6,
  "strokeHeavy": 1.8,
  "battery": "M3 4.5h8.5a1 1 0 011 1v5a1 1 0 01-1 1H3a1 1 0 01-1-1v-5a1 1 0 011-1zM13 6.5v3",
  "batteryFill": "M3.5 6h6.5v4H3.5z",
  "volume": "M2 6h3l4-3v10l-4-3H2zM11.5 5.5a3.5 3.5 0 010 5",
  "volumeMuted": "M2 6h3l4-3v10l-4-3H2zM11 6l4 4M15 6l-4 4",
  "microphone": "M8 2a2 2 0 012 2v3a2 2 0 01-4 0V4a2 2 0 012-2zM4 8a4 4 0 008 0M8 12v2",
  "microphoneMuted": "M8 2a2 2 0 012 2v3a2 2 0 01-4 0V4a2 2 0 012-2zM4 8a4 4 0 008 0M8 12v2M2 2l12 12",
  "brightness": "M5 8a3 3 0 106 0a3 3 0 10-6 0M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4",
  "network": "M8 2.4L2.4 13h11.2zM3.8 6.8h8.4",
  "networkWired": "M8 13.6L2.4 3h11.2zM3.8 9.2h8.4",
  "bluetooth": "M4.8 4.8l6.4 6.4L8 13.8V2.2l3.2 2.6-6.4 6.4",
  "power": "M8 2.4v5M4.5 4.6a5.2 5.2 0 107 0",
  "themeLight": "M5 8a3 3 0 106 0a3 3 0 10-6 0M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4",
  "themeDark": "M13.2 8.4A5.2 5.2 0 017.6 2.8a5.2 5.2 0 105.6 5.6z",
  "notifications": "M4 11V7a4 4 0 018 0v4l1.5 1.5H2.5L4 11zM6.5 13.5a1.5 1.5 0 003 0",
  "storage": "M5 5h6a1 1 0 011 1v7a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM6 5V2h4v3",
  "encrypted": "M4 7h8a1 1 0 011 1v5a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1zM5 7V5a3 3 0 016 0v2",
  "taskbar": "M2 3h12v10H2zM2 6h12",
  "layout": "M2 3h12v10H2zM8 3v10M8 8h6",
  "layoutDwindle": "M2 3h12v10H2zM8 3v10M8 8h6M11 8v5M11 10.5h3",
  "layoutScroll": "M5 3h6v10H5zM1.5 5H3v6H1.5M14.5 5H13v6h1.5",
  "wallpaper": "M2 3h12v10H2zM2 11.5l3.5-3.5 3 3 2-2 3.5 3.5M10 5h2v2h-2z",
  "polkit": "M8 1.8l5 2v4c0 3-2.2 5.2-5 6.4c-2.8-1.2-5-3.4-5-6.4v-4z",
  "config": "M8 5.5a2.5 2.5 0 110 5a2.5 2.5 0 110-5zM8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2",
  "close": "M4 4l8 8M12 4l-8 8",
  "networkOff": "M8 2.4L2.4 13h11.2zM2.5 2.5l11 11",
  "bluetoothOff": "M4.8 4.8l6.4 6.4L8 13.8V2.2l3.2 2.6-6.4 6.4M2.5 2.5l11 11"
 },
 "pattern": {
  "none": {
   "kind": "none"
  },
  "dots": {
   "kind": "dots",
   "period": 6,
   "radius": 1.1,
   "alpha": 0.35
  },
  "stripes": {
   "kind": "stripes",
   "angle": 45,
   "period": 8,
   "width": 2,
   "alpha": 0.25
  },
  "stripesReverse": {
   "kind": "stripes",
   "angle": -45,
   "period": 8,
   "width": 2,
   "alpha": 0.25
  },
  "horizontal": {
   "kind": "stripes",
   "angle": 0,
   "period": 4,
   "width": 1,
   "alpha": 0.25
  },
  "checker": {
   "kind": "checker",
   "cell": 3,
   "alpha": 0.25
  },
  "dashed": {
   "kind": "dashed",
   "dash": 3,
   "gap": 2,
   "width": 1,
   "alpha": 0.7
  },
  "corners": {
   "kind": "corners",
   "length": 6,
   "width": 1.5,
   "inset": 4,
   "alpha": 0.8
  },
  "plusCorners": {
   "kind": "plusCorners",
   "size": 7,
   "width": 1,
   "inset": 4,
   "alpha": 0.7
  }
 },
 "decor": {
  "platePattern": "none",
  "clockPattern": "none",
  "workspacePattern": "none",
  "dockPattern": "none",
  "decorTilePattern": "none",
  "decorText": "",
  "greeterBackdropPattern": "none",
  "indicator": {
   "charging": "dots",
   "notice": "none",
   "warning": "none",
   "critical": "none",
   "error": "none",
   "muted": "none",
   "encrypted": "none",
   "urgent": "none",
   "emptySlot": "none",
   "unavailable": "none"
  }
 }
};
