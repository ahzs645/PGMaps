"""Select the independent switches from full-area, paired production replays."""


def choose(rows):
    if not __debug__:
        raise RuntimeError("Enable assertions for trial selection")
    assert [r["label"] for r in rows] == ["normal", "ahead", "control", "optimized", "twelve"]
    normal, ahead, control, optimized, twelve = rows
    for r in rows:
        cold = r["label"] in ("normal", "ahead")
        assert r["build"] == normal["build"]
        assert r["groups"] == (12 if r is twelve else 10)
        assert r["threads"] == (3 if r is twelve else 4)
        assert r["groups"] * r["threads"] <= 40
        assert (
            0 < r["io"] <= 6 and (not cold or r["io"] == 6) and 0 < r["peak"] <= r["groups"] and r["rss"] < 96
        )
        assert 0 < r["tiles_s"] <= r["seconds"] < 7200
        assert len(r["timings"]) == (46 if cold else 33)
        assert set(r["products"]) == ({"295", "320"} if cold else {"295"})
        for area, product in r["products"].items():
            assert product == normal["products"][area]
            assert len(product["tiles"]) == (33 if area == "295" else 13)
            assert len(product["chm"]) == 64 and all(len(h) == 64 for h in product["tiles"].values())
        assert all(0 < pair[0] and 0 < pair[1] for pair in r["timings"].values())
        assert r["binary"] == (optimized["binary"] if r is optimized or r is twelve else normal["binary"])
    assert ahead["inputs"] == normal["inputs"] and len(normal["inputs"]) == 46
    assert all(len(h) == 64 for h in normal["inputs"].values())
    assert control["timings"].keys() == optimized["timings"].keys() == twelve["timings"].keys()
    assert normal["binary"] != optimized["binary"]

    def paired(stage):
        a, b = [r["timings"] for r in (control, optimized)]
        x = sum(v[stage] for v in a.values())
        y = sum(v[stage] for v in b.values())
        wins = sum(b[k][stage] < a[k][stage] for k in a)
        return dict(old=round(x, 3), new=round(y, 3), wins=wins, faster=y < x and wins > len(a) / 2)

    def faster(a, b):
        return all(b[key] < a[key] for key in ("seconds", "tiles_s")) and b["retries"] <= a["retries"]

    read, terrain = paired(0), paired(1)
    scheduler = (
        faster(normal, ahead) and ahead["advance_s"] > 0 and ahead["overlap"] > 0 and ahead["window"] > 12
    )
    return dict(
        pipeline=scheduler,
        layout_12x3=faster(optimized, twelve) and twelve["peak"] == 12,
        reader=read,
        terrain=terrain,
        combined=faster(control, optimized),
        seconds={r["label"]: r["seconds"] for r in rows},
    )
