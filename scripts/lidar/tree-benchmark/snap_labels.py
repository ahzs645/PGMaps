"""Puts a model's labels back on the plot's own returns: each input return takes the label of the
nearest output point (the models write float32 local coordinates plus an offset, so an exact join
would miss). Writes OUT/labels.npz (x, y, z, labels) in the plot file's coordinates.
    python snap_labels.py PLOT_INPUT.laz OUTPUT_XYZ_LABELS.npz OUT_DIR
"""
import sys
import numpy as np
import laspy
from scipy.spatial import cKDTree

src, pred, out = sys.argv[1:]
las = laspy.read(src)
xyz = np.c_[las.x, las.y, las.z]
p = np.load(pred)
d, i = cKDTree(p["xyz"]).query(xyz, k=1, workers=-1)
lab = np.asarray(p["labels"]).astype(np.int64)[i]
lab[d > 0.05] = 0
np.savez_compressed(f"{out}/labels.npz", x=xyz[:, 0], y=xyz[:, 1], z=xyz[:, 2], labels=lab)
print("snapped", len(xyz), "returns; far", int((d > 0.05).sum()), "max d", float(d.max()))
