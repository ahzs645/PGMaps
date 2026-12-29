"""Offline checks of results, including paired losses and conservation of volume."""

import json

from common import Path, area, col, folds, ids, np, read, y


def pick(name, **filters):
    return [
        r
        for r in read(name, "result")
        if all(r[k] == str(v) for k, v in filters.items())
    ]


def one(name, **filters):
    rows = pick(name, **filters)
    assert len(rows) == 1
    return rows[0]


def equal(a, b):
    np.testing.assert_allclose(float(a), float(b), atol=1e-7)


assert len(ids) == len(set(ids)) == 12
assert len(read("field")) == 1120
assert len(read("overlap")) == 504
assert len(read("scenes", "satellite")) == 9
assert min(col(pick("s2"), "valid")) >= 0.9
assert len(pick("s2")) == 42 * 3 * 5
for m in pick("counts"):
    k = m["name"]
    f = m["fold"]
    rows = pick("counts-holdouts", fold=f, model=k)
    assert [d["site"] for d in rows] == list(ids)
    assert [d["group"] for d in rows] == list(folds[f])
    d = area * (col(rows, "pred_m3ha") - y)
    equal(m["wape"], 100 * abs(d).sum() / (area @ y))
    equal(m["bias"], 100 * d.sum() / (area @ y))
    equal(m["block"], col(pick("blocks", method=k), "m3").sum())
    assert len({t["cell"] for t in pick("blocks", method=k)}) == 30
for t in pick("hectares"):
    equal(t["blend"], 0.75 * float(t["canopy"]) + 0.25 * float(t["raw"]))
    equal(t["gap"], float(t["vri"]) - float(t["blend"]))
for n in ["rescue", "support"]:
    for m in pick(n):
        cases = pick(n + "-plots", seed=m["seed"], method=m["method"])
        assert len(cases) == len({r["plot"] for r in cases}) == 13
        equal(sum(col(cases, "reference")), 504)
        for f in ["matched", "extra", "near", "predicted", "resolved"]:
            equal(m[f], sum(col(cases, f)))
        equal(m["f1"], 200 * float(m["matched"]) / (504 + float(m["predicted"])))
        if m["seed"] == "17":
            trees = pick(n + "-trees", method=m["method"])
            assert len(trees) == 504
            pairs = [
                (r["plot"], r["matched_id"]) for r in trees if int(r["matched_id"]) > 0
            ]
            assert len(pairs) == len(set(pairs)) == int(m["matched"])
cases = json.loads(Path("result/cases.json").read_text())
assert len(cases) == 4
assert cases[0]["tags"] == [51, 52, 58, 46]
assert [r["column"][2] > 0 for r in cases[0]["info"]] == [True, False, True, False]
assert len(pick("products")) == 20
for r in pick("products"):
    assert 0 < float(r["log_m3"]) <= float(r["eligible_m3"])
assert len(pick("paired-estimates", fold="sheet")) == 512
assert len(pick("sectors")) == 30
equal(
    one("simulation", fraction=0.3, method="canopy")["mean_abs"],
    one("sectors", fraction=0.25, layout="opposed", method="canopy")["mean_abs"],
)
for k in ["sat", "fora"]:
    a = json.loads(Path("result/EN22071_1-" + k + "-cpu.json").read_text())
    assert (
        a["n"] == 6483
        and a["different_classes"] == 0
        and max(v for t, v in a.items() if t.endswith("_max_abs")) < 1e-5
    )
print(
    "Verified grouped errors, 30 cells, reference IDs, scenes, class agreement, products, sampling targets and comparisons."
)
