#!/usr/bin/env bash
# SegmentAnyTreeV2 (40f82a8) on one plot with its v3 (FOR-instance v3: ULS, ALS, TLS, MLS) or v2
# weights and their config, flash attention on, no test-time augmentation. Writes OUT/labels.npz.
#   bash run_satv2.sh PLOT.laz OUT v3|v2
set -euo pipefail
PLOT=$1; OUT=$2; V=$3
E=/content/mamba/envs/satv2
REPO=/content/tb/repos/SegmentAnyTreeV2
mkdir -p "$OUT/work"
t0=$(date +%s.%N)
(cd "$REPO" && "$E/bin/python" -m segmentanytreev2.predict "$PLOT" --out "$OUT/work" \
  --weights "weights/segmentanytreev2_forinstance_$V.pth" --config "configs/segmentanytreev2_forinstance_$V.py")
t1=$(date +%s.%N)
"$E/bin/python" - "$OUT" "$t0" "$t1" <<'PY'
import sys, glob, json, shutil, laspy, numpy as np
out, t0, t1 = sys.argv[1:]
las = laspy.read(glob.glob(f"{out}/work/*_segmented.la[sz]")[0])
np.savez_compressed(f"{out}/labels.npz", x=np.asarray(las.x), y=np.asarray(las.y), z=np.asarray(las.z),
                    labels=np.asarray(las.PredInstance).astype(np.int64))
for f in glob.glob(f"{out}/work/*_trees.csv"):
    shutil.copy(f, f"{out}/trees.csv")
json.dump({"method_s": float(t1) - float(t0)}, open(f"{out}/inner.json", "w"))
PY
rm -rf "$OUT/work"
