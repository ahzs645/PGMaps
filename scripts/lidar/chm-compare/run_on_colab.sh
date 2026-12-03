#!/usr/bin/env bash
# Run the canopy height comparison on a Google Colab VM through the Colab CLI
# (https://github.com/googlecolab/google-colab-cli). Nothing is downloaded to the machine running this
# script except the results: the LidarBC point clouds go straight to the VM.
#
#   pip install google-colab-cli && colab sessions   # once: sign in (copy-paste code)
#   scripts/lidar/chm-compare/run_on_colab.sh [results_dir] [sites.json]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
results="${1:-$here/results}"
sites="${2:-$here/sites.json}"
session="${COLAB_SESSION:-chm}"
mkdir -p "$results"

colab sessions | grep -q "$session" || colab new -s "$session"
colab ssh -s "$session" -- mkdir -p /content/chm </dev/null >/dev/null 2>&1 ||
  echo 'import os; os.makedirs("/content/chm", exist_ok=True)' | colab exec -s "$session"
for f in chm_lidr.R compare_chm.py remote_job.py; do
  colab upload -s "$session" "$here/$f" "/content/chm/$f"
done
colab upload -s "$session" "$sites" /content/chm/sites.json

colab exec -s "$session" -f "$here/remote_job.py" | tee "$results/remote.log"

for id in $(python3 -c 'import json,sys; print(" ".join(s["id"] for s in json.load(open(sys.argv[1]))))' "$sites"); do
  if colab download -s "$session" "/content/chm/out/$id.tar.gz" "$results/$id.tar.gz"; then
    mkdir -p "$results/$id" && tar -xzf "$results/$id.tar.gz" -C "$results/$id"
  fi
done
[ "${KEEP_SESSION:-0}" = 1 ] || colab stop -s "$session"
