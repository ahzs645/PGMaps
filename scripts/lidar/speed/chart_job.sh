#!/bin/bash
# Runs on a Colab GPU VM after gpu_job.sh (which builds rs_tile with --features gpu): times rs_tile
# on the tile of the proposal's speed chart, LidarBC 083D047 2.3.4 (2020, 28.06 million returns),
# raw LAZ to bare earth and CHM on its own UTM grid, as every other tool in that chart was timed
# (scripts/lidar/area-estimate/charts/chm-speed-by-library.widget.tsx). RUNS runs each of the CPU path
# and the GPU path, each its own process; prints total_s of each run and the medians.
#   bash chart_job.sh [RUNS]      (default 3)
set -e
RUNS=${1:-3}
ROOT=/content/pipe
OUT=$ROOT/out/chart
BIN=$ROOT/rs_tile/target/release/rs_tile
mkdir -p $OUT $ROOT/work/083d047_2_3_4
export WGPU_BACKEND=${WGPU_BACKEND:-gl}
laz=$ROOT/work/083d047_2_3_4/bc_083d047_2_3_4_xyes_8_utm11_2020.laz
[ -f $laz ] || curl -fsS -o $laz https://nrs.objectstore.gov.bc.ca/gdwuts/083/083d/2020/pointcloud/bc_083d047_2_3_4_xyes_8_utm11_2020.laz
for kind in cpu gpu; do
  flag=""; [ $kind = gpu ] && flag="--gpu"
  for i in $(seq 1 $RUNS); do
    $BIN $laz $OUT/$kind-$i $flag > $OUT/$kind-$i.log 2>&1
    python - "$OUT/$kind-$i/rs_tile.json" "$kind" "$i" <<'PY'
import json, sys
j = json.load(open(sys.argv[1]))
print(sys.argv[2], sys.argv[3], json.dumps({"returns": j["returns_kept"], "threads": j["threads"], "timings_s": j["timings_s"]}))
PY
  done
done
python - $OUT $RUNS <<'PY'
import json, statistics, sys
out, runs = sys.argv[1], int(sys.argv[2])
for kind in ("cpu", "gpu"):
    t = [json.load(open(f"{out}/{kind}-{i}/rs_tile.json"))["timings_s"]["total_s"] for i in range(1, runs + 1)]
    print(f"{kind} median total_s {statistics.median(t)} of {t}")
PY
echo CHART JOB DONE
