"""Map competing labels back to PGMaps + FIV2 by shared points, never by ID number."""

import numpy as np
from bench import groups
from common import ids, read, save
from generate import digest


def overlap(p, radius, ref, alt):
    tags, rows = groups(p[:, 2], ref)
    sizes = np.bincount(alt)
    for tag, ix in zip(tags, rows):
        top = p[ix[np.argmax(p[ix, 2])]]
        if np.linalg.norm(top[:2]) > radius:
            continue
        common = np.bincount(alt[ix], minlength=len(sizes))
        free = common[0]
        common[0] = 0
        iou = common / (len(ix) + sizes - common)
        best = int(iou.argmax())
        yield {
            "tree": int(tag),
            "top_m": top[2],
            "x_m": top[0],
            "y_m": top[1],
            "returns": len(ix),
            "other_id": best,
            "overlap": float(iou[best]),
            "same": int(common[best]),
            "missing": int(len(ix) - common[best]),
            "foreign": int(sizes[best] - common[best]) if best else 0,
            "unassigned": int(free),
            "competing_ids": int(np.count_nonzero(common >= 0.2 * len(ix))),
            "review": int(
                iou[best] < 0.75 or np.count_nonzero(common >= 0.2 * len(ix)) > 1
            ),
        }


def run():
    radius = {r["site"]: float(r["radius_m"]) for r in read("BC-plots")}
    out = []
    for k in ids:
        p = np.load(f"inputs/air/{k}.npz")["xyz"]
        with np.load(f"masks/{k}.npz") as d:
            if str(d["sha256"]) != digest(p):
                raise ValueError(k)
            ref = d["plusFI"]
            for m in ["rank", "plusFI2", "pair", "SCFI", "FF3D", "fill", "split"]:
                out.extend(
                    {"plot": k, "alternative": m, **r}
                    for r in overlap(p, radius[k], ref, d[m])
                )
    save("alternatives", out)
    for name in sorted({t["alternative"] for t in out}):
        v = [r for r in out if r["alternative"] == name]
        print(
            name, len(v), sum(t["review"] for t in v), sum(t["overlap"] == 1 for t in v)
        )


if __name__ == "__main__":
    run()
