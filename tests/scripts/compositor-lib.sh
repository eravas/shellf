#!/bin/sh
# scripts/lib/compositor.sh (Stage 10e): the dev scripts' compositor choice, with stubbed
# hyprctl, mmsg and mango (no compositor is asked anything).
#   tests/scripts/compositor-lib.sh      Exit 0 = pass, 1 = a check failed, 2 = setup error.
set -u
SRC=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d "${TMPDIR:-/tmp}/shellf-complib.XXXXXX") || exit 2
trap 'rm -rf "$T"' EXIT
fail=0; n=0
is() { n=$((n + 1)); if [ "$2" = "$3" ]; then printf 'ok   %s\n' "$1"; else fail=1; printf 'FAIL %s: got "%s", want "%s"\n' "$1" "$2" "$3"; fi; }
mkdir -p "$T/bin" "$T/cfg/mango"
: > "$T/cfg/mango/config.conf"
# hyprctl answers while $T/hypr exists; mmsg while $T/mango exists; mango -p fails while $T/mango-bad exists.
printf '#!/bin/sh\n[ -f %s/hypr ] || exit 1\ncase "$*" in *configerrors*) cat %s/hypr ;; *layers*) echo "{\\"namespace\\": \\"shellf\\"}" ;; *) echo {} ;; esac\n' "$T" "$T" > "$T/bin/hyprctl"
printf '#!/bin/sh\n[ -f %s/mango ] || exit 1\ncase "$*" in *all-layers*) echo "layer shellf eDP-1" ;; *) echo 0.19 ;; esac\n' "$T" > "$T/bin/mmsg"
printf '#!/bin/sh\n[ -f %s/mango-bad ] && { echo "Unknown keyword: x"; exit 1; }; exit 0\n' "$T" > "$T/bin/mango"
chmod +x "$T/bin/"*
run() { env PATH="$T/bin:$PATH" XDG_CONFIG_HOME="$T/cfg" HYPRLAND_INSTANCE_SIGNATURE="${SIG-}" sh -c ". '$SRC/scripts/lib/compositor.sh'; $1"; }

SIG=abc; echo '[]' > "$T/hypr"
is "Hyprland answering, no dump → hyprland"            "$(run 'compositor_kind ""')" hyprland
is "Hyprland: no config errors → 0"                     "$(run 'compositor_config_errors hyprland; echo $?')" 0
echo '["line 3: bad"]' > "$T/hypr"
is "Hyprland: config errors → 1"                        "$(run 'compositor_config_errors hyprland >/dev/null; echo $?')" 1
is "Hyprland: the shellf layer → 0"                     "$(run 'compositor_has_layer hyprland shellf; echo $?')" 0
rm "$T/hypr"
is "Hyprland: hyprctl unreachable config → 2"           "$(run 'compositor_config_errors hyprland; echo $?')" 2
is "Hyprland: hyprctl unreachable layers → 2"           "$(run 'compositor_has_layer hyprland shellf; echo $?')" 2
is "a stale signature (socket silent), no mango → unknown" "$(run 'compositor_kind ""')" unknown
SIG=
: > "$T/mango"
is "MangoWC answering → mango"                          "$(run 'compositor_kind ""')" mango
is "dump says ext-workspace, mmsg answers → mango"      "$(run 'compositor_kind ext-workspace')" mango
is "MangoWC: config parses (-c … -p) → 0"               "$(run 'compositor_config_errors mango; echo $?')" 0
: > "$T/mango-bad"
is "MangoWC: config errors → 1"                         "$(run 'compositor_config_errors mango >/dev/null; echo $?')" 1
is "MangoWC: the shellf layer → 0"                      "$(run 'compositor_has_layer mango shellf; echo $?')" 0
is "MangoWC: shellf-bg does not falsely match shellf → 1" "$(run 'compositor_has_layer mango shellf-bg; echo $?')" 1
rm "$T/mango"
is "MangoWC: missing config → 2"                        "$(run 'rm -rf "$XDG_CONFIG_HOME/mango"; compositor_config_errors mango; echo $?')" 2
is "dump says ext-workspace, no mmsg answer → ext-workspace (Sway)" "$(run 'compositor_kind ext-workspace')" ext-workspace
is "dump says none (the dwl path) → none, nothing probed" "$(run 'compositor_kind none')"  none
is "none: config errors can't be told → 2"              "$(run 'compositor_config_errors none; echo $?')" 2
is "unknown: layers can't be told → 2"                  "$(run 'compositor_has_layer unknown shellf; echo $?')" 2
SIG=abc; : > "$T/hypr"
is "dump says hyprland → hyprland"                      "$(run 'compositor_kind hyprland')" hyprland
printf '%s checks, %s\n' "$n" "$([ $fail = 0 ] && echo pass || echo FAIL)"
exit $fail
