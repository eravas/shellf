#!/bin/sh
# Tests scripts/promote and scripts/rollback against a throwaway repo, never the real one.
#   tests/scripts/promote-rollback.sh      Exit 0 = pass, 1 = a check failed, 2 = setup error.
# How: copy the two scripts (as they are in this working tree) into a fresh repo under a
# temp dir, point SHELLF_LIVE at a worktree there, and set TMPDIR so promote's test
# worktrees land inside the temp dir too. Each commit carries stub tests/static.sh and
# tests/headless/run.sh whose result is set by marker files committed next to them
# (FAIL_STATIC, FAIL_HEADLESS, MOVE_LIVE), so a "failing commit" is just a commit.
set -u
SRC=$(cd "$(dirname "$0")/../.." && pwd)
T=$(mktemp -d "${TMPDIR:-/tmp}/shellf-scripts-test.XXXXXX") || exit 2
trap 'rm -rf "$T"' EXIT
# Isolate git from the owner's config (signing, hooks, default branch).
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@invalid
export TMPDIR="$T/tmp"; mkdir -p "$TMPDIR"
# The scripts restart shellf.service after moving live. Here that must never reach the real
# user manager (it would restart the owner's live shell): a recording stub, named through
# SHELLF_SYSTEMCTL and also first on PATH. `is-active` is true while $T/unit-active exists;
# `restart` fails while $T/restart-fails exists.
mkdir -p "$T/bin"
cat > "$T/bin/systemctl" <<EOF
#!/bin/sh
echo "\$*" >> "$T/systemctl.log"
case "\$2" in
    is-active) [ -f "$T/unit-active" ] ;;
    restart) [ ! -f "$T/restart-fails" ] ;;
    *) exit 1 ;;
esac
EOF
chmod +x "$T/bin/systemctl"
export PATH="$T/bin:$PATH" SHELLF_SYSTEMCTL="$T/bin/systemctl" SHELLF_UNIT=test-shellf.service
# The lock marker the scripts check (Stage 8): a sandbox dir, never the real runtime dir, so
# the owner's actual lock state can't change the result.
export SHELLF_RUNTIME_DIR="$T/run"; mkdir -p "$SHELLF_RUNTIME_DIR"
: > "$T/systemctl.log"
restarts() { grep -c '^--user restart test-shellf.service$' "$T/systemctl.log"; }
: > "$T/unit-active"

fail=0; n=0
ok()  { n=$((n + 1)); printf 'ok   %s\n' "$1"; }
bad() { n=$((n + 1)); fail=1; printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; }
# expect <name> <exit code> <output pattern> -- <command...>
expect() {
    name=$1 want=$2 pat=$3; shift 4
    out=$("$@" 2>&1); got=$?
    if [ "$got" = "$want" ] && printf '%s' "$out" | grep -qE "$pat"; then ok "$name"
    else bad "$name" "exit $got (want $want), output: $(printf '%s' "$out" | tr '\n' ' ')"; fi
}
check() { if eval "$2"; then ok "$1"; else bad "$1" "condition: $2"; fi; }

# make_repo <dir> <bootstrap has shell.qml: 0|1>
make_repo() {
    git init -q -b main "$1" || exit 2
    mkdir -p "$1/scripts" "$1/tests/headless"
    cp "$SRC/scripts/promote" "$SRC/scripts/rollback" "$1/scripts/"
    cp "$SRC/.gitignore" "$1/"
    cat > "$1/tests/static.sh" <<'EOF'
#!/bin/sh
cd "$(dirname "$0")/.." || exit 2
# Simulate someone moving live while the tests run.
[ -f MOVE_LIVE ] && git -C "$SHELLF_LIVE" commit -q --allow-empty -m "moved by hand"
[ ! -f FAIL_STATIC ]
EOF
    cat > "$1/tests/headless/run.sh" <<'EOF'
#!/bin/sh
cd "$(dirname "$0")/../.." || exit 2
mkdir -p "$1" && echo artifact > "$1/results.json"
[ ! -f FAIL_HEADLESS ]
EOF
    chmod +x "$1/tests/static.sh" "$1/tests/headless/run.sh"
    [ "$2" = 1 ] && echo v0 > "$1/shell.qml"
    git -C "$1" add -A && git -C "$1" commit -q -m bootstrap || exit 2
}
# commit <repo> <message> <shell content> [marker...]: markers listed are present, others removed.
commit() {
    r=$1 m=$2 v=$3; shift 3
    rm -f "$r/FAIL_STATIC" "$r/FAIL_HEADLESS" "$r/MOVE_LIVE"
    for f in "$@"; do : > "$r/$f"; done
    echo "$v" > "$r/shell.qml"
    git -C "$r" add -A && git -C "$r" commit -q -m "$m" || exit 2
    git -C "$r" rev-parse HEAD
}
pushes() { grep -c '^promote ' "$1/.promote.log" 2>/dev/null || echo 0; }
nworktrees() { git -C "$1" worktree list | wc -l; }

# ---------------------------------------------------------------- repo 1
R=$T/repo L=$T/live
make_repo "$R" 0
B=$(git -C "$R" rev-parse HEAD)
export SHELLF_LIVE="$L"
# The scripts are called by absolute path while the cwd is elsewhere (not $R): that is how a
# relative --git-common-dir once made every call fail with "different repository".
cd "$T" || exit 2

expect "promote: no live branch -> 3"          3 "no 'live' branch" -- "$R/scripts/promote"
git -C "$R" worktree add -q -b live "$L" "$B" || exit 2
expect "promote: missing worktree -> 3"        3 "not a worktree on branch 'live'" -- env SHELLF_LIVE="$T/nowhere" "$R/scripts/promote"
expect "rollback: missing worktree -> 3"       3 "not a worktree on branch 'live'" -- env SHELLF_LIVE="$T/nowhere" "$R/scripts/rollback"
expect "rollback: no log yet -> 2"             2 "no promotion log" -- "$R/scripts/rollback"

C1=$(commit "$R" c1 v1)
expect "promote: fast-forward -> 0"            0 "promote: live .* -> " -- "$R/scripts/promote"
check  "promote: live is at main"              '[ "$(git -C "$L" rev-parse HEAD)" = "$C1" ]'
check  "promote: worktree files updated"       '[ "$(cat "$L/shell.qml")" = v1 ]'
check  "promote: one log line"                 '[ "$(pushes "$L")" = 1 ]'
check  "promote: test worktree removed"        '[ "$(nworktrees "$R")" = 2 ] && [ -z "$(ls "$TMPDIR")" ]'
check  "promote: running unit restarted once"   '[ "$(restarts)" = 1 ]'
expect "promote: already current -> 0"         0 "already at main" -- "$R/scripts/promote"
check  "promote: no log line when current"     '[ "$(pushes "$L")" = 1 ]'
check  "promote: no restart when current"      '[ "$(restarts)" = 1 ]'

C2=$(commit "$R" c2-static-fails v2 FAIL_STATIC)
expect "promote: failing static checks -> 1"   1 "static checks failed" -- "$R/scripts/promote"
check  "promote: live unchanged after fail"    '[ "$(git -C "$L" rev-parse HEAD)" = "$C1" ] && [ "$(pushes "$L")" = 1 ]'
check  "promote: no artifacts kept (static)"   '[ -z "$(ls "$TMPDIR")" ]'

C3=$(commit "$R" c3-headless-fails v3 FAIL_HEADLESS)
expect "promote: failing headless suite -> 1"  1 "headless suite failed" -- "$R/scripts/promote"
check  "promote: live unchanged after fail"    '[ "$(git -C "$L" rev-parse HEAD)" = "$C1" ] && [ "$(pushes "$L")" = 1 ]'
check  "promote: headless artifacts kept"      '[ -f "$(ls -d "$TMPDIR"/shellf-promote.*)/headless/results.json" ]'
check  "promote: test worktree removed"        '[ "$(nworktrees "$R")" = 2 ]'
check  "promote: no restart after failed tests" '[ "$(restarts)" = 1 ]'
rm -rf "$TMPDIR"/shellf-promote.*

C4=$(commit "$R" c4-moves-live v4 MOVE_LIVE)
expect "promote: live moved during tests -> 2" 2 "live moved while testing" -- "$R/scripts/promote"
check  "promote: no log line when moved"       '[ "$(pushes "$L")" = 1 ]'
expect "rollback: live moved by hand -> 2"     2 "moved live by hand" -- "$R/scripts/rollback"
check  "rollback: left the moved live alone"   '[ "$(git -C "$L" rev-parse HEAD^)" = "$C1" ]'
git -C "$L" reset -q --hard "$C1"

C5=$(commit "$R" c5 v5)
rm -f "$T/unit-active"
expect "promote: unit stopped -> 0, says so"   0 "not running; nothing restarted" -- "$R/scripts/promote"
check  "promote: live at c5, two log lines"    '[ "$(git -C "$L" rev-parse HEAD)" = "$C5" ] && [ "$(pushes "$L")" = 2 ]'
check  "promote: a stopped unit isn't started"  '[ "$(restarts)" = 1 ]'
: > "$T/unit-active"

echo dirty > "$L/shell.qml"
C6=$(commit "$R" c6 v6)
expect "promote: dirty live worktree -> 2"     2 "local changes" -- "$R/scripts/promote"
expect "rollback: dirty live worktree -> 2"    2 "local changes" -- "$R/scripts/rollback"
check  "dirty: change kept, live unmoved"      '[ "$(cat "$L/shell.qml")" = dirty ] && [ "$(git -C "$L" rev-parse HEAD)" = "$C5" ]'
git -C "$L" checkout -q -- shell.qml
: > "$L/untracked-scratch"   # untracked files (the log among them) must not count as dirty

# Non-fast-forward: live gets a commit that main doesn't have.
echo hotfix > "$L/hotfix" && git -C "$L" add hotfix && git -C "$L" commit -q -m hotfix
expect "promote: not a fast-forward -> 2"      2 "not a fast-forward" -- "$R/scripts/promote"
check  "promote: diverged live unmoved"        '[ -f "$L/hotfix" ] && [ "$(pushes "$L")" = 2 ]'
git -C "$L" reset -q --hard "$C5"

expect "promote: untracked file in live -> 0"  0 "promote: live" -- "$R/scripts/promote"
check  "stack: three pushes, live at c6"       '[ "$(pushes "$L")" = 3 ] && [ "$(git -C "$L" rev-parse HEAD)" = "$C6" ]'

# Locked session (the live shell's marker): both refuse, nothing moves or restarts.
: > "$SHELLF_RUNTIME_DIR/locked"
r0=$(restarts)
expect "promote: session locked -> 2"          2 "the session is locked" -- "$R/scripts/promote"
expect "rollback: session locked -> 2"         2 "the session is locked" -- "$R/scripts/rollback"
check  "locked: live unmoved, no restart"      '[ "$(git -C "$L" rev-parse HEAD)" = "$C6" ] && [ "$(pushes "$L")" = 3 ] && [ "$(restarts)" = "$r0" ]'
rm -f "$SHELLF_RUNTIME_DIR/locked"

# Rollback walks the stack: c6 -> c5 -> c1, then refuses to go past the first promotion
# (to the bootstrap commit, which has no shell.qml).
r0=$(restarts)
expect "rollback: 1st -> 0 (to c5)"            0 "rollback: restarted test-shellf.service" -- "$R/scripts/rollback"
check  "rollback: live at c5, files too"       '[ "$(git -C "$L" rev-parse HEAD)" = "$C5" ] && [ "$(cat "$L/shell.qml")" = v5 ]'
check  "rollback: running unit restarted"      '[ "$(restarts)" = $((r0 + 1)) ]'
expect "rollback: 2nd -> 0 (to c1)"            0 "rollback: live" -- "$R/scripts/rollback"
check  "rollback: live at c1"                  '[ "$(git -C "$L" rev-parse HEAD)" = "$C1" ] && [ "$(cat "$L/shell.qml")" = v1 ]'
expect "rollback: past first promotion -> 2"   2 "no shell.qml" -- "$R/scripts/rollback"
check  "rollback: refused, live stays at c1"   '[ "$(git -C "$L" rev-parse HEAD)" = "$C1" ]'
check  "rollback: log has 2 rollback lines"    '[ "$(grep -c "^rollback " "$L/.promote.log")" = 2 ]'

# Promote after rollbacks pushes again; a rollback then returns to c1.
expect "promote: after rollbacks -> 0"         0 "promote: live" -- "$R/scripts/promote"
check  "promote: live at c6 again"             '[ "$(git -C "$L" rev-parse HEAD)" = "$C6" ]'
expect "rollback: after re-promote -> 0"       0 "rollback: live" -- "$R/scripts/rollback"
check  "rollback: back at c1"                  '[ "$(git -C "$L" rev-parse HEAD)" = "$C1" ]'

# A failing restart: live has moved (and is logged), but the exit says the shell didn't follow.
: > "$T/restart-fails"
expect "promote: restart fails -> 4"           4 "restarting test-shellf.service failed" -- "$R/scripts/promote"
check  "promote: moved and logged anyway"      '[ "$(git -C "$L" rev-parse HEAD)" = "$C6" ] && [ "$(grep -c "^promote " "$L/.promote.log")" -ge 5 ]'
expect "rollback: restart fails -> 4"          4 "restarting test-shellf.service failed" -- "$R/scripts/rollback"
rm -f "$T/restart-fails"
check  "only the stub was ever called"         '[ -s "$T/systemctl.log" ] && ! grep -qv "test-shellf.service" "$T/systemctl.log"'

# ---------------------------------------------------------------- repo 2
# Bootstrap that does have shell.qml: the stack can be emptied completely.
R2=$T/repo2 L2=$T/live2
make_repo "$R2" 1
git -C "$R2" worktree add -q -b live "$L2" main || exit 2
commit "$R2" c1 v1 >/dev/null
expect "repo2: promote -> 0"                   0 "promote: live" -- env SHELLF_LIVE="$L2" "$R2/scripts/promote"
expect "repo2: rollback to bootstrap -> 0"     0 "rollback: live" -- env SHELLF_LIVE="$L2" "$R2/scripts/rollback"
expect "repo2: stack empty -> 2"               2 "already been rolled back" -- env SHELLF_LIVE="$L2" "$R2/scripts/rollback"
expect "repo2: other repo's worktree -> 3"     3 "different repository" -- env SHELLF_LIVE="$L2" "$R/scripts/promote"

printf '%s checks, %s\n' "$n" "$([ $fail = 0 ] && echo pass || echo FAIL)"
exit $fail
