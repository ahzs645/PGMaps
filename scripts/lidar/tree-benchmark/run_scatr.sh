#!/usr/bin/env bash
# SCATR-ITS with the ALS-XL-20-pts weights on one plot: superpoints, then inference, as the
# README's "Full example" (-u, unlabeled). Input: returns less noise and withheld, ground kept.
#   bash run_scatr.sh PLOT.laz OUT
set -euo pipefail
PLOT=$(realpath "$1"); OUT=$(realpath -m "$2"); mkdir -p "$OUT"
E=/content/mamba/envs/scatr; REPO=/content/tb/repos/scatr_its; Wt=/content/tb/weights/scatr
# The envs are copies of one build: point the loader at this copy's CUDA libraries.
export LD_LIBRARY_PATH=$E/lib:${LD_LIBRARY_PATH:-} CUDA_HOME=$E
NAME=$(basename "$PLOT" .laz); W=$OUT/work; rm -rf "$W"; mkdir -p "$W/data/raw_data/bench"
"$E/bin/python" - "$PLOT" "$W/data/raw_data/bench/$NAME.las" "$REPO/configs/datasets/ALS-XL-20-pts.yaml" "$W/data.yaml" "$W/data" "$NAME" <<'PY'
import sys, laspy, numpy as np
from omegaconf import OmegaConf
src, dst, cfg, out, root, name = sys.argv[1:]
las = laspy.read(src)
keep = ~np.isin(np.asarray(las.classification), (7, 18))
if "withheld" in las.point_format.dimension_names:
    keep &= ~np.asarray(las.withheld, bool)
o = laspy.LasData(laspy.LasHeader(point_format=3, version="1.2"))
o.header.offsets, o.header.scales = las.header.offsets, las.header.scales
o.x, o.y, o.z = las.x[keep], las.y[keep], las.z[keep]
o.write(dst)
c = OmegaConf.load(cfg)
c.dataset.dataset_name = "bench"; c.dataset.data_root = root
c.dataset.preprocess.training_dir = None; c.dataset.preprocess.validation_dir = None; c.dataset.preprocess.test_dir = None
c.dataset.data_split = {"training": [], "validation": [], "test": [name]}
OmegaConf.save(c, out)
print("scatr input", int(keep.sum()))
PY
cd "$REPO"; export PYTHONPATH=$REPO
t0=$(date +%s.%N)
"$E/bin/python" -m preprocess.run --data_config="$W/data.yaml" --config=configs/models/superpoint_generator.py --checkpoint="$Wt/sp_als20.pth" -sp -u
t1=$(date +%s.%N)
"$E/bin/python" test.py --data_config="$W/data.yaml" --config=configs/models/scatr_its.py --checkpoint="$Wt/als20.pth" -u
t2=$(date +%s.%N)
F=$(find "$W/data/predictions" -name "$NAME*.las" | head -1); echo "prediction $F"
"$E/bin/python" - "$F" "$W/pred.npz" <<'PY'
import sys, laspy, numpy as np
las = laspy.read(sys.argv[1])
lab = np.asarray(las.tree_pred).astype(np.int64); lab[lab < 0] = 0
np.savez(sys.argv[2], xyz=np.c_[las.x, las.y, las.z], labels=lab)
print("scatr instances", len(np.unique(lab[lab > 0])))
PY
"$E/bin/python" /content/tb/snap_labels.py "$W/data/raw_data/bench/$NAME.las" "$W/pred.npz" "$OUT"
python3 -c "import json; json.dump({'prep_s': $t1-$t0, 'method_s': $t2-$t1}, open('$OUT/inner.json','w'))"
rm -rf "$W"
