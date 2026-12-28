#!/bin/bash
# Runs on a Colab VM (GPU or not): builds rs_tile and times it on the tiles in /content/pipe/work,
# downloading any that are missing; where FAIB's product is there and a GPU is, compares the
# outputs with FAIB's file (compare_basics.py). Results in /content/pipe/out/rs/.
#   bash rs_job.sh "2 4 8 12"        (TILES="id id" to run only those; EXTRA_ID, EXTRA_URL for a tile FAIB has not done)
set -e
THREADS=${1:-"2 4 8"}
ROOT=/content/pipe
OUT=$ROOT/out/rs
mkdir -p $OUT
if ! command -v cargo >/dev/null; then
  curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal >/dev/null 2>&1
fi
source $HOME/.cargo/env
(cd $ROOT/rs_tile && cargo build --release 2>&1 | tail -2)
BIN=$ROOT/rs_tile/target/release/rs_tile
pip install -q rasterio >/dev/null 2>&1 || true
nproc > $OUT/nproc.txt
LIDARBC=https://nrs.objectstore.gov.bc.ca/gdwuts
FAIB=https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution
declare -A LAZ=(
  [092k004_2_1_1]=$LIDARBC/092/092k/2024/pointcloud/bc_092k004_2_1_1_xyes_8_utm10_20240203_20240203.laz
  [093b097_4_3_3]=$LIDARBC/093/093b/2023/pointcloud/bc_093b097_4_3_3_xyes_8_utm10_20231022_20231022.laz
)
# EXTRA_ID and EXTRA_URL: a tile with no FAIB product, timed only (an area's own tile: never written here)
[ -n "$EXTRA_ID" ] && LAZ[$EXTRA_ID]=$EXTRA_URL
declare -A ZIP=(
  [092k004_2_1_1]=$FAIB/bc_092K004211_xli_bcalb_20240203_20240203_FAIB.zip
  [093b097_4_3_3]=$FAIB/bc_093B097433_xli_bcalb_20231022_20231022_FAIB.zip
)
for id in ${TILES:-092k004_2_1_1 093b097_4_3_3 $EXTRA_ID}; do
  d=$ROOT/work/$id; mkdir -p $d
  laz=$d/$(basename ${LAZ[$id]})
  [ -f $laz ] || curl -fsS -o $laz ${LAZ[$id]}
  grid=""
  if [ -n "${ZIP[$id]}" ]; then
    [ -f $d/faib.zip ] || curl -fsS -o $d/faib.zip ${ZIP[$id]}
    [ -d $d/faib ] || (mkdir -p $d/faib && cd $d/faib && unzip -o -q ../faib.zip)
    ref=$(ls $d/faib/*bem_chm*.tif $d/faib/*/*bem_chm*.tif 2>/dev/null | head -1)
    grid="--grid $(python -c "import rasterio; g=rasterio.open('$ref'); print(f'{g.transform.c},{g.transform.f},{g.width},{g.height}')")"
  fi
  for n in $THREADS; do
    $BIN $laz $OUT/$id-t$n --albers $grid --threads $n > $OUT/$id-t$n.log 2>&1
    echo "$id threads $n $(python -c "import json; j=json.load(open('$OUT/$id-t$n/rs_tile.json')); print(json.dumps(j['timings_s']), j['triangulate_cpu_s'], j['heights_cpu_s'])")"
  done
  top=$(echo $THREADS | awk '{print $NF}')
  $BIN $laz $OUT/$id-all --albers $grid --threads $top --fields all > $OUT/$id-all.log 2>&1
  echo "$id all fields $(python -c "import json; print(json.load(open('$OUT/$id-all/rs_tile.json'))['timings_s'])")"
  if [ -n "$grid" ] && command -v nvidia-smi >/dev/null; then
    python $ROOT/rs_to_tif.py $OUT/$id-t$top $ref $OUT/$id-bem_chm.tif >/dev/null
    (cd $ROOT && python compare_basics.py $OUT/$id-bem_chm.tif $ref $OUT/$id-compare > /dev/null 2>&1)
    echo "$id vs FAIB $(python -c "import json; j=json.load(open('$OUT/$id-compare/compare.json')); print(json.dumps(j)[:900])")"
  fi
done
echo RS DONE
