"""Consistency checks for the compact replay package. No ML libraries or network needed."""

from pathlib import Path

import numpy as np
from common import area, col, folds, ids, read, save, score, y
from generate import checked, digest


def run():
    assert len(ids) == len(set(ids)) == 12
    timings = []
    for k in ids:
        p = np.load(f"inputs/air/{k}.npz")["xyz"]
        raw = np.load(f"clouds/{k}.npz")["xyz"]
        np.testing.assert_array_equal(p, raw[raw[:, 2] >= 2])

        def get(folder, model, k=k, raw=raw, p=p):
            f = Path(folder, f"{k}-{model}.npz")
            with np.load(f) as d:
                assert digest(raw) == str(d["source_sha256"])
                assert str(d["model"]) == model
                timings.append(
                    {
                        "plot": k,
                        "method": model,
                        "run": folder,
                        "raw": len(raw),
                        "elevated": len(p),
                        "seconds": float(d["seconds"]),
                    }
                )
            return checked(f, p)

        a = get("proposals", "SCFI")
        b = get("replicate", "SCFI")
        np.testing.assert_array_equal(a, b)
        ff = get("proposals", "FF3D")
        with np.load(f"masks/{k}.npz") as archive:
            assert str(archive["sha256"]) == digest(p)
            for name in ["rank", "plusFI", "plusFI2", "pair", "pair2"]:
                path = Path(name, f"{k}.npz")
                rank = checked(path, p)
                np.testing.assert_array_equal(rank, archive[name])
                with np.load(path) as d:
                    assert len(d["source"]) == rank.max() + 1
                    if name != "rank":
                        np.testing.assert_array_equal(d["SCFI"], a)
                    if name.startswith("pair"):
                        np.testing.assert_array_equal(d["FF3D"], ff)
                    timings.append(
                        {
                            "plot": k,
                            "method": name,
                            "run": "selection",
                            "raw": len(raw),
                            "elevated": len(p),
                            "seconds": float(d["seconds"]),
                        }
                    )
            for suffix in ["", "2"]:
                r = archive["plusFI" + suffix]
                filled = archive["fill" + suffix]
                np.testing.assert_array_equal(filled[r > 0], r[r > 0])
                np.testing.assert_array_equal(filled, archive["split" + suffix])
    save("timings", timings)
    predictions = read("predictions", "result")
    summaries = read("volume", "result")
    for r in summaries:
        batch = [
            v
            for v in predictions
            if all(r[key] == v[key] for key in ("holdout", "method", "predictor"))
        ]
        assert [t["site"] for t in batch] == list(ids)
        np.testing.assert_allclose(col(batch, "measured"), y)
        for key, v in score(col(batch, "predicted")).items():
            np.testing.assert_allclose(v, float(r[key]))
    assert len(summaries) * len(ids) == len(predictions)
    assert len(folds) == 3 and np.isclose(area @ y, 65.0763598233)
    results = read("audit-summary", "result")
    low = read("lower", "result")
    changes = read("changes", "result")
    out = []
    for r in results:
        name = r["method"]
        z = [v for v in low if v["method"] == name]
        assert len(z) == 492 and int(r["reference"]) == 504
        shift = [t for t in changes if t["method"] == name]
        if shift:
            assert len(shift) == 504
            assert int(r["matched"]) == sum(col(shift, "first_match"))
            other = next(t for t in results if t["method"] == name + "2")
            assert int(other["matched"]) == sum(col(shift, "repeat_match"))
        out.append(
            {
                **r,
                "mean_lower_iou_pct": 100 * np.mean(col(z, "lower_iou")),
                "gained_in_repeat": int(sum(col(shift, "gained"))) if shift else "",
                "lost_in_repeat": int(sum(col(shift, "lost"))) if shift else "",
                "different_membership": sum(col(shift, "changed_returns") > 0)
                if shift
                else "",
            }
        )
    save("separation", out)
    print(
        "Checked",
        len(ids),
        "plots and both FIV2 passes,",
        len(predictions),
        "held-out predictions and",
        len(results),
        "manual scoring variants.",
    )


if __name__ == "__main__":
    run()
