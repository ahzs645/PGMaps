"""Re-score new methods with the original PGMaps matching code. No training or network required."""

import json
from pathlib import Path

from score_crown_review import score

from audit import labels, panels, read
from bench import inputs, np, plots
from learn import features, props


def main():
    check = {
        (r["plot"], r["method"]): r
        for name in ("bench", "stem", "fine", "learn", "split")
        for r in read(name + "-plots")
    }
    assert len(plots) == 13
    for k in plots:
        p, y, a = labels(k)
        scores = score(p, y, a)
        for m, r in scores.items():
            row = check[k, m]
            for field in (
                "reference",
                "predicted",
                "matched",
                "at75",
                "splits",
                "merges",
                "pairs",
                "resolved",
            ):
                assert int(row[field]) == r["summary"][field], (k, m, field)
        if k == panels[0][0]:
            cand = props(k, inputs(k)[2])
            assert set(cand) == {
                "grid",
                "sam",
                "raw",
                "coarse",
                "v6Path",
                "v10Path",
                "s11n6",
                "s14n6",
            }
            original, training = features(p, y, cand)
            changed, unrelated = features(
                p, np.random.default_rng(5).permutation(y), cand
            )
            np.testing.assert_array_equal(original, changed)
            assert not np.allclose(training, unrelated)
    print(
        "Matched independent PGMaps counts for all 12 displayed methods on 13 plots. Permuting labels changed the response and left candidate predictors unchanged."
    )
    data = json.loads(Path("gallery.json").read_text())
    for c in data["cases"]:
        a = np.array(c["points"])
        for i, m in enumerate(data["names"]):
            for r in c["info"][m]:
                ref = a[:, 3] == r["manual"]
                best = (a[:, 4 + i] == r["candidate"]) & (r["candidate"] > 0)
                assert int((best & ref).sum()) == r["kept"]
                assert int((~best & ref).sum()) == r["missed"]
                assert int((best & ~ref).sum()) + r["outside_crop"] == r["foreign"]
    print(
        "All 5 visual crops reconcile with full-plot scores, including missing, extra and off-crop points."
    )
    first, second, pair = data["cases"][:3]
    assert len({r["match"] for r in first["info"]["s14n6"] if r["match"] > 0}) == 4
    assert min(r["iou"] for r in second["info"]["s14n6"]) > 0.92
    assert sum(r["missed"] for r in pair["info"]["s14n6"]) == 1
    for m in ["column", "s14n6", "rfMean", "rank90"]:
        rows = [r for r in read("comparison") if r["method"] == m]
        for group, count, n in [("all", 504, 2503), ("other12", 449, 2270)]:
            row = next(r for r in rows if r["group"] == group)
            assert int(row["reference"]) == count and int(row["pairs"]) == n
    print(
        "Verified manual-ID example counts, one-return error, distinct owners and both denominators."
    )


if __name__ == "__main__":
    main()
