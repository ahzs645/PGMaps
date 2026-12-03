#!/usr/bin/env bash
# Run CHM engines on one Colab VM through the Colab CLI and bring back their results. Each lane gets
# its own VM of the same shape, so lanes run in parallel and each engine's speed is its own:
#
#   scripts/lidar/chm-compare/run_engines_on_colab.sh chm-pdal "" pdal &
#   scripts/lidar/chm-compare/run_engines_on_colab.sh chm-wbt  "" whitebox &
#   scripts/lidar/chm-compare/run_engines_on_colab.sh chm-gpu  T4 gpu lasr &
#
# Engines named together run one after the other on that VM. Nothing but the results reaches the
# machine running this script.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
session="$1" gpu="$2"
shift 2
engines="$*"
results="${RESULTS:-$here/results}/engines"
mkdir -p "$results"
log="$results/$session.log"

if ! colab sessions | grep -q "^\[$session\]"; then
  if [ -n "$gpu" ]; then colab new -s "$session" --gpu "$gpu"; else colab new -s "$session"; fi
fi
tmp="$(mktemp -d)"
echo 'import os; os.makedirs("/content/eng", exist_ok=True)' >"$tmp/mk.py"
colab exec -s "$session" -f "$tmp/mk.py" </dev/null
for f in engines_job.py engine_common.py engine_pdal.py engine_whitebox.py engine_gpu.py engine_lasr.R sites.json; do
  colab upload -s "$session" "$here/$f" "/content/eng/$f" >/dev/null
done

name="job-${engines// /-}"
cat >"$tmp/start.py" <<PY
import os, subprocess
for f in ("$name.done", "$name.failed", "$name.seen", "$name.log"):
    if os.path.exists(f"/content/eng/{f}"):
        os.remove(f"/content/eng/{f}")
subprocess.Popen("cd /content/eng && nohup python -u engines_job.py $engines > $name.log 2>&1 && touch $name.done || touch $name.failed",
                 shell=True, start_new_session=True)
print("started $engines on $session")
PY
cat >"$tmp/poll.py" <<PY
import os
p = "/content/eng/$name"
log = open(p + ".log").read() if os.path.exists(p + ".log") else ""
seen = int(open(p + ".seen").read() or 0) if os.path.exists(p + ".seen") else 0
print(log[seen:], end="")
open(p + ".seen", "w").write(str(len(log)))
print("\nJOB DONE" if os.path.exists(p + ".done") else "\nJOB FAILED" if os.path.exists(p + ".failed") else "")
PY
cat >"$tmp/running.py" <<PY
import subprocess
r = subprocess.run(["pgrep", "-f", "engines_job.py $engines"], capture_output=True)
print("RUNNING" if r.returncode == 0 else "IDLE")
PY
if colab exec -s "$session" -f "$tmp/running.py" </dev/null | grep -q RUNNING; then
  echo "following $engines already running on $session"
else
  colab exec -s "$session" -f "$tmp/start.py" </dev/null
fi
while :; do
  sleep 60
  out="$(colab exec -s "$session" --timeout 120 -f "$tmp/poll.py" </dev/null || true)"
  printf '%s\n' "$out" | { grep -v '^JOB ' || true; } >>"$log"
  case "$out" in *"JOB DONE"*) break ;; *"JOB FAILED"*) echo "$session: job failed" >&2; break ;; esac
done

ids="$(python3 -c 'import json,sys; print(" ".join(s["id"] for s in json.load(open(sys.argv[1]))))' "$here/sites.json")"
for engine in $engines; do
  for id in $ids; do
    # a failed run's archive is brought back too, under its own name, for diagnosis
    for tag in "" ".failed"; do
      if colab download -s "$session" "/content/eng/out/${engine}_$id$tag.tar.gz" "$results/${engine}_$id$tag.tar.gz" >/dev/null 2>&1; then
        mkdir -p "$results/${engine}_$id$tag" && tar -xzf "$results/${engine}_$id$tag.tar.gz" -C "$results/${engine}_$id$tag"
      fi
    done
  done
done
[ "${KEEP_SESSION:-0}" = 1 ] || colab stop -s "$session"
