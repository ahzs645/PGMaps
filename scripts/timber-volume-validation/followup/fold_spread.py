"""How much the 50 km spatial-block metrics depend on which blocks share a fold."""
import json, math, sys
import numpy as np
from scipy.spatial.distance import cdist
from sklearn.model_selection import GroupKFold
sys.path.insert(0, sys.argv[1])
import compare_models as cm

plots = json.load(open(f"{sys.argv[1]}/evidence/plots_all_reconstructed.json"))
plots = plots if isinstance(plots, list) else plots.get("plots", plots)
rows, _ = cm.prepare(plots, "cell20")
subsets = {"paired_vri": [r for r in rows if r["vri"] is not None and r["raw_vri"] is not None]}
subsets["recent3_paired"] = [r for r in subsets["paired_vri"] if abs(r["gap"]) <= 3]
def spatial(seed):
    def gen(rs, method):
        xy = np.array([[r["x"], r["y"]] for r in rs])
        g = [f"{math.floor(x/50000)}:{math.floor(y/50000)}" for x, y in xy]
        cv = GroupKFold(n_splits=min(5, len(set(g))), shuffle=True, random_state=seed)
        for k, (train, test) in enumerate(cv.split(xy, groups=g)):
            yield str(k), train[cdist(xy[train], xy[test]).min(axis=1) >= 2000], test
    return gen
out = {}
for name, rs in subsets.items():
    for model in ["vri_as_published", "lidar_original_ols", "lidar_log1p", "lidar_random_forest"]:
        vals = []
        for seed in range(20):
            cm.splits = spatial(seed)
            res, _ = cm.evaluate(rs, model, "spatial50km_buffer2km")
            vals.append(res["rmse_pct"])
        v = np.array(vals); out[f"{name}/{model}"] = dict(n=len(rs), min=v.min(), median=float(np.median(v)), max=v.max())
        print(f"{name:15s} {model:22s} n={len(rs):3d}  RMSE% over 20 fold assignments: min {v.min():5.1f}  median {np.median(v):5.1f}  max {v.max():5.1f}", flush=True)
json.dump(out, open(sys.argv[2], "w"), indent=1)
