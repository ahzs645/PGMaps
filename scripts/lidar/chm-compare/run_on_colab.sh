#!/usr/bin/env bash
# Run the canopy height comparison on a Google Colab VM through the Colab CLI
# (https://github.com/googlecolab/google-colab-cli). Nothing is downloaded to the machine running this
# script except the results: the LidarBC point clouds go straight to the VM.
#
#   pip install google-colab-cli && colab sessions   # once: sign in (copy-paste code)
#   scripts/lidar/chm-compare/run_on_colab.sh [results_dir] [sites.json]
#   CHM_REFERENCE_ONLY=1 scripts/lidar/chm-compare/run_on_colab.sh results-maps
#     (only the 1 m reference CHM from the LiDAR, then every published map against it)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
results="${1:-$here/results}"
sites="${2:-$here/sites.json}"
session="${COLAB_SESSION:-chm}"
mkdir -p "$results"

colab sessions | grep -q "$session" || colab new -s "$session"
mk="$(mktemp)"
echo 'import os; os.makedirs("/content/chm", exist_ok=True)' >"$mk"
colab exec -s "$session" -f "$mk" </dev/null
for f in chm_lidr.R compare_chm.py remote_job.py; do
  colab upload -s "$session" "$here/$f" "/content/chm/$f"
done
colab upload -s "$session" "$sites" /content/chm/sites.json

# Start the job detached on the VM and follow its log: `colab exec` gives up after a silence, and
# apt or a pit-free pass can be quiet for minutes.
tmp="$(mktemp -d)"
cat >"$tmp/start.py" <<'PY'
import os, subprocess
for f in ("job.done", "job.failed", "job.seen", "job.log"):
    if os.path.exists(f"/content/chm/{f}"):
        os.remove(f"/content/chm/{f}")
subprocess.Popen("cd /content/chm && CHM_REFERENCE_ONLY=__REFERENCE_ONLY__ nohup python -u remote_job.py > job.log 2>&1 && touch job.done || touch job.failed",
                 shell=True, start_new_session=True)
print("started")
PY
sed -i "s/__REFERENCE_ONLY__/${CHM_REFERENCE_ONLY:-0}/" "$tmp/start.py"
cat >"$tmp/poll.py" <<'PY'
import os
log = open("/content/chm/job.log").read() if os.path.exists("/content/chm/job.log") else ""
seen = int(open("/content/chm/job.seen").read() or 0) if os.path.exists("/content/chm/job.seen") else 0
print(log[seen:], end="")
open("/content/chm/job.seen", "w").write(str(len(log)))
print("\nJOB DONE" if os.path.exists("/content/chm/job.done") else "\nJOB FAILED" if os.path.exists("/content/chm/job.failed") else "")
PY
cat >"$tmp/running.py" <<'PY'
import subprocess
print("RUNNING" if subprocess.run(["pgrep", "-f", "remote_job.py"], capture_output=True).returncode == 0 else "IDLE")
PY
# A job already running on the VM (this script was interrupted) is followed, never started twice.
if colab exec -s "$session" -f "$tmp/running.py" </dev/null | grep -q RUNNING; then
  echo "following the job already running on $session"
else
  colab exec -s "$session" -f "$tmp/start.py" </dev/null
fi
while :; do
  sleep 60
  out="$(colab exec -s "$session" --timeout 120 -f "$tmp/poll.py" </dev/null || true)"
  printf '%s\n' "$out" | { grep -v '^JOB ' || true; } | tee -a "$results/remote.log"
  case "$out" in *"JOB DONE"*) break ;; *"JOB FAILED"*) echo "job failed" >&2; break ;; esac
done

for id in $(python3 -c 'import json,sys; print(" ".join(s["id"] for s in json.load(open(sys.argv[1]))))' "$sites"); do
  if colab download -s "$session" "/content/chm/out/$id.tar.gz" "$results/$id.tar.gz"; then
    mkdir -p "$results/$id" && tar -xzf "$results/$id.tar.gz" -C "$results/$id"
  fi
done
[ "${KEEP_SESSION:-0}" = 1 ] || colab stop -s "$session"
