#!/usr/bin/env bash
# Runs run_ff3d.sh on plots under several settings of ff3d_patch.py's variables.
#   bash ff3d_sweep.sh OUTROOT "p4 p2" "name:TH:EDGE_SHARE[:debug[:SCALE]] ..."
set -uo pipefail
OUT=$1; PLOTS=$2; CONFIGS=$3
for c in $CONFIGS; do
  IFS=: read -r name th edge dbg scale <<<"$c"
  for p in $PLOTS; do
    d=$OUT/$name/$p; mkdir -p "$d"
    [ -s "$d/labels.npz" ] && { echo "skip $name $p"; continue; }
    env FF3D_SCORE_TH="$th" ${edge:+FF3D_EDGE_SHARE=$edge} ${scale:+FF3D_SCALE=$scale} ${dbg:+FF3D_DEBUG=$d/candidates.jsonl} \
      bash /content/tb/run_ff3d.sh /content/tb/data/plots/$p.laz "$d" > "$d/log.txt" 2>&1
    echo "done $name $p rc=$? $(grep -c . "$d/candidates.jsonl" 2>/dev/null) $(grep 'ff3d instances' "$d/log.txt")"
  done
done
echo SWEEP_DONE
