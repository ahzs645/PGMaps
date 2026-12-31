"""Audit all methods and export five illustrative scenes with complete labelled returns."""

import json

from bench import Path, csv, inputs, np, plots, save

panels = [
    (
        "EN22063_10",
        [51, 52, 58, 46],
        "Original four",
        "A finer search separates all four trees. Trees 52 and 46 still include points from nearby crowns.",
    ),
    (
        "EN22063_0",
        [41, 44, 89, 90],
        "Strong four",
        "Trees 89 and 90 share one candidate in the previous inventory. All four new IDs exceed 92% overlap with the manual labels.",
    ),
    (
        "EN22071_5",
        [27, 28],
        "Close pair",
        "The two upper crown centres are 1.24 m apart. Each new ID agrees with its manual tree on more than 99.8% of the combined returns.",
    ),
    (
        "EN22071_10",
        [9, 22],
        "Failure case",
        "The previous model keeps these two crowns separate. The fine search includes too many points from nearby crowns. This is why a split needs review.",
    ),
    (
        "EN22063_5",
        [6, 10, 18, 21],
        "Another plot",
        "The earlier model already resolved these four. Compare the individual boundaries before accepting a new split.",
    ),
]
names = {
    "column": "Previous PGMaps",
    "s14n6": "Fine 3D search",
    "rfMean": "Ranked candidates",
    "rank90": "Ranked + split",
    "raw": "Whitebox 5 cm",
    "sam": "Two-view SAM",
    "grid": "PGMaps grid",
    "s11n6": "Fine 3D · 11 cm",
    "v6Path": "3D · 17 cm",
    "sat": "SegmentAnyTree*",
    "fora": "ForAINet*",
    "knownPath": "Reference tips†",
}


def read(n):
    with open(n + ".csv") as f:
        return list(csv.DictReader(f))


def labels(k):
    p, y, a = inputs(k)
    for f in ["stem", "fine", "learn", "split"]:
        with np.load(k + "-" + f + ".npz") as d:
            for n in d.files:
                if n in names:
                    a[n] = d[n]
    return p, y, {n: a[n].astype("i4") for n in names}


def run():
    files = ["bench", "stem", "fine", "learn", "split"]
    build_gallery(files, names, panels, labels)


def build_gallery(files, names, panels, labels):
    """Aggregate plot scores and reconcile the cropped points with full-plot IDs."""
    details = {
        (t["plot"], int(t["tree"]), t["method"]): t
        for f in files
        for t in read(f + "-trees")
    }
    metrics = [t for f in files for t in read(f + "-plots")]
    rows = []
    for group in ["all", "other12"] + sorted({k[:7] for k in plots}):
        sub = [
            k
            for k in plots
            if group == "all"
            or (group == "other12" and k != panels[0][0])
            or k.startswith(group)
        ]
        for m in sorted({t["method"] for t in metrics}):
            part = [t for t in metrics if t["plot"] in sub and t["method"] == m]
            assert len(part) == len(sub) == len({t["plot"] for t in part})
            a = {n: sum(int(t[n]) for t in part) for n in list(part[0])[2:-1]}
            near = sum(
                int(r["near"])
                for (k, i, j), r in details.items()
                if j == m and k in sub
            )
            assert a["reference"] == sum(
                1 for k, i, j in details if j == m and k in sub
            )
            denom = a["predicted"] + a["reference"]
            rows.append(
                dict(
                    group=group,
                    name=names.get(m, m),
                    method=m,
                    **a,
                    obscured=near,
                    unmatched=a["predicted"] - a["matched"],
                    f1=200 * a["matched"] / denom,
                    f1_90=200 * a["at90"] / denom,
                    pq=200 * sum(float(t["sum_iou"]) for t in part) / denom,
                )
            )
    save("comparison", rows)
    scenes = []
    ledger = []
    cross = []
    for k, tags, title, note in panels:
        p, y, a = labels(k)
        ref = np.isin(y, tags)
        center = (p[ref, :2].min(0) + p[ref, :2].max(0)) / 2
        extent = np.ptp(p[ref, :2], axis=0)
        keep = np.all(abs(p[:, :2] - center) < extent / 2 + 0.55, axis=1) & (
            p[:, 2] < p[ref, 2].max() + 0.65
        )
        assert np.all(keep[ref])
        ix = np.where(keep)[0]
        info = {}
        for m, val in a.items():
            scores = []
            for tag in tags:
                row = details[k, tag, m]
                j = int(row["best"])
                hit = (val == j) & (j > 0)
                truth = y == tag
                same = int((truth & hit).sum())
                other = int((hit & ~truth).sum())
                missing = int((~hit & truth).sum())
                iou = same / (same + other + missing)
                assert abs(iou - float(row["iou"])) < 1e-8
                record = {
                    "case": title,
                    "plot": k,
                    "manual": tag,
                    "method": m,
                    "candidate": j,
                    "match": int(row["matched"]),
                    "iou": iou,
                    "kept": same,
                    "missed": missing,
                    "foreign": other,
                    "purity": same / max(1, same + other),
                    "recall": same / (same + missing),
                    "outside_crop": int((hit & ~keep).sum()),
                }
                ledger.append(record)
                scores.append(record)
                for target in tags:
                    cross.append(
                        {
                            "plot": k,
                            "method": m,
                            "source": target,
                            "manual_target": tag,
                            "candidate": j,
                            "returns": int((hit & (y == target)).sum()),
                        }
                    )
            info[m] = scores
        points = np.column_stack(
            [np.rint(100 * (p[ix] - [*center, 0])), y[ix], *[v[ix] for v in a.values()]]
        ).astype(int)
        p[ref]
        centers = np.array([p[y == i, :2].mean(0) for i in tags])
        angles = np.arange(180) * np.pi / 180
        horiz = centers @ np.stack([np.cos(angles), -np.sin(angles)])
        angle = int(np.min(np.diff(np.sort(horiz, axis=0), axis=0), axis=0).argmax())
        scenes.append(
            {
                "plot": k,
                "tags": tags,
                "title": title,
                "note": note,
                "info": info,
                "points": points.tolist(),
                "height": float(p[ref, 2].max()),
                "angle": angle,
                "span": float(np.linalg.norm(extent) + 0.35),
            }
        )
    save("tree-boundaries", ledger)
    save("shared-returns", cross)
    data = {
        "names": names,
        "cases": scenes,
        "rows": [
            r for r in rows if r["group"] in ("all", "other12") and r["method"] in names
        ],
    }
    Path("gallery.json").write_text(json.dumps(data, separators=(",", ":")))
    for j in scenes:
        print(j["title"], len(j["points"]), j["angle"], j["height"], j["span"])


if __name__ == "__main__":
    run()
