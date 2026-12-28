#!/usr/bin/env bash
# Runs the tree methods on every field-plot crop from gt_prepare.py, fast methods on all plots first:
# the six CHM methods in Rust (rs_trees), lidR's Li 2012, then SCATR-ITS and SegmentAnyTreeV2 v3.
#   bash gt_run.sh GT_OUT [fast|scatr|satv2|all]
# Writes GT_OUT/results/<method>/<site>/ and GT_OUT/results/times.tsv; skips what is done.
set -uo pipefail
GT=$(cd "$1" && pwd); WHAT=${2:-all}; HERE=$(cd "$(dirname "$0")" && pwd); R=$GT/results; mkdir -p "$R"
T=$R/times.tsv; [ -s "$T" ] || printf 'method\tsite\twall_s\trc\n' > "$T"
command -v cargo >/dev/null || source "$HOME/.cargo/env"
(cd "$HERE/rs_trees" && cargo build --release -q) || { echo "rust build failed"; exit 1; }
RS=$HERE/rs_trees/target/release/rs_trees
run() {  # run METHOD SITE CMD...
  local m=$1 s=$2; shift 2; local d=$R/$m/$s
  [ -s "$d/inner.json" ] || [ -s "$d/labels.npz" ] && return 0
  mkdir -p "$d"; local t0 t1 rc; t0=$(date +%s.%N)
  "$@" > "$d/log.txt" 2>&1; rc=$?; t1=$(date +%s.%N)
  printf '%s\t%s\t%s\t%s\n' "$m" "$s" "$(echo "$t1 - $t0" | bc)" "$rc" >> "$T"
  [ $rc -eq 0 ] || echo "FAIL $m $s"
}
plots=("$GT"/plots/*.laz)
if [[ $WHAT == fast || $WHAT == all ]]; then
  for laz in "${plots[@]}"; do s=$(basename "$laz" .laz)
    for m in faib_lmf dalponte2016 silva2016 ft_small ft_ref ft_large; do run "rs_$m" "$s" "$RS" "$m" "$laz" "$R/rs_$m/$s"; done
    run lidr_li2012 "$s" Rscript "$HERE/lidr_one.R" li2012 "$laz" "$R/lidr_li2012/$s"
  done; echo "FAST_DONE"
fi
if [[ $WHAT == scatr || $WHAT == all ]]; then
  for laz in "${plots[@]}"; do s=$(basename "$laz" .laz); run scatr_als20 "$s" bash "$HERE/run_scatr.sh" "$laz" "$R/scatr_als20/$s"; done
  echo "SCATR_DONE"
fi
if [[ $WHAT == satv2 || $WHAT == all ]]; then
  for laz in "${plots[@]}"; do s=$(basename "$laz" .laz); run satv2_v3 "$s" bash "$HERE/run_satv2.sh" "$laz" "$R/satv2_v3/$s" v3; done
  echo "SATV2_DONE"
fi
