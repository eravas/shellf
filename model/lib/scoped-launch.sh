#!/bin/sh
# Launch a program in its own transient systemd scope (app.slice), not in the shell's cgroup.
#   scoped-launch.sh <unit> <workdir|-> <program> [args...]
# shellf runs as shellf.service, and a plain detached launch stays in that unit's cgroup:
# `systemctl --user restart shellf` (promote does it) would kill every app launched that way
# (KillMode defaults to control-group). `systemd-run --scope` moves the process into
# <unit>.scope under app.slice first, then execs the program there.
#
# Returns once that has happened (0), or with systemd-run's error and exit code. Never
# falls back to launching in our own cgroup. Bounded here (2 s for the scope to appear; the
# process is killed if it doesn't) and again by the caller (Command's deadline).
# The program's stdout/stderr go to /dev/null (as Quickshell.execDetached did); only
# messages before the program starts are reported.
unit=$1; wd=$2; shift 2
command -v systemd-run >/dev/null 2>&1 || { echo "systemd-run: not installed (apps are launched only in their own scope)" >&2; exit 127; }
[ "$wd" = - ] || cd "$wd" 2>/dev/null || { echo "cannot enter the working directory $wd" >&2; exit 1; }
err=$(mktemp -p "${XDG_RUNTIME_DIR:-/tmp}" shellf-launch.XXXXXX) || exit 1
cleanup() { rm -f -- "${err:-}"; }
trap cleanup EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
trap 'exit 129' HUP
# Session variables shellf's own environment lacks (it started before the compositor imported
# them: possible on Hyprland) come from the user manager's environment, read now, once per
# launch and only when one is missing (Stage 10e). The same list as FORWARD in
# model/sessionenv.mjs (a node test keeps them equal). Bounded: busctl --timeout.
FORWARD="WAYLAND_DISPLAY DISPLAY XDG_CURRENT_DESKTOP XDG_SESSION_TYPE XDG_SESSION_DESKTOP"
need=
for v in $FORWARD; do
    case " ${SHELLF_SCOPED_ENV_SKIP:-} " in *" $v "*) continue ;; esac
    eval "[ -n \"\${$v:-}\" ]" || need="$need $v"
done
if [ -n "$need" ] && menv=$(busctl --user --timeout=1 get-property org.freedesktop.systemd1 /org/freedesktop/systemd1 \
        org.freedesktop.systemd1.Manager Environment 2>/dev/null); then
    for v in $need; do
        val=$(printf '%s' "$menv" | grep -o "\"$v=[^\"]*\"" | head -1 | sed "s/^\"$v=//; s/\"\$//")
        [ -n "$val" ] && export "$v=$val"
    done
fi
# The inner sh reports a missing program on the captured stderr, then execs the program
# with its output detached from that file.
systemd-run --user --scope --slice=app.slice --unit="$unit" --collect --quiet -- \
    sh -c 'command -v "$1" >/dev/null 2>&1 || { echo "$1: not found" >&2; exit 127; }; exec "$@" >/dev/null 2>&1' sh "$@" \
    </dev/null >/dev/null 2>"$err" &
pid=$!
i=0
while [ $i -lt 100 ]; do
    if ! kill -0 "$pid" 2>/dev/null; then
        wait "$pid"; rc=$?
        [ $rc = 0 ] || { tr '\n' ' ' < "$err" | sed 's/ *$//' >&2; echo >&2; [ -s "$err" ] || echo "$1 exited $rc right away" >&2; }
        rm -f "$err"; exit $rc        # 0: it ran and already exited (handed off), fine
    fi
    if awk -v s="/$unit.scope" 'length($0) >= length(s) && substr($0, length($0) - length(s) + 1) == s { ok = 1; exit } END { exit !ok }' "/proc/$pid/cgroup" 2>/dev/null; then
        rm -f "$err"; exit 0
    fi
    sleep 0.02; i=$((i + 1))
done
kill "$pid" 2>/dev/null
rm -f "$err"
echo "systemd-run did not start $unit.scope within 2 s (stopped it)" >&2
exit 1
