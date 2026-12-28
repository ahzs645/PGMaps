#!/bin/bash
# Runs on a GPU VM (README.md, tests 1-4 and 6). Needs in /content/pipe: rs_tile/ (this engine),
# rs_tile_before/ (the engine before reading in pieces, for test 6; optional), fieldwork/ and the
# pick's faib_pick.csv and largest.csv in /content/pipe/out/pick/.
#   bash faib_sample_job.sh [largest|sample|all|timing|vri]
# `vri` (test 5) runs vri_summary.py on every sampled tile whose products were written.
# `timing` (test 8) runs the first TIMING_TILES (6) sheets of the pick twice each, the GPU path where
# there is a GPU and the CPU path everywhere, for the time a tile takes on this machine.
# Results in /content/pipe/out/fw/<tile>/: each run's rs_tile.json, the products as FAIB writes them,
# compare.json (against FAIB's files) and residuals.json. Each LAZ is deleted once its tile is done.
set -u
WHAT=${1:-all}
ROOT=/content/pipe
OUT=$ROOT/out/fw
FW=$ROOT/fieldwork
mkdir -p $OUT

mkdir -p /usr/share/glvnd/egl_vendor.d
[ -f /usr/share/glvnd/egl_vendor.d/10_nvidia.json ] || echo '{"file_format_version": "1.0.0", "ICD": {"library_path": "libEGL_nvidia.so.0"}}' > /usr/share/glvnd/egl_vendor.d/10_nvidia.json
export WGPU_BACKEND=${WGPU_BACKEND:-gl}
command -v cargo >/dev/null || curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal >/dev/null 2>&1
source $HOME/.cargo/env
pip install -q rasterio geopandas pyogrio pyproj >/dev/null 2>&1 || true
[ -x /usr/bin/time ] || apt-get install -y -qq time >/dev/null 2>&1  # GNU time, for each run's peak memory
if command -v nvidia-smi >/dev/null; then FEAT="--features gpu"; else FEAT=""; fi
(cd $ROOT/rs_tile && cargo build --release $FEAT 2>&1 | tail -1)
BIN=$ROOT/rs_tile/target/release/rs_tile
if [ -d $ROOT/rs_tile_before ] && [ "$WHAT" != timing ]; then (cd $ROOT/rs_tile_before && cargo build --release 2>&1 | tail -1); fi
OLD=$ROOT/rs_tile_before/target/release/rs_tile
{ nproc; free -g | awk '/Mem/{print $2" GB"}'; nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null || echo "no GPU"; } > $OUT/machine.txt

get() { [ -f "$2" ] || curl -fsS --retry 3 -o "$2" "$1"; }
grid_of() { python3 -c "import rasterio; g=rasterio.open('$1'); print(f'{g.transform.c},{g.transform.f},{g.width},{g.height}')"; }
peak() { awk '/Maximum resident/{printf "%.2f", $NF/1048576}' "$1"; }

if [ "$WHAT" = largest ] || [ "$WHAT" = all ]; then
  # test 6: the largest tiles, before and after reading in pieces
  tail -n +2 $ROOT/out/pick/largest.csv | head -2 | while IFS=, read sheet year density points bytes url; do
    d=$OUT/largest-$sheet; mkdir -p $d
    laz=$d/$(basename $url); get $url $laz
    zip="https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/bc_${sheet}_xli_bcalb_$(basename $url .laz | grep -o '[0-9]\{8\}_[0-9]\{8\}')_FAIB.zip"
    grid=""
    if curl -fsS -o $d/faib.zip $zip 2>/dev/null; then
      mkdir -p $d/faib && (cd $d/faib && unzip -o -q ../faib.zip)
      ref=$(ls $d/faib/*bem_chm*.tif 2>/dev/null | head -1)
      [ -n "$ref" ] && grid="--grid $(grid_of $ref)"
    fi
    if [ -x $OLD ]; then
      /usr/bin/time -v $OLD $laz $d/before --albers --albers-lattice 25 $grid > $d/before.log 2> $d/before.time; rc=$?
      echo "$sheet before exit $rc peak_gb $(peak $d/before.time)"
    fi
    for mode in "--gpu" ""; do
      tag=${mode:-cpu}; tag=${tag#--}
      /usr/bin/time -v $BIN $laz $d/$tag --albers --albers-lattice 25 $grid $mode > $d/$tag.log 2> $d/$tag.time; rc=$?
      echo "$sheet $tag exit $rc peak_gb $(peak $d/$tag.time) $(python3 -c "import json; j=json.load(open('$d/$tag/rs_tile.json')); print(json.dumps({'returns': j['returns_kept'], 'total_s': j['timings_s']['total_s'], 'memory': j['memory']}))" 2>/dev/null)"
    done
    if [ -n "$grid" ] && [ -f $d/gpu/chm.f32 ]; then
      python3 -I $FW/products_to_tif.py $d/gpu $d/products ours --like $ref > /dev/null
      python3 -I $FW/compare_products.py $d/products $d/faib ours $d/compare.json > /dev/null 2>&1
      echo "$sheet vs FAIB $(python3 -c "import json; j=json.load(open('$d/compare.json')); print(json.dumps({'chm': j.get('chm', {}).get('interior'), 'bem': j.get('bem', {}).get('interior')}))")"
    fi
    rm -f $laz
  done
fi

if [ "$WHAT" = sample ] || [ "$WHAT" = all ]; then
  tail -n +2 $ROOT/out/pick/faib_pick.csv | while IFS=, read map_tile filename year density points chmavg bec dens ht url zip; do
    d=$OUT/$map_tile
    [ -f $d/residuals.json ] && continue
    mkdir -p $d
    laz=$d/$filename
    get $url $laz || { echo "$map_tile LAZ not read"; continue; }
    get $zip $d/faib.zip || { echo "$map_tile FAIB ZIP not read"; rm -f $laz; continue; }
    mkdir -p $d/faib && (cd $d/faib && unzip -o -q ../faib.zip)
    ref=$(ls $d/faib/*bem_chm*.tif | head -1)
    csm=$(ls $d/faib/*_csm_*.tif | head -1)
    common="--albers --albers-lattice 25 --grid $(grid_of $ref)"
    # the engine's rules on 8 December, as these tests ran: since 9 December its defaults round to the
    # centimetre, drop overlap, put a row's edge above and keep the neighbours out of the CHM
    # (`closer_job.py`); drop `env $before` to test the defaults
    before="QUANTIZE=0 DROP_OVERLAP=0 CELL_EDGE=down NEIGHBOUR_CHM=1"
    # the fast path (CHM and bare earth on the GPU), then every product on the CPU path
    command -v nvidia-smi >/dev/null && env $before $BIN $laz $d/gpu $common --gpu > $d/gpu.log 2>&1
    env $before $BIN $laz $d/full $common --metrics --cells $(grid_of $csm) > $d/full.log 2>&1
    env $before QUANTIZE=0.01 $BIN $laz $d/q $common > /dev/null 2>&1
    env $before DROP_OVERLAP=drop $BIN $laz $d/o $common > /dev/null 2>&1
    env $before QUANTIZE=0.01 DROP_OVERLAP=drop $BIN $laz $d/qo $common > /dev/null 2>&1
    python3 -I $FW/products_to_tif.py $d/full $d/products ours --like $ref $csm > /dev/null
    python3 -I $FW/compare_products.py $d/products $d/faib ours $d/compare.json > /dev/null 2>$d/compare.err
    python3 -I $FW/residuals.py $ref $d/residuals.json base=$d/full quantize=$d/q overlap=$d/o both=$d/qo > /dev/null
    python3 - $d <<'PY'
import json, sys
d = sys.argv[1]
import os
g = json.load(open(f"{d}/gpu/rs_tile.json")) if os.path.exists(f"{d}/gpu/rs_tile.json") else {"timings_s": {"total_s": None}}
f = json.load(open(f"{d}/full/rs_tile.json"))
c, r = json.load(open(f"{d}/compare.json")), json.load(open(f"{d}/residuals.json"))
print(d.rsplit("/", 1)[1], json.dumps({
    "returns": f["returns_kept"], "withheld": f["file"]["withheld"], "gpu_s": g["timings_s"]["total_s"], "full_cpu_s": f["timings_s"]["total_s"],
    "metrics_s": f["timings_s"].get("metrics_s"), "chm": c.get("chm", {}).get("interior", {}).get("identical"), "bem": c.get("bem", {}).get("interior", {}).get("identical"),
    "chm_q": r["variants"]["quantize"]["chm_identical"], "chm_o": r["variants"]["overlap"]["chm_identical"], "chm_qo": r["variants"]["both"]["chm_identical"],
    "treetops": c.get("treetops"), "bands": {k: v.get("within_one_step") for k, v in c.get("metrics", {}).items() if k != "cells"}, "covered_cells": c.get("metrics", {}).get("cells")}))
PY
    rm -f $laz $d/q/*.f32 $d/o/*.f32 $d/qo/*.f32
  done
fi
if [ "$WHAT" = timing ]; then
  echo "machine $(tr '\n' ' ' < $OUT/machine.txt)"
  tail -n +2 $ROOT/out/pick/faib_pick.csv | head -${TIMING_TILES:-6} | while IFS=, read map_tile filename year density points chmavg bec dens ht url zip; do
    d=$ROOT/out/timing/$map_tile; mkdir -p $d
    laz=$d/$filename
    t0=$(date +%s.%N); get $url $laz || { echo "$map_tile LAZ not read"; continue; }; dl=$(python3 -c "print(round($(date +%s.%N) - $t0, 1))")
    mb=$(( $(stat -c %s $laz) / 1048576 ))
    modes="cpu"; command -v nvidia-smi >/dev/null && modes="gpu cpu"
    for mode in $modes; do
      for run in 1 2; do
        flag=""; [ $mode = gpu ] && flag="--gpu"
        $BIN $laz $d/$mode-$run --albers --albers-lattice 25 $flag > $d/$mode-$run.log 2>&1
        echo "$map_tile $mode run $run download_s $dl mb $mb $(python3 -c "import json; j=json.load(open('$d/$mode-$run/rs_tile.json')); t=j['timings_s']; print(json.dumps({'returns': j['returns_kept'], 'total_s': t['total_s'], 'read_s': t.get('read_s'), 'peak_gb': max(m['peak_gb'] for m in j['memory'])}))" 2>&1 | tail -1)"
        rm -rf $d/$mode-$run/*.f32
      done
    done
    rm -f $laz
  done
fi
if [ "$WHAT" = vri ]; then
  for d in $OUT/*/; do
    t=$(basename $d); [ -f $d/products/ours_bem_chm.tif ] || continue
    ref=$(ls $d/faib/*bem_chm*.tif 2>/dev/null | head -1); [ -n "$ref" ] || continue
    python3 -I $FW/vri_summary.py $d/products/ours_bem_chm.tif $ref $d/products/ours_treetops.shp $d/vri > $d/vri.log 2>&1
    echo "$t vri $(python3 -c "import json; print(json.dumps(json.load(open('$d/vri/vri_summary.json'))))" 2>&1 | tail -1 | cut -c1-1500)"
  done
fi
echo FIELDWORK DONE
