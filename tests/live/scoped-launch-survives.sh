#!/bin/sh
# Live check (touches the user manager, so not part of static.sh or the headless run):
# a program started through model/lib/scoped-launch.sh survives a restart of the unit that
# started it, while a plain background child of that unit does not.
#   tests/live/scoped-launch-survives.sh      Exit 0 = pass, 1 = fail, 2 = setup error.
# Everything it creates is its own and is removed at the end: a throwaway transient service
# shellf-launch-test-<pid> (standing in for shellf.service), the app's scope
# app-shellf-survivor-<pid>.scope, and two sleeps.
set -u
REPO=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d "${XDG_RUNTIME_DIR:-/tmp}/shellf-scope-test.XXXXXX") || exit 2
HOST=shellf-launch-test-$$
APP=app-shellf-survivor-$$
fail=0
ok() { printf 'ok   %s\n' "$1"; }
bad() { printf 'FAIL %s\n' "$1"; fail=1; }
cleanup() {
    systemctl --user stop "$HOST.service" "$APP.scope" >/dev/null 2>&1
    rm -rf "$T"
}
trap cleanup EXIT

# The host starts the app (once: a marker file) and a plain child, then waits, as shellf would.
systemd-run --user --unit="$HOST" --collect --quiet -- sh -c '
    if [ ! -e "$1/started" ]; then
        touch "$1/started"
        sh "$2/model/lib/scoped-launch.sh" "$3" - sleep 3011 2> "$1/launch.err"; echo $? > "$1/launch.rc"
        sleep 3012 & echo $! > "$1/child.pid"
    fi
    exec sleep 3600' sh "$T" "$REPO" "$APP" || { echo "setup: systemd-run failed"; exit 2; }
i=0; while [ ! -s "$T/child.pid" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
[ "$(cat "$T/launch.rc" 2>/dev/null)" = 0 ] || { echo "setup: scoped launch failed: $(cat "$T/launch.err" 2>/dev/null)"; exit 2; }
app=$(pgrep -f -x 'sleep 3011'); child=$(cat "$T/child.pid")
grep -q "/app.slice/$APP.scope\$" "/proc/$app/cgroup" && ok "app is in app.slice/$APP.scope" || bad "app cgroup: $(cat /proc/$app/cgroup)"
grep -q "/$HOST.service\$" "/proc/$child/cgroup" && ok "plain child is in $HOST.service" || bad "child cgroup: $(cat /proc/$child/cgroup)"

systemctl --user restart "$HOST.service" || bad "systemctl --user restart $HOST.service failed"
sleep 1
kill -0 "$app" 2>/dev/null && ok "after the restart the app still runs (pid $app)" || bad "the app died with the restart"
kill -0 "$child" 2>/dev/null && bad "the plain child survived (the control should die)" || ok "the plain child died with the restart (the control)"

[ $fail = 0 ] && echo "scoped-launch-survives: pass" || echo "scoped-launch-survives: FAIL"
exit $fail
