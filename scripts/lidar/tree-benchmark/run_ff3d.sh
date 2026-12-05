#!/usr/bin/env bash
# ForestFormer3D (released clean_forestformer epoch 3000) on one plot, through its own data
# preparation and tools/test.py, exactly as its README's "Test your own test files". Input: the
# plot's returns less noise (7, 18) and withheld, ground kept (its training data carries ground).
# FF3D_SCALE (default 1) multiplies the coordinates before the model and divides them after: a trial
# of whether denser-looking, smaller trees suit the released weights better.
# The plot name ends in _test because the model's predict() takes its sliding-window test path only
# for files whose path holds "test". Instance -1 / 0 is no tree.
#   bash run_ff3d.sh PLOT.laz OUT
set -euo pipefail
PLOT=$(realpath "$1"); OUT=$(realpath -m "$2"); mkdir -p "$OUT"
E=/content/mamba/envs/ff3d; REPO=/content/tb/repos/ForestFormer3D; D=$REPO/data/ForAINetV2
# The envs are copies of one build: point the loader at this copy's CUDA libraries.
export LD_LIBRARY_PATH=$E/lib:${LD_LIBRARY_PATH:-} CUDA_HOME=$E
NAME=$(basename "$PLOT" .laz)_test
[ -d "$D/meta_data.orig" ] || cp -a "$D/meta_data" "$D/meta_data.orig"
# Its info update names ignore_class_name only inside the loop over scans, so an empty train or val
# list (inference only) fails; give it its empty value first. A one-line patch to the clone.
U=$REPO/tools/update_infos_to_v2.py
grep -q "bench: empty lists" "$U" || sed -i '/^def update_forainetv2_infos(/a\    ignore_class_name = set()  # bench: empty lists' "$U"
# tools/test.py's checkpoint fix calls torch.load without importing torch.
grep -q "^import torch  # bench" "$REPO/tools/test.py" || sed -i '1i import torch  # bench: test.py uses torch.load without importing it' "$REPO/tools/test.py"
PRED=$REPO/work_dirs/oneformer3d_qs_radius16_qp300_2many  # where this model class writes its PLY
rm -rf "$D/test_data" "$D/forainetv2_instance_data" "$D"/*.pkl "$REPO/work_dirs/bench_out" "$PRED/$NAME.ply"
mkdir -p "$D/test_data" "$D/meta_data"
: > "$D/meta_data/train_list.txt"; : > "$D/meta_data/val_list.txt"; echo "$NAME" > "$D/meta_data/test_list.txt"
"$E/bin/python" - "$PLOT" "$D/test_data/$NAME.ply" "$OUT/input.laz" <<'PY'
import sys, laspy, numpy as np
las = laspy.read(sys.argv[1])
keep = ~np.isin(np.asarray(las.classification), (7, 18))
if "withheld" in las.point_format.dimension_names:
    keep &= ~np.asarray(las.withheld, bool)
sub = laspy.LasData(las.header); sub.points = las.points[keep]; sub.write(sys.argv[3])
n = int(keep.sum())
v = np.empty(n, dtype=[("x", "<f8"), ("y", "<f8"), ("z", "<f8"), ("semantic_seg", "<i4"), ("treeID", "<i4")])
sc = float(__import__("os").environ.get("FF3D_SCALE", "1"))  # bench: optional scale, undone on reading back
v["x"], v["y"], v["z"] = las.x[keep] * sc, las.y[keep] * sc, las.z[keep] * sc; v["semantic_seg"] = 1; v["treeID"] = 0
with open(sys.argv[2], "wb") as f:
    f.write(("ply\nformat binary_little_endian 1.0\nelement vertex %d\nproperty double x\nproperty double y\n"
             "property double z\nproperty int semantic_seg\nproperty int treeID\nend_header\n" % n).encode())
    f.write(v.tobytes())
print("ff3d input", n)
PY
t0=$(date +%s.%N)
(cd "$D" && "$E/bin/python" batch_load_ForAINetV2_data.py)
(cd "$REPO" && PYTHONPATH=$REPO "$E/bin/python" tools/create_data_forainetv2.py forainetv2)
t1=$(date +%s.%N)
# test.py writes the prediction, then its metric fails on unlabelled input (it indexes the dummy
# ground truth); the prediction is what is kept, so its exit code is not.
(cd "$REPO" && PYTHONPATH=$REPO CUDA_VISIBLE_DEVICES=0 "$E/bin/python" tools/test.py \
  configs/oneformer3d_qs_radius16_qp300_2many.py work_dirs/clean_forestformer/epoch_3000_fix.pth) ||
  echo "test.py exited $? after predicting (metric on unlabelled input)"
t2=$(date +%s.%N)
[ -s "$PRED/$NAME.ply" ] || { echo "no prediction $PRED/$NAME.ply"; exit 1; }
"$E/bin/python" - "$PRED/$NAME.ply" "$D/forainetv2_instance_data/${NAME}_offsets.npy" "$OUT/pred.npz" <<'PY'
import sys, numpy as np
from plyfile import PlyData
v = PlyData.read(sys.argv[1])["vertex"]
off = np.load(sys.argv[2])
xyz = (np.c_[v["x"], v["y"], v["z"]].astype(np.float64) + off) / float(__import__("os").environ.get("FF3D_SCALE", "1"))
lab = np.asarray(v["instance_pred"]).astype(np.int64)
lab[lab < 0] = -1; lab = lab + 1
np.savez(sys.argv[3], xyz=xyz, labels=lab)
print("ff3d instances", len(np.unique(lab)) - 1)
PY
"$E/bin/python" /content/tb/snap_labels.py "$OUT/input.laz" "$OUT/pred.npz" "$OUT"
python3 -c "import json,sys; json.dump({'prep_s': $t1-$t0, 'method_s': $t2-$t1}, open('$OUT/inner.json','w'))"
rm -f "$OUT/input.laz" "$OUT/pred.npz"
