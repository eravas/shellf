# shellcheck shell=sh
# Which compositor this session runs, for the dev scripts (check-live). Sourced:
#   . "$REPO/scripts/lib/compositor.sh"
# The same table the shell uses (docs/architecture.md, "Compositor adapter"):
#   1. What the running shellf selected, if a dump says so (workspaces[].detail.compositor):
#      hyprland, ext-workspace or none (config `compositor: "none"`, the dwl path).
#   2. Otherwise its probe order: Hyprland only if its socket answers (an inherited
#      HYPRLAND_INSTANCE_SIGNATURE alone isn't enough), then ext-workspace compositors.
# ext-workspace is refined to "mango" when MangoWC's IPC (mmsg) answers: the scripts have
# a MangoWC path for a few checks; any other ext-workspace compositor (Sway) has none.
# Prints one of: hyprland | mango | ext-workspace | none | unknown. Every probe is bounded.
compositor_kind() {   # $1: the kind from shellf's dump, or "" if there is no dump
    _from_dump=${1:-}
    case $_from_dump in
        hyprland|none) echo "$_from_dump"; return ;;
    esac
    if [ "$_from_dump" != ext-workspace ] && [ -n "${HYPRLAND_INSTANCE_SIGNATURE:-}" ] &&
        timeout 3 hyprctl -j version >/dev/null 2>&1; then echo hyprland; return; fi
    if command -v mmsg >/dev/null 2>&1 && timeout 3 mmsg get version >/dev/null 2>&1; then echo mango; return; fi
    [ "$_from_dump" = ext-workspace ] && { echo ext-workspace; return; }
    echo unknown
}

# Config errors the running compositor reports, on stdout; exit 0 none, 1 some, 2 can't tell.
compositor_config_errors() {   # $1: kind
    case $1 in
        hyprland)
            _raw=$(timeout 5 hyprctl -j configerrors 2>/dev/null) || return 2
            _e=$(printf '%s' "$_raw" | tr -d ' \n\t')
            { [ "$_e" = '[]' ] || [ "$_e" = '[""]' ]; } && return 0
            echo "$_e"; return 1 ;;
        mango)
            # `-c FILE -p` parses the file and exits ("mango -p FILE" passes anything).
            command -v mango >/dev/null 2>&1 || return 2
            _f=${XDG_CONFIG_HOME:-$HOME/.config}/mango/config.conf
            [ -r "$_f" ] || return 2
            _e=$(env -u WAYLAND_DISPLAY -u DISPLAY timeout 10 mango -c "$_f" -p 2>&1)
            _rc=$?
            [ $_rc = 0 ] && return 0
            [ $_rc = 124 ] && return 2
            echo "$_e" | tail -5; return 1 ;;
        *) return 2 ;;
    esac
}

# Is a layer surface with this namespace mapped? exit 0 yes, 1 no, 2 can't tell.
compositor_has_layer() {   # $1: kind, $2: namespace
    case $1 in
        hyprland)
            _o=$(timeout 5 hyprctl -j layers 2>/dev/null) || return 2
            printf '%s' "$_o" | awk -v ns="$2" '
                { s = $0; pat = "\"namespace\":"
                  while ((i = index(s, pat)) > 0) {
                      s = substr(s, i + length(pat))
                      sub(/^[[:space:]]*"/, "", s)
                      if (index(s, ns "\"") == 1) { ok = 1; exit }
                  }
                }
                END { exit !ok }' ;;
        # Inference: mmsg's output format isn't verified here (no MangoWC session yet); the
        # namespace is looked for as an exact whitespace-delimited token in `get all-layers`.
        mango)
            _o=$(timeout 5 mmsg get all-layers 2>/dev/null) || return 2
            printf '%s\n' "$_o" | awk -v ns="$2" '{ for (i = 1; i <= NF; i++) if ($i == ns) { ok = 1; exit } } END { exit !ok }' ;;
        *) return 2 ;;
    esac
}
