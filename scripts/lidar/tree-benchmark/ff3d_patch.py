"""Env-gated changes to ForestFormer3D's sliding-window prediction, for trying it beyond its published
setup. Without the variables the model behaves exactly as released.

    FF3D_SCORE_TH=0.2      instance score cut-off (the config's score_th, 0.4)
    FF3D_EDGE_SHARE=0.05   drop a tree only when more than this share of its voxels lies within 0.5 m of
                           its cylinder's edge (released: any one voxel there drops it)
    FF3D_DEBUG=FILE.jsonl  one line per candidate tree scoring > 0.1: score, voxels, farthest voxel from
                           the cylinder centre, share past the edge line, p95 and max radius about its centroid

    python ff3d_patch.py /path/to/ForestFormer3D/oneformer3d/oneformer3d.py
"""
import sys
from pathlib import Path

p = Path(sys.argv[1]); s = p.read_text()
if "# bench: env-gated" in s:
    print("already patched"); sys.exit(0)


def once(old, new, after=0):
    global s
    i = s.find(old, after)
    if i < 0:
        sys.exit(f"not found: {old[:60]}")
    s = s[:i] + new + s[i + len(old):]
    return i


i = once("score_th1 = self.score_th\n",
         'score_th1 = float(os.environ.get("FF3D_SCORE_TH", self.score_th))  # bench: env-gated\n')
ind = " " * 20
once("valid_scores_mask = scores > score_th1\n",
     "valid_scores_mask = scores > score_th1\n"
     f"{ind}if os.environ.get('FF3D_DEBUG'):  # bench: env-gated candidate dump\n"
     f"{ind}    import json as _json\n"
     f"{ind}    _d = torch.sqrt((pc3[:, 0] - region[0]) ** 2 + (pc3[:, 1] - region[1]) ** 2)\n"
     f"{ind}    with open(os.environ['FF3D_DEBUG'], 'a') as _f:\n"
     f"{ind}        for _s, _m in zip(torch.as_tensor(scores).tolist(), masks):\n"
     f"{ind}            _m = torch.as_tensor(_m, device=pc3.device).bool()\n"
     f"{ind}            if _s <= 0.1 or not _m.any():\n"
     f"{ind}                continue\n"
     f"{ind}            _dm = _d[_m]; _c = pc3[_m][:, :2].float()\n"
     f"{ind}            _r = torch.sqrt(((_c - _c.mean(0)) ** 2).sum(1))\n"
     f"{ind}            _f.write(_json.dumps([round(_s, 3), int(_dm.numel()), round(float(_dm.max()), 2),"
     f" round(float((_dm > self.radius - 0.5).float().mean()), 4), round(float(_r.quantile(0.95)), 2),"
     f" round(float(_r.max()), 2)]) + '\\n')\n", i)
once("if torch.any(pc3_distances[mask] > edge_threshold):",
     "if ((lambda _o: bool(_o.float().mean() > float(os.environ['FF3D_EDGE_SHARE']))) if os.environ.get('FF3D_EDGE_SHARE')"
     " else (lambda _o: bool(torch.any(_o))))(pc3_distances[mask] > edge_threshold):  # bench: env-gated", i)
p.write_text(s)
print("patched", p)
