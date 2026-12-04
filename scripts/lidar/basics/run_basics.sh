#!/usr/bin/env bash
# Run the basics (bare earth, CHM, slope class) on a T4 GPU VM through the Colab CLI and bring back
# only the results (timings, the comparison with FAIB, one figure):
#
#   scripts/lidar/basics/run_basics.sh [session name]
#
# JOB=metrics_job.py runs the canopy metrics check instead (FAIB's 20 m bands, band by band).
#
# Point clouds and FAIB's files are downloaded on the VM, never to the machine running this script.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
engines="$here/../chm-compare"
session="${1:-lidar-basics}"
job="${JOB:-basics_job.py}"
results="${RESULTS:-$here/results}"
mkdir -p "$results"
log="$results/$session.log"

if ! colab sessions | grep -q "^\[$session\]"; then
  colab new -s "$session" --gpu T4
fi
tmp="$(mktemp -d)"
echo 'import os; os.makedirs("/content/basics", exist_ok=True)' >"$tmp/mk.py"
colab exec -s "$session" -f "$tmp/mk.py" </dev/null
for f in "$here"/*.py "$engines/engine_gpu.py" "$engines/engine_common.py"; do
  colab upload -s "$session" "$f" "/content/basics/$(basename "$f")" >/dev/null
done

cat >"$tmp/start.py" <<PY
import os, subprocess
for f in ("job.done", "job.failed", "job.seen", "job.log"):
    if os.path.exists(f"/content/basics/{f}"):
        os.remove(f"/content/basics/{f}")
subprocess.Popen("cd /content/basics && nohup python -u $job > job.log 2>&1 && touch job.done || touch job.failed",
                 shell=True, start_new_session=True)
print("started")
PY
cat >"$tmp/poll.py" <<'PY'
import os
p = "/content/basics/job"
log = open(p + ".log").read() if os.path.exists(p + ".log") else ""
seen = int(open(p + ".seen").read() or 0) if os.path.exists(p + ".seen") else 0
print(log[seen:], end="")
open(p + ".seen", "w").write(str(len(log)))
print("\nJOB DONE" if os.path.exists(p + ".done") else "\nJOB FAILED" if os.path.exists(p + ".failed") else "")
PY
colab exec -s "$session" -f "$tmp/start.py" </dev/null
while :; do
  sleep 60
  out="$(colab exec -s "$session" --timeout 120 -f "$tmp/poll.py" </dev/null || true)"
  printf '%s\n' "$out" | { grep -v '^JOB ' || true; } >>"$log"
  case "$out" in *"JOB DONE"*) break ;; *"JOB FAILED"*) echo "$session: job failed" >&2; break ;; esac
done
if colab download -s "$session" /content/basics/out/results.tar.gz "$results/results.tar.gz" >/dev/null 2>&1; then
  tar -xzf "$results/results.tar.gz" -C "$results"
fi
[ "${KEEP_SESSION:-0}" = 1 ] || colab stop -s "$session"
