#!/usr/bin/env bash
# Times the same CHM tree methods written in R (lidr_one.R), Python (py_trees.py) and Rust
# (rs_trees) on the same plots, one process per run, pinned to the same cores.
#   bash lang_bench.sh PLOTS_DIR OUT REPS
# Writes OUT/<lang>_<method>/<plot>/ (labels.bin, tops.csv, inner.json) and OUT/times.tsv.
set -uo pipefail
PLOTS=$1; OUT=$2; REPS=${3:-2}; HERE=$(cd "$(dirname "$0")" && pwd)
CORES=${CORES:-8-11}
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
command -v cargo >/dev/null || source "$HOME/.cargo/env"
(cd "$HERE/rs_trees" && cargo build --release -q) || { echo "rust build failed"; exit 1; }
RS=$HERE/rs_trees/target/release/rs_trees
PY=${PY:-python3}
mkdir -p "$OUT"; T=$OUT/times.tsv; [ -s "$T" ] || printf 'lang\tmethod\tplot\trep\twall_s\trc\n' > "$T"
for rep in $(seq 1 "$REPS"); do
  for laz in "$PLOTS"/p*.laz; do
    p=$(basename "$laz" .laz)
    for m in faib_lmf dalponte2016 silva2016 ft_small ft_ref ft_large; do
      for lang in r py rs; do
        d=$OUT/${lang}_$m/$p
        case $lang in
          r) cmd=(Rscript "$HERE/lidr_one.R" "$m" "$laz" "$d") ;;
          py) cmd=("$PY" "$HERE/py_trees.py" "$m" "$laz" "$d") ;;
          rs) cmd=("$RS" "$m" "$laz" "$d") ;;
        esac
        t0=$(date +%s.%N)
        taskset -c "$CORES" "${cmd[@]}" > "$OUT/last.log" 2>&1; rc=$?
        t1=$(date +%s.%N)
        printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$lang" "$m" "$p" "$rep" "$(echo "$t1 - $t0" | bc)" "$rc" >> "$T"
        [ $rc -eq 0 ] || { echo "FAIL $lang $m $p"; tail -3 "$OUT/last.log"; }
      done
    done
    echo "rep $rep $p done"
  done
done
echo LANG_DONE
