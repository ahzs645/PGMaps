"""Build review layers, a per-site evidence table and a reproducible storage estimate."""

import csv
import zipfile
import numpy as np
from terrain import output, sites, read, product, lab, save, source


def rows(prefix):
    return {
        v["i"]: v
        for path in output.glob(prefix + "-*.json")
        for v in read(path)["rows"]
    }


def table(path, items):
    with path.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(items[0]))
        w.writeheader()
        w.writerows(items)


def group(items, keys):
    return {k: sum(i[k] for i in items) for k in keys}


def summarize():
    ids = sites()
    assert len(ids) == 26
    models = {key: rows(key) for key in ["local", "test", "blend"]}
    assert all(sorted(d) == ids for d in models.values())
    summaries = []
    bands = []
    records = []
    storage = []
    contacts = []
    measurements = []
    screen = []
    for i in ids:
        meta = read(product(i) / "summary.json")
        s = read(output / f"screen-{i}.json")
        screen.append(s)
        x = read(output / f"water-{i}.json")
        full = read(output / f"full-{i}.json")
        for f in read(output / f"contacts-{i}.geojson")["features"]:
            p = f["properties"]
            p["area_name"] = meta["name"]
            p["was_priority"] = p["fwa20"] and not p["limited"]
            p["priority"] = (
                p["fwa20"] and p["context_retained"] and not p["context_edge"]
            )
            p.update(
                longitude=f["geometry"]["coordinates"][0],
                latitude=f["geometry"]["coordinates"][1],
            )
            contacts.append(f)
        for zone in s["zones"]:
            bands.append(dict(area_id=i, **zone))
        for stage in x["stages"]:
            measurements.append(dict(area_id=i, **stage))
        costs = s["storage"]
        # Only count one stream inventory, one copy of the rank masks and no intermediate files.
        regular = sum(v for k, v in costs.items() if k != "one")
        compact = regular - costs["streams"] - costs["tri"] + costs["one"]
        compare_bytes = (output / f"compare-{i}.tif").stat().st_size
        storage.append(
            dict(
                area_id=i,
                **costs,
                full_score=full["bytes"],
                new_ranks=compare_bytes,
                boost_rank=(output / f"boost-{i}.tif").stat().st_size,
                regular=regular,
                compact=compact,
                extended=regular
                + full["bytes"]
                + compare_bytes
                + (output / f"boost-{i}.tif").stat().st_size,
            )
        )
        for source_key, fields in [
            (
                "test",
                ["trees", "boost", "window_trees", "window_boost", "window_transfer"],
            ),
            ("local", ["local", "window_local"]),
            ("blend", ["transfer", "blend"]),
        ]:
            for k in fields:
                d = models[source_key][i][k]
                assert d["n"] == (
                    models["test"][i]["window_trees"]["n"]
                    if k.startswith("window")
                    else full["n"]
                )
                records.append(
                    dict(
                        area_id=i,
                        model=k,
                        n=d["n"],
                        mapped=d["mapped"],
                        review=d["review"],
                        hits=d["hits"],
                        wide=d["wide"],
                        hits5=d["hits5"],
                        ap=d["ap"],
                        retired=d.get("retired"),
                        retired_hits=d.get("retired_hits"),
                        covered=d.get("covered"),
                        covered_hits=d.get("covered_hits"),
                    )
                )
        summaries.append(
            dict(
                area=i,
                name=meta["name"],
                sheet1=meta["sheets"][0],
                sheet2=meta["sheets"][1],
                valid=meta["valid"],
                anchors=x["anchors"],
                baseline_edge=x["limited"],
                added=x["extra"],
                still=x["stages"][-1]["still"],
                lost=x["stages"][-1]["lost"],
                resolved=x["stages"][-1]["resolved"],
                extra_trees_hits=models["test"][i]["trees"]["hits"],
                boost_hits=models["test"][i]["boost"]["hits"],
                cnn_hits=models["local"][i]["local"]["hits"],
                transfer_hits=models["blend"][i]["transfer"]["hits"],
                blend_hits=models["blend"][i]["blend"]["hits"],
                inference_s=full["inference"],
                transfer_s=full["wall"],
                gap_count=meta["gap_count"],
                peak_count=meta["peak_count"],
                mean_tri_m=meta["tri_sum_m"] / meta["tri_valid"],
            )
        )
    print("ROADS")
    metrics = []
    for k in sorted(set(r["model"] for r in records)):
        rs = [r for r in records if r["model"] == k]
        a = group(rs, ["n", "review", "hits", "wide", "hits5", "mapped"])
        ap = 100 * np.mean([r["ap"] for r in rs if r["mapped"]])
        summary = dict(
            name=k,
            **a,
            precision=100 * a["hits"] / a["review"],
            recall=100 * a["hits"] / a["mapped"],
            precision5=100 * a["hits5"] / a["wide"],
            recall5=100 * a["hits5"] / a["mapped"],
            mean_ap=ap,
        )
        for key in ["retired", "covered"]:
            summary[key + "_recall"] = (
                100
                * sum(r[key + "_hits"] for r in rs)
                / max(1, sum(r[key] for r in rs))
                if rs[0][key] is not None
                else None
            )
        metrics.append(summary)
        print(
            k,
            a["hits"],
            *[
                round(summary[v], 2) if summary[v] is not None else "-"
                for v in [
                    "precision",
                    "recall",
                    "precision5",
                    "recall5",
                    "mean_ap",
                    "retired_recall",
                    "covered_recall",
                ]
            ],
        )
    print("folds (trees,boost,transfer,blend)")
    for p in sorted(lab.glob("fold-*.json")):
        hold = read(p)["ids"]
        print(
            hold[0],
            [
                sum(
                    r["hits"]
                    for r in records
                    if r["model"] == key and r["area_id"] in hold
                )
                for key in ["trees", "boost", "transfer", "blend"]
            ],
        )
    print("timings", group(summaries, ["inference_s", "transfer_s"]))
    print("STORAGE: pilot bytes, TSN GB, archive GB, bootstrap p05, p95")
    estimates = []
    # Resample whole pairs, keeping covariance between outputs.
    idx = np.random.default_rng(29).integers(0, len(storage), size=(5000, len(storage)))
    for k in storage[0]:
        if k == "area_id":
            continue
        x = np.array([v[k] for v in storage])
        low, high = np.percentile(x[idx].sum(1) / 52 * 32589 / 1e9, [5, 95])
        d = dict(
            product=k,
            bytes=x.sum(),
            tsn_gb=x.sum() / 52 * 3861 / 1e9,
            archive_gb=x.sum() / 52 * 32589 / 1e9,
            p05=low,
            p95=high,
        )
        estimates.append(d)
        print(
            k,
            d["bytes"],
            *[round(d[v], 3) for v in ["tsn_gb", "archive_gb", "p05", "p95"]],
        )
    print(
        "SCREEN",
        group(screen, ["serial", "parallel", "forest", "bands", "distance", "python"]),
    )
    for radius in [0, 500, 1000]:
        a = group(
            [r for r in measurements if r["radius"] == radius],
            [
                "seconds",
                "resolved",
                "still",
                "lost",
                "matched",
                "mapped",
                "new",
                "changed10",
                "cross_lost",
                "cross_changed",
            ],
        )
        print(radius, a, round(a["matched"] / a["mapped"] * 100, 3))
    for j in [1, 2, 3]:
        z = group(
            [r for r in bands if r["band"] == j],
            ["area", "valid", "cover", "tall", "peaks", "supported", "gap"],
        )
        print(j, z)
    priority = sorted(
        [f for f in contacts if f["properties"]["priority"]],
        key=lambda f: -f["properties"]["context_ha"],
    )
    print(
        "review",
        len(contacts),
        len(priority),
        len(set(f["properties"]["area_id"] for f in priority)),
        len([f for f in priority if f["properties"]["was_priority"]]),
    )
    for name, items in [
        ("sites", summaries),
        ("model-scores", records),
        ("models", metrics),
        ("storage", estimates),
        ("timings", screen),
        ("water", measurements),
        ("bands", bands),
        ("first-review", [v["properties"] for v in priority]),
    ]:
        if name == "timings":
            items = [
                {k: v for k, v in r.items() if type(v) in (float, int)} for r in items
            ]
        table(output / (name + ".csv"), items)
    for file, features in [("first-review", priority), ("all-contacts", contacts)]:
        save(
            output / (file + ".geojson"),
            dict(type="FeatureCollection", features=features),
        )
    with zipfile.ZipFile(
        output / "follow-up.zip", "w", compression=zipfile.ZIP_DEFLATED
    ) as z:
        for pattern in [
            "*.csv",
            "first-review.geojson",
            "all-contacts.geojson",
            "compare-*.tif",
            "boost-*.tif",
        ]:
            for p in sorted(output.glob(pattern)):
                z.write(p, p.name)
        z.write(source / "GUIDE.md", "GUIDE.md")
    with zipfile.ZipFile(output / "follow-up.zip") as z:
        assert z.testzip() is None
        print("ZIP", len(z.namelist()), (output / "follow-up.zip").stat().st_size)


if __name__ == "__main__":
    summarize()
