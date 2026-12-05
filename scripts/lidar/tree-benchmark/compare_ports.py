"""Holds py_trees.py's Python methods against the R originals' output, plot by plot: the same tree
tops (within 1 m and within 3 m), the same crowns (IoU >= 0.5) and the same returns together (ARI),
and the time each took.

    python3 compare_ports.py DATA R_RESULTS PY_RESULTS OUT.json [REF_PREFIX CAND_PREFIX]

With the two prefixes it holds any two ports against each other instead, both laid out as
<prefix><method>/<plot> (for example py_ and rs_ for Python against Rust); the r_ fields are then the
reference's and the py_ fields the candidate's.
"""
import json
import sys
from pathlib import Path

import numpy as np

import compare_methods as cm

PAIRS = {"faib_lmf": "faib_lmf", "dalponte2016": "lidr_dalponte2016", "silva2016": "lidr_silva2016",
         "ft_small": "foresttools_small", "ft_ref": "foresttools_ref", "ft_large": "foresttools_large",
         "li2012_pdal": "lidr_li2012"}


def tops_of(plot, d):
    if (d / "tops.csv").exists():
        return cm.tops_from_csv(plot, d / "tops.csv")
    lab = plot.labels(d)
    return cm.tops_from_labels(plot, lab) if lab is not None else None


def main(data, rres, pres, out, ref_prefix=None, cand_prefix="py_"):
    meta = json.loads((data / "plots.json").read_text())
    res = {}
    for p in meta["plots"]:
        plot = cm.Plot(data, meta, p)
        for py, r in PAIRS.items():
            dp = pres / f"{cand_prefix}{py}" / plot.id
            dr = rres / (f"{ref_prefix}{py}" if ref_prefix else r) / plot.id
            if not dp.exists() or not dr.exists():
                continue
            row = res.setdefault(py, {"r": r, "plots": {}})
            tr, tp = tops_of(plot, dr), tops_of(plot, dp)
            rec = {"r_trees": len(tr), "py_trees": len(tp)}
            for tol in (1.0, 3.0):
                cm.MATCH_M = tol
                a, _ = cm.match(tp, tr)
                rec[f"tops_f1_{int(tol)}m"] = round(2 * len(a) / (len(tp) + len(tr)), 3) if len(tp) + len(tr) else None
            cm.MATCH_M = 3.0
            if len(tp) and len(tr):
                a, b = cm.match(tp, tr)
                rec["height_diff_m"] = round(float(np.mean(tp[a, 2] - tr[b, 2])), 3) if len(a) else None
            lr, lp = plot.labels(dr), plot.labels(dp)
            if lr is not None and lp is not None:
                c = cm.crown_pair(lr[plot.crown], lp[plot.crown])
                rec.update(same_crowns=round(2 * c["same"] / (c["crowns_a"] + c["crowns_b"]), 3)
                           if c["crowns_a"] + c["crowns_b"] else None, ari=c["ari"])
            ir = json.loads((dr / "inner.json").read_text()); ip = json.loads((dp / "inner.json").read_text())
            mr = json.loads((dr / "measured.json").read_text()) if (dr / "measured.json").exists() else {}
            rec.update(r_own_s=round(ir.get("prep_s", 0) + ir.get("method_s", 0), 2),
                       py_own_s=round(ip.get("prep_s", 0) + ip.get("method_s", 0), 2),
                       r_wall_s=mr.get("wall_s"))
            row["plots"][plot.id] = rec
            print(plot.id, py, rec, flush=True)
    for py, row in res.items():
        v = list(row["plots"].values())
        med = lambda k: float(np.median([x[k] for x in v if x.get(k) is not None])) if any(x.get(k) is not None for x in v) else None  # noqa: E731
        row["summary"] = {k: med(k) for k in ("tops_f1_1m", "tops_f1_3m", "same_crowns", "ari", "height_diff_m", "r_own_s", "py_own_s", "r_wall_s")}
        row["summary"]["r_trees"] = sum(x["r_trees"] for x in v); row["summary"]["py_trees"] = sum(x["py_trees"] for x in v)
    Path(out).write_text(json.dumps(res, indent=1))
    for py, row in res.items():
        print(py, row["summary"])


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4], *sys.argv[5:7])
