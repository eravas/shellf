#!/bin/sh
# Manual (Stage 10d): the live shell's memory over a long uptime, read-only. Every 10 minutes
# it reads shellf.service's main process (systemctl --user show, read-only) and appends one
# CSV line: time, uptime of the process, PSS, RSS, RssAnon, USS (kB), and the count of
# processes mapping libQt6Quick (PSS shares library pages among them). It never signals,
# restarts or reconfigures anything.
#   tests/live/uptime-sample.sh <hours> [out.csv] [interval-seconds]
#   e.g. nohup tests/live/uptime-sample.sh 6 ~/shellf-uptime.csv &
# Default output: ./shellf-uptime-<date>.csv; default interval 600 s. A restart of the unit
# (a new PID) is noted in the `pid` column, so it shows in the data.
# Exit: 0 done, 2 bad arguments or no live shell at the start.
hours=${1:-}
case $hours in ''|*[!0-9.]*) echo "usage: $0 <hours> [out.csv] [interval-seconds]" >&2; exit 2 ;; esac
out=${2:-./shellf-uptime-$(date +%Y%m%d-%H%M).csv}
every=${3:-600}
end=$(awk -v h="$hours" -v n="$(date +%s)" 'BEGIN { printf "%d", n + h * 3600 }')

pidof_live() { systemctl --user show -p MainPID --value shellf.service 2>/dev/null; }
kb() { awk -v k="$2" '$1 == k":" { print $2; exit }' "$1" 2>/dev/null; }
pid=$(pidof_live)
[ -n "$pid" ] && [ "$pid" != 0 ] || { echo "shellf.service has no main process (is the live shell running?)" >&2; exit 2; }

[ -f "$out" ] || echo "time,pid,uptime_s,pss_kb,rss_kb,rss_anon_kb,uss_kb,qt_sharers" > "$out"
ticks=$(getconf CLK_TCK)
while :; do
    pid=$(pidof_live)
    now=$(date -Iseconds)
    if [ -n "$pid" ] && [ "$pid" != 0 ] && [ -r "/proc/$pid/smaps_rollup" ]; then
        start=$(awk '{ print $22 }' "/proc/$pid/stat")
        up=$(awk -v s="$start" -v t="$ticks" '{ printf "%d", $1 - s / t }' /proc/uptime)
        pss=$(kb "/proc/$pid/smaps_rollup" Pss)
        uss=$(( $(kb "/proc/$pid/smaps_rollup" Private_Clean) + $(kb "/proc/$pid/smaps_rollup" Private_Dirty) ))
        rss=$(kb "/proc/$pid/status" VmRSS)
        anon=$(kb "/proc/$pid/status" RssAnon)
        sharers=$(grep -l libQt6Quick.so /proc/[0-9]*/maps 2>/dev/null | wc -l)
        echo "$now,$pid,$up,$pss,$rss,$anon,$uss,$sharers" >> "$out"
    else
        echo "$now,,,,,,," >> "$out"   # not running at this moment
    fi
    [ "$(date +%s)" -lt "$end" ] || break
    sleep "$every"
done
echo "wrote $out"
