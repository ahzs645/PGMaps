#!/bin/bash
# Runs on a Colab GPU VM: builds rs_tile with --features gpu and runs --gpu-check on FAIB's two
# finished tiles (README, "The GPU trial"), beside a CPU-only run, then compares both outputs with
# FAIB's rasters. Results in /content/pipe/out/gpu/; the CHM cells the two paths make more than 1 cm
# apart are traced return by return (`gpu_check.traced` in each GPU run's rs_tile.json).
#   bash gpu_job.sh "2 12"        (thread counts; default: the VM's vCPUs)
# Needs in /content/pipe: rs_tile/, rs_to_tif.py, and for the FAIB comparison compare_basics.py,
# basics_gpu.py (../basics/) and engine_gpu.py (../chm-compare/).
set -e
THREADS=${1:-"$(nproc)"}
ROOT=/content/pipe
OUT=$ROOT/out/gpu
mkdir -p $OUT

# Colab's NVIDIA driver refuses Vulkan (vkCreateInstance finds no driver, with Colab's libraries
# and with NVIDIA's own for the same version), but EGL with no display offers OpenGL ES 3.2. So the
# GPU path runs on wgpu's GL backend through the ES context gpu.rs makes (WGPU_BACKEND=gl). Only
# the EGL vendor file for glvnd is missing.
mkdir -p /usr/share/glvnd/egl_vendor.d
[ -f /usr/share/glvnd/egl_vendor.d/10_nvidia.json ] || echo '{"file_format_version": "1.0.0", "ICD": {"library_path": "libEGL_nvidia.so.0"}}' > /usr/share/glvnd/egl_vendor.d/10_nvidia.json
export WGPU_BACKEND=${WGPU_BACKEND:-gl}
command -v eglinfo >/dev/null || apt-get install -y -q libegl1 >/dev/null 2>&1 || true

if ! command -v cargo >/dev/null; then
  curl -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal >/dev/null 2>&1
fi
source $HOME/.cargo/env
t0=$(date +%s)
(cd $ROOT/rs_tile && cargo build --release --features gpu 2>&1 | tail -2)
echo "build_s $(( $(date +%s) - t0 ))"
BIN=$ROOT/rs_tile/target/release/rs_tile
pip install -q rasterio laspy >/dev/null 2>&1 || true
{ nproc; nvidia-smi --query-gpu=name,driver_version --format=csv,noheader; echo "WGPU_BACKEND=$WGPU_BACKEND"; } > $OUT/machine.txt

LIDARBC=https://nrs.objectstore.gov.bc.ca/gdwuts
FAIB=https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution
declare -A LAZ=(
  [092k004_2_1_1]=$LIDARBC/092/092k/2024/pointcloud/bc_092k004_2_1_1_xyes_8_utm10_20240203_20240203.laz
  [093b097_4_3_3]=$LIDARBC/093/093b/2023/pointcloud/bc_093b097_4_3_3_xyes_8_utm10_20231022_20231022.laz
)
declare -A ZIP=(
  [092k004_2_1_1]=$FAIB/bc_092K004211_xli_bcalb_20240203_20240203_FAIB.zip
  [093b097_4_3_3]=$FAIB/bc_093B097433_xli_bcalb_20231022_20231022_FAIB.zip
)
summary() { python - "$1" <<'PY'
import json, sys
j = json.load(open(sys.argv[1]))
check = dict(j.get("gpu_check") or {})
traced = check.pop("traced", None)
print(json.dumps({"timings_s": j["timings_s"], "triangulate_cpu_s": j["triangulate_cpu_s"], "heights_cpu_s": j["heights_cpu_s"], "gpu": j.get("gpu"), "gpu_check": check}))
if traced:
    print("traced " + json.dumps(traced))
PY
}
for id in ${TILES:-092k004_2_1_1 093b097_4_3_3}; do
  d=$ROOT/work/$id; mkdir -p $d
  laz=$d/$(basename ${LAZ[$id]})
  [ -f $laz ] || curl -fsS -o $laz ${LAZ[$id]}
  [ -f $d/faib.zip ] || curl -fsS -o $d/faib.zip ${ZIP[$id]}
  [ -d $d/faib ] || (mkdir -p $d/faib && cd $d/faib && unzip -o -q ../faib.zip)
  ref=$(ls $d/faib/*bem_chm*.tif $d/faib/*/*bem_chm*.tif 2>/dev/null | head -1)
  grid="--grid $(python -c "import rasterio; g=rasterio.open('$ref'); print(f'{g.transform.c},{g.transform.f},{g.width},{g.height}')")"
  common="--albers --albers-lattice 25 $grid"
  for n in $THREADS; do
    $BIN $laz $OUT/$id-cpu-t$n $common --threads $n > $OUT/$id-cpu-t$n.log 2>&1
    echo "$id cpu threads $n $(summary $OUT/$id-cpu-t$n/rs_tile.json)"
    $BIN $laz $OUT/$id-gpu-t$n $common --threads $n --gpu-check > $OUT/$id-gpu-t$n.log 2>&1 || { echo "$id gpu threads $n FAILED"; tail -5 $OUT/$id-gpu-t$n.log; continue; }
    echo "$id gpu threads $n $(summary $OUT/$id-gpu-t$n/rs_tile.json)"
  done
  top=$(echo $THREADS | awk '{print $NF}')
  for kind in cpu gpu; do
    [ -f $OUT/$id-$kind-t$top/chm.f32 ] || continue
    python $ROOT/rs_to_tif.py $OUT/$id-$kind-t$top $ref $OUT/$id-$kind-bem_chm.tif >/dev/null
    (cd $ROOT && python compare_basics.py $OUT/$id-$kind-bem_chm.tif $ref $OUT/$id-$kind-compare > /dev/null 2>&1) || true
    echo "$id $kind vs FAIB $(python -c "import json; j=json.load(open('$OUT/$id-$kind-compare/compare.json')); print(json.dumps(j)[:900])" 2>&1)"
  done
done
echo GPU JOB DONE
