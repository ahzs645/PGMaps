import workdir  # noqa: F401  moves to TREE_WORK
import json, numpy as np
from collections import Counter, defaultdict
from sklearn.metrics import roc_auc_score as auc

A = [r for r in json.load(open("dead.json")) if r["conf"]]
for rot in (0, 4):
    R = [r for r in A if r["rot"] == rot and r["clear"]]
    st = np.array([r["site"] for r in R])
    y = np.array([r["dead"] for r in R])
    pg = np.array([r["tsa"] == "Prince George TSA" for r in R])
    v = np.array([r["i"]["ic_first"] or np.nan for r in R], float)
    sp = np.array([max(r["s"]["r_4_6"] or np.nan, 0) if r["s"]["r_4_6"] is not None else np.nan for r in R], float)
    M = {s: np.nanmedian(v[st == s]) for s in set(st)}
    rel = v / np.array([M[s] for s in st])
    print(
        "\nrot",
        rot,
        "dead plots",
        len(set(st[y == 1])),
        "PG",
        len(set(st[(y == 1) & pg])),
        Counter(st[y == 1]).most_common(6),
        "species",
        Counter((r["species"] for r in R if r["dead"])).most_common(6),
    )
    for t, k in (("all", np.ones(len(y), bool)), ("PG", pg)):
        q = k & np.isfinite(rel)
        print(t, "n", q.sum(), "dead", y[q].sum(), "rule AUC (dimness vs plot median)", round(auc(y[q], -rel[q]), 3))
        for c in (0.5, 0.6, 0.7, 0.8):
            f = q & (rel < c)
            print(
                f"   dimmer than {c} x plot median: flags {f.sum()}, really dead {(y[f].mean() if f.any() else float('nan')):.2f}, finds {y[f].sum() / y[q].sum():.2f} of dead, wrongly flags {((y == 0) & f).sum() / ((y == 0) & q).sum():.3f} of live"
            )
    if rot == 0:
        for s, n in Counter(st[y == 1]).most_common(3):
            k = st != s
            print("  without", s, "AUC", round(auc(y[k & np.isfinite(rel)], -rel[k & np.isfinite(rel)]), 3))
        fl = [r for r, a, b in zip(R, rel, y) if a < 0.6 and b == 0]
        print(
            "live trees flagged: damage",
            Counter((r["dam"] for r in fl)).most_common(6),
            "species",
            Counter((r["species"] for r in fl)).most_common(5),
            "broken",
            Counter((r["broken"] for r in fl)),
        )
        d = defaultdict(list)
        for r, a in zip(R, rel):
            if not r["dead"]:
                d["live, damage recorded" if r["dam"] not in ("", "O") else "live, none recorded"].append(a)
            else:
                d["dead, broken top" if r["broken"] == "Y" else "dead, top intact"].append(a)
        print({k: (len(v), np.nanpercentile(v, [25, 50, 75]).round(2).tolist()) for k, v in d.items()})
