#!/usr/bin/env bash
# Treeiso (artemis_treeiso, PythonCpp) on one plot: its README asks for ground removed first, so the
# plot's returns that are not ground (2), noise (7, 18) or withheld go in, with its default
# (TLS-tuned) parameters; final_segs is the tree label. Writes OUT/labels.npz (x, y, z, labels).
#   bash run_treeiso.sh PLOT.laz OUT
set -euo pipefail
PLOT=$1; OUT=$2
E=/content/mamba/envs/treeiso
REPO=/content/tb/repos/artemis_treeiso/PythonCpp
W=$OUT/work; mkdir -p "$W"
"$E/bin/python" - "$PLOT" "$W/plot.laz" <<'EOF'
import sys, laspy, numpy as np
las = laspy.read(sys.argv[1])
c = np.asarray(las.classification)
keep = ~np.isin(c, (2, 7, 18))
if "withheld" in las.point_format.dimension_names:
    keep &= ~np.asarray(las.withheld, bool)
out = laspy.LasData(laspy.LasHeader(point_format=3, version="1.2"))
out.header.offsets, out.header.scales = las.header.offsets, las.header.scales
out.x, out.y, out.z = las.x[keep], las.y[keep], las.z[keep]
out.write(sys.argv[2])
print("treeiso input", int(keep.sum()), "of", len(keep))
EOF
t0=$(date +%s.%N)
(cd "$REPO" && echo "$W" | "$E/bin/python" treeiso.py)
t1=$(date +%s.%N)
"$E/bin/python" - "$W" "$OUT" "$t0" "$t1" <<'EOF'
import sys, glob, json, laspy, numpy as np
w, out, t0, t1 = sys.argv[1:]
f = glob.glob(f"{w}/*_treeiso.la[sz]")[0]
las = laspy.read(f)
np.savez_compressed(f"{out}/labels.npz", x=np.asarray(las.x), y=np.asarray(las.y), z=np.asarray(las.z),
                    labels=np.asarray(las.final_segs).astype(np.int64) + 1)
json.dump({"method_s": float(t1) - float(t0), "returns": len(las.x)}, open(f"{out}/inner.json", "w"))
EOF
rm -rf "$W"
