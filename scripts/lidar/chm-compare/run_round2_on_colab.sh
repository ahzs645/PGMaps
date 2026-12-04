#!/usr/bin/env bash
# Round 2 of the CHM comparison on a Colab VM (round2_job.py). Two lanes:
#
#   scripts/lidar/chm-compare/run_round2_on_colab.sh chm    ""  accuracy lidr,lasr,pdal,whitebox &
#   scripts/lidar/chm-compare/run_round2_on_colab.sh chm-gpu T4 timing   lidr,lasr,pdal,whitebox,gpu &
#
# The accuracy lane's speed does not matter, so it may share nothing with the timing lane but its
# inputs; the timing lane runs one library at a time. Only the results reach this machine.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
session="$1" gpu="$2" lane="$3" engines="$4"
results="${RESULTS:-$here/results}/round2"
mkdir -p "$results"
log="$results/$lane.log"

if ! colab sessions | grep -q "^\[$session\]"; then
  if [ -n "$gpu" ]; then colab new -s "$session" --gpu "$gpu"; else colab new -s "$session"; fi
fi
tmp="$(mktemp -d)"
echo 'import os; os.makedirs("/content/r2", exist_ok=True)' >"$tmp/mk.py"
colab exec -s "$session" -f "$tmp/mk.py" </dev/null
for f in round2_job.py round2_lidr.R select_windows.py fixture.py p2r_matched.py engine_common.py engines_job.py \
  canopy_lidr.R canopy_lasr.R canopy_pdal.py canopy_whitebox.py canopy_gpu.py \
  chm_lidr.R engine_lasr.R engine_pdal.py engine_whitebox.py engine_gpu.py sites.json; do
  colab upload -s "$session" "$here/$f" "/content/r2/$f" >/dev/null
done
cat >"$tmp/start.py" <<PY
import os, subprocess
for f in ("$lane.done", "$lane.failed", "$lane.seen", "$lane.log"):
    if os.path.exists(f"/content/r2/{f}"):
        os.remove(f"/content/r2/{f}")
subprocess.Popen("cd /content/r2 && nohup /usr/bin/python3 -u round2_job.py $lane $engines > $lane.log 2>&1 && touch $lane.done || touch $lane.failed",
                 shell=True, start_new_session=True)
print("started round 2 $lane on $session")
PY
cat >"$tmp/poll.py" <<PY
import os
p = "/content/r2/$lane"
log = open(p + ".log").read() if os.path.exists(p + ".log") else ""
seen = int(open(p + ".seen").read() or 0) if os.path.exists(p + ".seen") else 0
print(log[seen:], end="")
open(p + ".seen", "w").write(str(len(log)))
print("\nJOB DONE" if os.path.exists(p + ".done") else "\nJOB FAILED" if os.path.exists(p + ".failed") else "")
PY
cat >"$tmp/running.py" <<PY
import subprocess
r = subprocess.run(["pgrep", "-f", "round2_job.py $lane"], capture_output=True)
print("RUNNING" if r.returncode == 0 else "IDLE")
PY
if colab exec -s "$session" -f "$tmp/running.py" </dev/null | grep -q RUNNING; then
  echo "following round 2 $lane already running on $session"
else
  colab exec -s "$session" -f "$tmp/start.py" </dev/null
fi
while :; do
  sleep 60
  out="$(colab exec -s "$session" --timeout 120 -f "$tmp/poll.py" </dev/null || true)"
  printf '%s\n' "$out" | { grep -v '^JOB ' || true; } >>"$log"
  case "$out" in *"JOB DONE"*) break ;; *"JOB FAILED"*) echo "$session: round 2 $lane failed" >&2; break ;; esac
done
colab download -s "$session" "/content/r2/$lane.tar.gz" "$results/$lane.tar.gz"
mkdir -p "$results/$lane" && tar -xzf "$results/$lane.tar.gz" -C "$results/$lane"
[ "${KEEP_SESSION:-0}" = 1 ] || colab stop -s "$session"
